using System.Xml.Linq;
using Warden.Core.Server;

namespace Warden.Core.Events;

public sealed record EventsFileInfo(string Id, string Rel, string Path, string Source, int Count, string Version, List<string> Errors);
public sealed record EventChange(string File, string Name, DzEvent? Event, bool Delete, bool Add);
public sealed record EventsHistoryItem(string Name, string File, DateTime Time, long Size);

/// <summary>events files of the mission (db/events.xml + cfgeconomycore.xml entries of type "events") and spawn points.</summary>
public static class EventsDb
{
    public static List<(string Rel, string Path, string Source)> Files(ServerContext ctx)
    {
        var mdir = ctx.MissionDir;
        var list = new List<(string, string, string)>();
        var main = Path.Combine(mdir, "db", "events.xml");
        if (File.Exists(main)) list.Add(("db/events.xml", main, "mission"));
        var core = Path.Combine(mdir, "cfgeconomycore.xml");
        if (!File.Exists(core)) return list;
        try
        {
            foreach (var ce in XDocument.Load(core).Descendants("ce"))
            {
                var folder = (string?)ce.Attribute("folder") ?? "";
                foreach (var f in ce.Elements("file").Where(f => string.Equals((string?)f.Attribute("type"), "events", StringComparison.OrdinalIgnoreCase)))
                {
                    var rel = (folder.Trim('/', '\\') + "/" + ((string?)f.Attribute("name") ?? "")).TrimStart('/');
                    var full = Path.GetFullPath(Path.Combine(mdir, rel.Replace('/', Path.DirectorySeparatorChar)));
                    if (!full.StartsWith(Path.GetFullPath(mdir), StringComparison.OrdinalIgnoreCase)) continue;
                    if (File.Exists(full) && !list.Any(x => string.Equals(x.Item2, full, StringComparison.OrdinalIgnoreCase))) list.Add((rel, full, "ce"));
                }
            }
        }
        catch { }
        return list;
    }

    public static string FileId(string rel) => rel.Replace('\\', '/').ToLowerInvariant();

    public static (List<EventsFileInfo> Files, List<(string File, DzEvent Event)> Events) Load(ServerContext ctx)
    {
        var files = new List<EventsFileInfo>();
        var events = new List<(string, DzEvent)>();
        foreach (var (rel, path, source) in Files(ctx))
        {
            var ef = new EventsFile(path);
            var id = FileId(rel);
            files.Add(new EventsFileInfo(id, rel, path, source, ef.Events.Count, ef.Version, ef.Errors));
            events.AddRange(ef.Events.Select(e => (id, e)));
        }
        return (files, events);
    }

    /// <summary>Number of fixed spawn points per event name (cfgeventspawns.xml).</summary>
    public static Dictionary<string, int> SpawnCounts(ServerContext ctx)
    {
        var res = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var f = Path.Combine(ctx.MissionDir, "cfgeventspawns.xml");
        if (!File.Exists(f)) return res;
        try
        {
            foreach (var e in XDocument.Load(f).Descendants("event"))
            {
                var n = (string?)e.Attribute("name");
                if (n != null) res[n] = res.GetValueOrDefault(n) + e.Elements("pos").Count();
            }
        }
        catch { }
        return res;
    }

    public static void Validate(DzEvent e)
    {
        if (string.IsNullOrWhiteSpace(e.Name) || e.Name.Any(c => char.IsWhiteSpace(c) || c is '<' or '>' or '"' or '&')) throw new WardenException("badValue", "Bad event name: " + e.Name);
        foreach (var (n, v) in new[] { ("nominal", e.Nominal), ("min", e.Min), ("max", e.Max), ("lifetime", e.Lifetime), ("restock", e.Restock),
                                        ("saferadius", e.SafeRadius), ("distanceradius", e.DistanceRadius), ("cleanupradius", e.CleanupRadius) })
            if (v < 0) throw new WardenException("badValue", $"{e.Name}: {n} < 0");
        foreach (var c in e.Children ?? new())
        {
            if (string.IsNullOrWhiteSpace(c.Type) || c.Type.Any(ch => char.IsWhiteSpace(ch) || ch is '<' or '>' or '"' or '&')) throw new WardenException("badValue", $"{e.Name}: child type '{c.Type}'");
            if (c.Min < 0 || c.Max < 0 || c.LootMin < 0 || c.LootMax < 0) throw new WardenException("badValue", $"{e.Name}: {c.Type} < 0");
        }
    }

