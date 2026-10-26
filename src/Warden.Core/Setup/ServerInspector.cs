using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.DayZ;

namespace Warden.Core.Setup;

public sealed record FoundMod(string Folder, string? WorkshopId, string? Title, bool ServerOnly, bool Enabled, bool HasKeys);

public sealed record InspectResult(
    string Path,
    bool ExeFound,
    string? Executable,
    List<string> Configs,
    string? Config,
    string? Hostname,
    int? MaxPlayers,
    string? Template,
    List<string> Missions,
    List<FoundMod> Mods,
    int? Port,
    string? ProfilesDir,
    string? LaunchScript);

/// <summary>Looks at an existing DayZ server folder: exe, cfg files, mods (meta.cpp), launch scripts.</summary>
public static partial class ServerInspector
{
    public static readonly string[] ExeNames = { "DayZServer_x64.exe", "DayZServer", "DayZServer_x64" };

    [GeneratedRegex(@"publishedid\s*=\s*(\d+)", RegexOptions.IgnoreCase)] private static partial Regex PublishedIdRx();
    [GeneratedRegex(@"\bname\s*=\s*""([^""]*)""", RegexOptions.IgnoreCase)] private static partial Regex NameRx();

    public static InspectResult Inspect(string path)
    {
        path = System.IO.Path.GetFullPath(path.Trim().Trim('"'));
        if (!Directory.Exists(path)) throw new Server.WardenException("folderMissing", "Folder not found: " + path);

        var exe = ExeNames.FirstOrDefault(n => File.Exists(System.IO.Path.Combine(path, n)));

        // launch scripts (start.bat etc.) tell which mods are loaded, the cfg, the port and the profiles folder
        Dictionary<string, string>? args = null; string? script = null;
        foreach (var f in Directory.EnumerateFiles(path).Where(f => f.EndsWith(".bat", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".sh", StringComparison.OrdinalIgnoreCase)))
        {
            string text;
            try { text = File.ReadAllText(f); } catch { continue; }
            if (!text.Contains("DayZServer", StringComparison.OrdinalIgnoreCase)) continue;
            var a = ParseArgs(text);
            if (a.Count == 0) continue;
            args = a; script = System.IO.Path.GetFileName(f);
            break;
        }

        var cfgs = Directory.EnumerateFiles(path, "*.cfg")
            .Where(f => { try { var t = File.ReadAllText(f); return t.Contains("hostname", StringComparison.OrdinalIgnoreCase) && t.Contains("Missions", StringComparison.OrdinalIgnoreCase); } catch { return false; } })
            .Select(System.IO.Path.GetFileName).Where(n => n != null).Select(n => n!)
            .Where(n => !n.EndsWith(".dev.cfg", StringComparison.OrdinalIgnoreCase))
            .OrderBy(n => n.Equals("serverDZ.cfg", StringComparison.OrdinalIgnoreCase) ? 1 : 0).ToList();
        var cfg = args != null && args.TryGetValue("config", out var c) && cfgs.Contains(System.IO.Path.GetFileName(c), StringComparer.OrdinalIgnoreCase)
            ? cfgs.First(x => x.Equals(System.IO.Path.GetFileName(c), StringComparison.OrdinalIgnoreCase))
            : cfgs.FirstOrDefault();
        DayZSettings? settings = cfg != null ? ServerCfg.Import(File.ReadAllText(System.IO.Path.Combine(path, cfg))) : null;
        var eff = settings != null ? ServerCfg.Effective(settings) : null;

        var missionsDir = System.IO.Path.Combine(path, "mpmissions");
        var missions = Directory.Exists(missionsDir) ? Directory.GetDirectories(missionsDir).Select(System.IO.Path.GetFileName).Where(n => n != null).Select(n => n!).OrderBy(n => n).ToList() : new List<string>();

        var loaded = Split(args?.GetValueOrDefault("mod"));
        var serverLoaded = Split(args?.GetValueOrDefault("serverMod"));
        var mods = new List<FoundMod>();
        foreach (var d in Directory.EnumerateDirectories(path, "@*").OrderBy(d => d))
        {
            var folder = System.IO.Path.GetFileName(d);
            string? id = null, title = null;
            foreach (var meta in new[] { "meta.cpp", "mod.cpp" })
            {
                var mf = System.IO.Path.Combine(d, meta);
                if (!File.Exists(mf)) continue;
                var t = File.ReadAllText(mf);
                id ??= PublishedIdRx().Match(t) is { Success: true } m1 && m1.Groups[1].Value != "0" ? m1.Groups[1].Value : null;
                title ??= NameRx().Match(t) is { Success: true } m2 ? m2.Groups[1].Value : null;
            }
            var serverOnly = serverLoaded.Contains(folder);
            var enabled = args == null ? true : loaded.Contains(folder) || serverOnly;
            var hasKeys = Directory.EnumerateFiles(d, "*.bikey", SearchOption.AllDirectories).Any();
            mods.Add(new FoundMod(folder, id, title, serverOnly, enabled, hasKeys));
        }
        // mod order from the launch script
        if (loaded.Count > 0)
            mods = mods.OrderBy(m => { var i = loaded.IndexOf(m.Folder); return i < 0 ? int.MaxValue : i; }).ToList();

        int? port = args != null && args.TryGetValue("port", out var ps) && int.TryParse(ps, out var pp) ? pp : null;
        var profiles = args?.GetValueOrDefault("profiles");
        if (profiles == null && Directory.Exists(System.IO.Path.Combine(path, "profiles"))) profiles = "profiles";

        return new InspectResult(path, exe != null, exe, cfgs, cfg,
            eff?.GetValueOrDefault("hostname"), int.TryParse(eff?.GetValueOrDefault("maxPlayers"), out var mp) ? mp : null,
            eff?.GetValueOrDefault("template"), missions, mods, port, profiles, script);
    }

