using System.Text;
using Warden.Core.Config;
using Warden.Core.DayZ;

namespace Warden.Core.Server;

/// <summary>Writes generated configs and builds the server command line.</summary>
public static class ServerFiles
{
    private static readonly UTF8Encoding Utf8NoBom = new(false);

    /// <summary>Generates the server cfg from settings; keeps the previous file in history when it changes.</summary>
    public static string WriteConfig(ServerContext ctx)
    {
        var text = ServerCfg.Build(ctx.Profile.Settings);
        var path = ctx.ConfigPath;
        var old = File.Exists(path) ? File.ReadAllText(path) : null;
        if (old != text)
        {
            if (old != null) SaveHistory(ctx, path);
            File.WriteAllText(path, text, Utf8NoBom);
        }
        return path;
    }

    public static void SaveHistory(ServerContext ctx, string path)
    {
        Directory.CreateDirectory(ctx.CfgHistoryDir);
        File.Copy(path, Path.Combine(ctx.CfgHistoryDir, $"{Path.GetFileName(path)}.{DateTime.Now:yyyyMMdd-HHmmss}"), true);
        foreach (var f in new DirectoryInfo(ctx.CfgHistoryDir).GetFiles().OrderByDescending(f => f.LastWriteTime).Skip(30))
            try { f.Delete(); } catch { }
    }

    public static string WriteDevConfig(ServerContext ctx)
    {
        var baseText = File.ReadAllText(WriteConfig(ctx));
        var dev = "// AUTO-GENERATED dev variant (file patching on, BattlEye off)\r\n" + ServerCfg.MakeDev(baseText);
        File.WriteAllText(Path.Combine(ctx.ServerDir, ctx.DevConfigName), dev, Utf8NoBom);
        return ctx.DevConfigName;
    }

    public static bool ProjectModBuilt(ServerContext ctx, ModEntry m) =>
        File.Exists(Path.Combine(ctx.ModDir(m.Name), "addons", m.Name.TrimStart('@') + ".pbo"));

    public static IEnumerable<ModEntry> ActiveMods(ServerProfile p, ModKind kind) =>
        p.Mods.Where(m => m.Kind == kind && m.Enabled);

    /// <summary>Command line for DayZServer. Unbuilt project mods are skipped (logged).</summary>
    public static List<string> BuildArgs(ServerContext ctx, bool quiet = false)
    {
        var p = ctx.Profile;
        var dev = p.Mode == "dev";
        var cfgName = dev ? WriteDevConfig(ctx) : Path.GetFileName(WriteConfig(ctx));
        var mods = ActiveMods(p, ModKind.Workshop).Select(m => m.Name).ToList();
        var serverMods = ActiveMods(p, ModKind.ServerOnly).Select(m => m.Name).ToList();
        foreach (var m in ActiveMods(p, ModKind.Project))
        {
            if (!ProjectModBuilt(ctx, m))
            {
                if (!quiet) ctx.Log.Warn($"Project mod {m.Name} is not built yet - skipped.");
                continue;
            }
            if (m.ServerOnly) serverMods.Add(m.Name);
            else mods.Add(m.Name);
        }
        var a = new List<string>
        {
            $"-config={cfgName}",
            $"-port={p.Port}",
            $"-profiles={ctx.ProfilesPath}",
            $"-BEpath={ctx.BattlEyeDir}",
        };
        if (mods.Count > 0) a.Add("-mod=" + string.Join(';', mods));
        if (serverMods.Count > 0) a.Add("-serverMod=" + string.Join(';', serverMods));
        if (dev) a.Add("-filePatching");
        a.AddRange(p.ExtraArgs);
        return a;
    }

    public static string JoinArgs(IEnumerable<string> args) =>
        string.Join(' ', args.Select(a => a.Contains(' ') && !a.StartsWith('"') ? "\"" + a + "\"" : a));
}
