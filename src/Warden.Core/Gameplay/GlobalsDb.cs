using System.Globalization;
using Warden.Core.Server;

namespace Warden.Core.Gameplay;

/// <summary>db/globals.xml of the active mission: saving with conflict detection, history and restore.</summary>
public static class GlobalsDb
{
    public const string RelPath = "db/globals.xml";
    public const string FileName = "globals.xml";

    public static string FilePath(ServerContext ctx) => Path.Combine(ctx.MissionDir, "db", FileName);

    public static int Save(ServerContext ctx, IReadOnlyDictionary<string, string> changes, string? version)
    {
        var path = FilePath(ctx);
        if (!File.Exists(path)) throw new WardenException("lootFileMissing", RelPath);
        var f = new GlobalsFile(path);
        if (f.Errors.Count > 0) throw new WardenException("badValue", RelPath + ": " + string.Join("; ", f.Errors));
        if (version != null && version != f.Version) throw new WardenException("lootFileChanged", $"{RelPath} was changed outside the editor. Reload the page.");
        string text;
        try { text = f.Apply(changes); }
        catch (FormatException ex) { throw new WardenException("badValue", ex.Message); }
        if (text == f.Text) return 0;
        SaveHistory(ctx, path);
        f.Write(text);
        ctx.Log.Info($"Gameplay: {RelPath} - {changes.Count} value(s) changed.");
        return changes.Count;
    }

    private static string HistoryDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "globals-history");

    public static void SaveHistory(ServerContext ctx, string path)
    {
        var dir = HistoryDir(ctx);
        Directory.CreateDirectory(dir);
        File.Copy(path, Path.Combine(dir, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}__{FileName}"), true);
        foreach (var f in new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Skip(50)) try { f.Delete(); } catch { }
    }

    public static List<GameplayHistoryItem> History(ServerContext ctx)
    {
        var dir = HistoryDir(ctx);
        if (!Directory.Exists(dir)) return new();
        return new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Take(100).Select(f =>
        {
            DateTime.TryParseExact(f.Name.Split("__", 2)[0], "yyyyMMdd-HHmmss-fff", null, DateTimeStyles.None, out var t);
            return new GameplayHistoryItem(f.Name, t, f.Length);
        }).ToList();
    }

    public static void Restore(ServerContext ctx, string name)
    {
        var src = Path.Combine(HistoryDir(ctx), Path.GetFileName(name));
        if (!File.Exists(src) || !name.Contains("__")) throw new WardenException("notFound");
        if (new GlobalsFile(src).Errors.Count > 0) throw new WardenException("badValue", name);
        var path = FilePath(ctx);
        if (File.Exists(path)) SaveHistory(ctx, path);
        File.Copy(src, path, true);
        ctx.Log.Info($"Gameplay: {RelPath} restored from {name}.");
    }
}