    public static Dictionary<string, string> ParseArgs(string text)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        // join ^ / \ line continuations
        text = Regex.Replace(text, @"[\^\\]\r?\n", " ");
        foreach (var line in text.Split('\n').Where(l => l.Contains("DayZServer", StringComparison.OrdinalIgnoreCase)))
            foreach (Match m in Regex.Matches(line, @"""?-(mod|serverMod|config|port|profiles)=(""[^""]*""|[^\s""]+)""?", RegexOptions.IgnoreCase))
                d.TryAdd(m.Groups[1].Value, m.Groups[2].Value.Trim('"'));
        return d;
    }

    private static List<string> Split(string? list) =>
        string.IsNullOrWhiteSpace(list) ? new() : list.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(x => System.IO.Path.GetFileName(x.TrimEnd('\\', '/'))).ToList();

    /// <summary>Applies an inspected folder to a profile (settings from the chosen cfg, mods, port, profiles).</summary>
    public static void ApplyTo(ServerProfile p, InspectResult r, string? cfgName, IEnumerable<FoundMod> mods)
    {
        p.ServerDir = r.Path;
        if (r.Executable != null) p.Executable = r.Executable;
        if (cfgName != null)
        {
            var file = System.IO.Path.Combine(r.Path, cfgName);
            if (File.Exists(file)) p.Settings = ServerCfg.Import(File.ReadAllText(file));
        }
        if (r.Port != null) p.Port = r.Port.Value;
        if (r.ProfilesDir != null) p.ProfilesDir = r.ProfilesDir;
        p.ConfigFile = "serverWarden.cfg";   // Warden writes its own cfg; the user's file stays untouched
        p.Mods = mods.Select(m => new ModEntry
        {
            Name = m.Folder, WorkshopId = m.WorkshopId,
            Kind = m.ServerOnly ? ModKind.ServerOnly : ModKind.Workshop, Enabled = m.Enabled,
        }).ToList();
        var host = ServerCfg.Effective(p.Settings).GetValueOrDefault("hostname");
        if (!string.IsNullOrWhiteSpace(host)) p.Name = host;
    }
}
