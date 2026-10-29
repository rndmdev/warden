using System.Diagnostics;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Dev;

/// <summary>
/// "Getting ready to mod": what is installed and what is missing (Steam, the game, DayZ Tools, the work drive,
/// game data, signing keys, projects), a new mod from a template and picking up mods that already sit on the work drive.
/// </summary>
public static partial class DevSetup
{
    public const string DayZAppId = "221100";
    public const string ToolsAppId = "830640";

    /// <summary>Top-level folders WorkDrive /ExtractGameData creates - not projects.</summary>
    private static readonly HashSet<string> VanillaDirs = new(StringComparer.OrdinalIgnoreCase)
        { "DZ", "bin", "core", "graphics", "gui", "languagecore", "scripts", "system", "temp", "$RECYCLE.BIN", "System Volume Information" };

    public static bool SteamRunning()
    {
        try { return Process.GetProcessesByName("steam").Length > 0 || Process.GetProcessesByName("steamwebhelper").Length > 0; }
        catch { return false; }
    }

    public sealed record Found(string Name, string Path);

    public sealed record Report(
        bool SteamInstalled, bool SteamRunning,
        string? GameDir, bool Diag,
        string? ToolsDir, bool WorkbenchExe, bool WorkDriveExe,
        string? WorkDir, string Letter, string? MountedTo, bool Mounted, bool MountedElsewhere, string SuggestedWorkDir,
        WorkDrive.DataInfo Data,
        bool Keys, string KeysDir,
        List<object> Projects, List<Found> OnDrive,
        string? SteamUser);