    public static int Save(ServerContext ctx, IReadOnlyList<EventChange> changes, IReadOnlyDictionary<string, string> versions)
    {
        var files = Files(ctx).ToDictionary(f => FileId(f.Rel), f => f);
        var plans = new List<(EventsFile File, Dictionary<string, DzEvent> Changed, HashSet<string> Deleted, List<DzEvent> Added)>();
        foreach (var g in changes.GroupBy(c => c.File))
        {
            if (!files.TryGetValue(g.Key, out var f)) throw new WardenException("lootFileMissing", "File not found: " + g.Key);
            var ef = new EventsFile(f.Path);
            if (versions.TryGetValue(g.Key, out var v) && v != ef.Version) throw new WardenException("lootFileChanged", $"{f.Rel} was changed outside the editor. Reload the list.");
            var changed = new Dictionary<string, DzEvent>(StringComparer.OrdinalIgnoreCase);
            var deleted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var added = new List<DzEvent>();
            foreach (var c in g)
            {
                if (c.Delete) { if (ef.Contains(c.Name)) deleted.Add(c.Name); continue; }
                if (c.Event is null) continue;
                Validate(c.Event);
                if (c.Add || !ef.Contains(c.Name))
                {
                    if (ef.Contains(c.Event.Name) || added.Any(a => a.Name.Equals(c.Event.Name, StringComparison.OrdinalIgnoreCase))) throw new WardenException("lootExists", c.Event.Name);
                    added.Add(c.Event);
                }
                else
                {
                    if (!c.Event.Name.Equals(c.Name, StringComparison.OrdinalIgnoreCase)) throw new WardenException("badValue", "Renaming is not supported: " + c.Name);
                    changed[c.Name] = c.Event;
                }
            }
            foreach (var d in deleted) changed.Remove(d);
            plans.Add((ef, changed, deleted, added));
        }
        var written = 0;
        foreach (var (ef, changed, deleted, added) in plans)
        {
            if (changed.Count + deleted.Count + added.Count == 0) continue;
            var text = ef.Apply(changed, deleted, added);
            SaveHistory(ctx, ef.Path);
            ef.Write(text);
            written += changed.Count + deleted.Count + added.Count;
            ctx.Log.Info($"Events: {Path.GetRelativePath(ctx.MissionDir, ef.Path)} - {changed.Count} changed, {added.Count} added, {deleted.Count} deleted.");
        }
        return written;
    }

    // ---------------------------------------------------------------- history (own folder, same idea as the loot history)

    private static string HistoryDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "events-history");

    public static void SaveHistory(ServerContext ctx, string path)
    {
        var dir = HistoryDir(ctx);
        Directory.CreateDirectory(dir);
        var key = Path.GetRelativePath(ctx.MissionDir, path).Replace('\\', '/').Replace('/', '~');
        File.Copy(path, Path.Combine(dir, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}__{key}"), true);
        foreach (var f in new DirectoryInfo(dir).GetFiles("*__" + key).OrderByDescending(f => f.Name).Skip(50)) try { f.Delete(); } catch { }
    }

    public static List<EventsHistoryItem> History(ServerContext ctx)
    {
        var dir = HistoryDir(ctx);
        if (!Directory.Exists(dir)) return new();
        return new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Take(200).Select(f =>
        {
            var parts = f.Name.Split("__", 2);
            DateTime.TryParseExact(parts[0], "yyyyMMdd-HHmmss-fff", null, System.Globalization.DateTimeStyles.None, out var t);
            return new EventsHistoryItem(f.Name, parts[1].Replace('~', '/'), t, f.Length);
        }).ToList();
    }

    public static void Restore(ServerContext ctx, string name)
    {
        var src = Path.Combine(HistoryDir(ctx), Path.GetFileName(name));
        if (!File.Exists(src) || !name.Contains("__")) throw new WardenException("notFound");
        var rel = name.Split("__", 2)[1].Replace('~', '/');
        var target = Files(ctx).FirstOrDefault(f => f.Rel.Equals(rel, StringComparison.OrdinalIgnoreCase));
        if (target.Path is null) throw new WardenException("lootFileMissing", rel);
        XDocument.Load(src);
        SaveHistory(ctx, target.Path);
        File.Copy(src, target.Path, true);
        ctx.Log.Info($"Events: {rel} restored from {name}.");
    }
}
