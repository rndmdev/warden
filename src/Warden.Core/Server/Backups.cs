using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;

namespace Warden.Core.Server;

public sealed record BackupInfo(string Name, long Size, DateTime Created, string Reason);

/// <summary>Zip backups of the mission folder (world + persistence), the VPP profile and the settings.</summary>
public static partial class Backups
{
    [GeneratedRegex(@"^[A-Za-z0-9]+_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_(.+)\.zip$")]
    private static partial Regex NameRx();

    public static string Create(ServerContext ctx, string reason = "manual", bool serverRunning = false)
    {
        reason = Regex.Replace(reason ?? "", "[^A-Za-z0-9-]", "");
        if (reason.Length == 0) reason = "manual";
        Directory.CreateDirectory(ctx.BackupDir);
        var name = $"warden_{DateTime.Now:yyyy-MM-dd_HH-mm-ss}_{reason}.zip";
        var zipPath = Path.Combine(ctx.BackupDir, name);
        ctx.Log.Info($"Backup '{name}' started{(serverRunning ? " (server is running - persistence may be mid-save)" : "")}...");
        using (var zip = ZipFile.Open(zipPath + ".part", ZipArchiveMode.Create))
        {
            AddDir(zip, ctx.MissionDir, "mission/" + ctx.Template);
            AddDir(zip, Path.Combine(ctx.ProfilesPath, "VPPAdminTools"), "profiles/VPPAdminTools");
            if (File.Exists(ctx.ConfigPath)) AddFile(zip, ctx.ConfigPath, "cfg/" + Path.GetFileName(ctx.ConfigPath));
            var settings = JsonSerializer.Serialize(ctx.Profile.Settings, ConfigStore.Json);
            using (var w = new StreamWriter(zip.CreateEntry("cfg/settings.json").Open())) w.Write(settings);
            var meta = JsonSerializer.Serialize(new { created = DateTime.Now, reason, template = ctx.Template, serverRunning, tool = "Warden" }, ConfigStore.Json);
            using (var w = new StreamWriter(zip.CreateEntry("backup.json").Open())) w.Write(meta);
        }
        File.Move(zipPath + ".part", zipPath, true);
        Rotate(ctx);
        ctx.Log.Ok($"Backup created: {name} ({new FileInfo(zipPath).Length / 1048576.0:0.0} MB)");
        return name;
    }

    private static void AddDir(ZipArchive zip, string dir, string prefix)
    {
        if (!Directory.Exists(dir)) return;
        foreach (var f in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
            AddFile(zip, f, prefix + "/" + Path.GetRelativePath(dir, f).Replace('\\', '/'));
    }

    private static void AddFile(ZipArchive zip, string file, string entry)
    {
        // files the server keeps open are copied with shared read access
        try
        {
            using var src = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var dst = zip.CreateEntry(entry, CompressionLevel.Optimal).Open();
            src.CopyTo(dst);
        }
        catch (IOException) { }
    }

    public static List<BackupInfo> List(ServerContext ctx)
    {
        if (!Directory.Exists(ctx.BackupDir)) return new();
        return new DirectoryInfo(ctx.BackupDir).GetFiles("*.zip")
            .Select(f => (f, m: NameRx().Match(f.Name)))
            .Where(x => x.m.Success)
            .OrderByDescending(x => x.f.LastWriteTime)
            .Select(x => new BackupInfo(x.f.Name, x.f.Length, x.f.LastWriteTime, x.m.Groups[1].Value))
            .ToList();
    }

    public static string FilePath(ServerContext ctx, string name)
    {
        if (!NameRx().IsMatch(name) || name.Contains('/') || name.Contains('\\')) throw new WardenException("badBackupName");
        var f = Path.Combine(ctx.BackupDir, name);
        if (!File.Exists(f)) throw new WardenException("notFound");
        return f;
    }

    public static void Delete(ServerContext ctx, string name)
    {
        File.Delete(FilePath(ctx, name));
        ctx.Log.Info($"Backup deleted: {name}");
    }

    private static void Rotate(ServerContext ctx)
    {
        var keep = ctx.Profile.Backups.Keep;
        if (keep <= 0) return;
        foreach (var b in List(ctx).Where(b => b.Reason != "pre-restore").Skip(keep))
        {
            try { File.Delete(Path.Combine(ctx.BackupDir, b.Name)); ctx.Log.Info($"Rotated old backup {b.Name}"); } catch { }
        }
    }

    /// <summary>Restores selected parts. The server must be stopped; a pre-restore backup is made first.</summary>
    public static void Restore(ServerContext ctx, string name, ICollection<string> parts)
    {
        var zipPath = FilePath(ctx, name);
        Create(ctx, "pre-restore");
        var tmp = Path.Combine(ctx.StateDir, "restore_" + DateTime.Now.ToString("yyyyMMddHHmmss"));
        try
        {
            ZipFile.ExtractToDirectory(zipPath, tmp);
            var template = ctx.Template;
            var meta = Path.Combine(tmp, "backup.json");
            if (File.Exists(meta))
            {
                try { template = JsonDocument.Parse(File.ReadAllText(meta)).RootElement.GetProperty("template").GetString() ?? template; } catch { }
            }
            if (parts.Contains("mission"))
            {
                var src = Path.Combine(tmp, "mission", template);
                if (Directory.Exists(src)) { Mirror(src, Path.Combine(ctx.MissionsDir, template)); ctx.Log.Ok($"Restored mission {template}"); }
            }
            if (parts.Contains("profiles"))
            {
                var src = Path.Combine(tmp, "profiles", "VPPAdminTools");
                if (Directory.Exists(src)) { Mirror(src, Path.Combine(ctx.ProfilesPath, "VPPAdminTools")); ctx.Log.Ok("Restored VPPAdminTools profile"); }
            }
            if (parts.Contains("cfg"))
            {
                // Warden backups carry settings.json; other backups may only have the cfg
                var cfgDir = Path.Combine(tmp, "cfg");
                DayZSettings? s = null;
                var wj = Path.Combine(cfgDir, "settings.json");
                if (File.Exists(wj)) s = JsonSerializer.Deserialize<DayZSettings>(File.ReadAllText(wj), ConfigStore.Json);
                else
                {
                    var cfg = Directory.Exists(cfgDir) ? Directory.GetFiles(cfgDir, "*.cfg").FirstOrDefault() : null;
                    if (cfg != null) s = DayZ.ServerCfg.Import(File.ReadAllText(cfg));
                }
                if (s != null) { ctx.Update(p => p.Settings = s); ServerFiles.WriteConfig(ctx); ctx.Log.Ok("Restored server settings"); }
            }
        }
        finally { try { Directory.Delete(tmp, true); } catch { } }
        ctx.Log.Ok($"Restore from {name} finished.");
    }

    private static void Mirror(string src, string dst)
    {
        if (Directory.Exists(dst)) Directory.Delete(dst, true);
        Directory.CreateDirectory(dst);
        foreach (var d in Directory.EnumerateDirectories(src, "*", SearchOption.AllDirectories))
            Directory.CreateDirectory(Path.Combine(dst, Path.GetRelativePath(src, d)));
        foreach (var f in Directory.EnumerateFiles(src, "*", SearchOption.AllDirectories))
            File.Copy(f, Path.Combine(dst, Path.GetRelativePath(src, f)), true);
    }
}

/// <summary>Error with a UI message key (translated in the panel).</summary>
public sealed class WardenException(string key, string? detail = null) : Exception(detail ?? key)
{
    public string Key { get; } = key;
}