    public static Report Check(ServerContext ctx)
    {
        var libs = SteamLocator.Libraries();
        var game = SteamLocator.ClientDir(ctx);
        var tools = SteamLocator.DayZToolsDir(ctx);
        var s = tools != null ? WorkDrive.Read(tools) : new ToolsSettings(null, "P", null, false);
        var mounted = WorkDrive.MountedTo(s.Letter);
        var isOurs = mounted != null && s.WorkDir != null && WorkDrive.SamePath(mounted, s.WorkDir);
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        var projects = ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project).Select(m => (object)new
        {
            name = m.Name, source = m.Source, built = ServerFiles.ProjectModBuilt(ctx, m),
            onDrive = s.WorkDir != null && OnDrive(s.WorkDir, m),
        }).ToList();
        return new Report(
            libs.Count > 0, SteamRunning(),
            game, game != null && File.Exists(Path.Combine(game, "DayZDiag_x64.exe")),
            tools, tools != null && File.Exists(Path.Combine(tools, "Bin", "Workbench", "WorkbenchApp.exe")), tools != null && File.Exists(WorkDrive.Exe(tools)),
            s.WorkDir, s.Letter, mounted, isOurs, mounted != null && !isOurs, Path.Combine(docs, "DayZ Projects"),
            WorkDrive.Data(s.WorkDir, game),
            File.Exists(DevTools.PrivateKey(ctx)), ctx.SigningKeysDir,
            projects, s.WorkDir != null ? FindOnDrive(ctx, s.WorkDir) : new(),
            ctx.Profile.Steam.User is { Length: > 0 } u && u != "anonymous" ? u : null);
    }

    /// <summary>The project is reachable as &lt;work drive&gt;\&lt;prefix&gt; (lives there or is linked there).</summary>
    public static bool OnDrive(string workDir, ModEntry m)
    {
        var p = Path.Combine(workDir, m.Name.TrimStart('@'));
        return Directory.Exists(p) && File.Exists(Path.Combine(p, "config.cpp"));
    }

    /// <summary>Mods on the work drive that Warden doesn't know yet (a folder with config.cpp at the top level).</summary>
    public static List<Found> FindOnDrive(ServerContext ctx, string workDir)
    {
        var list = new List<Found>();
        if (!Directory.Exists(workDir)) return list;
        var known = ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project).ToList();
        try
        {
            foreach (var d in Directory.GetDirectories(workDir))
            {
                var name = Path.GetFileName(d);
                if (VanillaDirs.Contains(name) || name.StartsWith('.') || !File.Exists(Path.Combine(d, "config.cpp"))) continue;
                if (known.Any(m => string.Equals(m.Name.TrimStart('@'), name, StringComparison.OrdinalIgnoreCase) || WorkDrive.SamePath(m.Source, d))) continue;
                list.Add(new Found(name, d));
            }
        }
        catch { }
        return list.OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>
    /// Makes every project reachable on the work drive: a project kept elsewhere gets a link &lt;work drive&gt;\&lt;prefix&gt;.
    /// Existing folders are never touched.
    /// </summary>
    public static int LinkProjects(ServerContext ctx, Action<string> log)
    {
        var tools = SteamLocator.DayZToolsDir(ctx);
        var wd = tools != null ? WorkDrive.Read(tools).WorkDir : null;
        if (wd is null || !Directory.Exists(wd)) return 0;
        var n = 0;
        foreach (var m in ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project && !string.IsNullOrEmpty(m.Source)))
        {
            var target = Path.Combine(wd, m.Name.TrimStart('@'));
            if (WorkDrive.SamePath(target, m.Source)) continue;
            if (Directory.Exists(target) || File.Exists(target))
            {
                var isLink = new DirectoryInfo(target).Attributes.HasFlag(FileAttributes.ReparsePoint);
                if (!isLink) log($"{target} is a real folder, not linked (left as it is).");
                continue;
            }
            try { DevTools.MakeLink(target, m.Source!, log); n++; } catch (Exception ex) { log("Link failed: " + ex.Message); }
        }
        return n;
    }

    [GeneratedRegex(@"^[A-Za-z][A-Za-z0-9_]{1,40}$")] private static partial Regex NameRx();

    /// <summary>
    /// A new mod from a template on the work drive (&lt;work drive&gt;\Name): config.cpp with CfgPatches/CfgMods and the
    /// three script modules, a sample that prints to the server log. Registered as a project right away.
    /// </summary>
    public static string CreateFromTemplate(ServerContext ctx, string name, string? author)
    {
        name = (name ?? "").Trim().TrimStart('@');
        if (!NameRx().IsMatch(name)) throw new WardenException("badModName");
        var tools = SteamLocator.DayZToolsDir(ctx);
        var wd = tools != null ? WorkDrive.Read(tools).WorkDir : null;
        if (wd is null) throw new WardenException("noWorkDrive");
        if (ctx.Profile.Mods.Any(m => string.Equals(m.Name.TrimStart('@'), name, StringComparison.OrdinalIgnoreCase))) throw new WardenException("modExists");
        var dir = Path.Combine(wd, name);
        if (Directory.Exists(dir)) throw new WardenException("folderExists", dir);
        foreach (var (rel, text) in Template(name, (author ?? "").Replace("\"", "").Trim()))
        {
            var f = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(f)!);
            File.WriteAllText(f, text.Replace("\n", "\r\n"));
        }
        ModManager.AddProject(ctx, name, dir);
        ctx.Log.Ok($"New mod {name} created from the template in {dir}");
        return dir;
    }

    public static IEnumerable<(string Rel, string Text)> Template(string n, string author)
    {
        yield return ("config.cpp", $$"""
class CfgPatches
{
	class {{n}}
	{
		units[] = {};
		weapons[] = {};
		requiredVersion = 0.1;
		requiredAddons[] = { "DZ_Data", "DZ_Scripts" };
	};
};

class CfgMods
{
	class {{n}}
	{
		dir = "{{n}}";
		name = "{{n}}";
		author = "{{author}}";
		type = "mod";
		dependencies[] = { "Game", "World", "Mission" };
		class defs
		{
			class gameScriptModule    { value = ""; files[] = { "{{n}}/scripts/3_Game" }; };
			class worldScriptModule   { value = ""; files[] = { "{{n}}/scripts/4_World" }; };
			class missionScriptModule { value = ""; files[] = { "{{n}}/scripts/5_Mission" }; };
		};
	};
};

""");
        yield return ("scripts/3_Game/" + n + "/Constants.c", $$"""
// 3_Game: settings, constants, RPC ids - code that doesn't need the world or the mission.
class {{n}}Constants
{
	static const string NAME = "{{n}}";
};

""");
        yield return ("scripts/4_World/" + n + "/README.c", """
// 4_World: items, players, entities. Example:
// modded class PlayerBase { override void OnConnect() { super.OnConnect(); } };

""");
        yield return ("scripts/5_Mission/" + n + "/MissionServer.c", $$"""
// 5_Mission: the mission (server / client start). This line shows up in the server script log.
modded class MissionServer
{
	override void OnInit()
	{
		super.OnInit();
		Print("[" + {{n}}Constants.NAME + "] loaded on the server");
	}
};

""");
    }
}
