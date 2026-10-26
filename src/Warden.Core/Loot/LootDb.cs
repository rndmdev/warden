using System.Xml.Linq;
using Warden.Core.Server;

namespace Warden.Core.Loot;

public sealed record LootFile(string Id, string Rel, string Path, string Source, int Count, string Version, List<string> Errors);

public sealed class LootLimits
{
    public List<string> Categories { get; set; } = new();
    public List<string> Tags { get; set; } = new();
    public List<string> Usages { get; set; } = new();
    public List<string> Values { get; set; } = new();
    /// <summary>user name -> usages (cfglimitsdefinitionuser.xml)</summary>
    public Dictionary<string, List<string>> UserUsages { get; set; } = new();
    public Dictionary<string, List<string>> UserValues { get; set; } = new();
}

public sealed record LootChange(string File, string Name, LootType? Type, bool Delete, bool Add);

public sealed record LootHistoryItem(string Name, string File, DateTime Time, long Size);

/// <summary>All types files of the mission (db/types.xml + the ones listed in cfgeconomycore.xml) and the limits.</summary>
public static class LootDb
{
    public static string MissionDir(ServerContext ctx) => ctx.MissionDir;

    /// <summary>types files in the order the game loads them: db/types.xml first, then cfgeconomycore.xml &lt;ce&gt; entries.</summary>
    public static List<(string Rel, string Path, string Source)> Files(ServerContext ctx)
    {
        var mdir = MissionDir(ctx);
        var list = new List<(string, string, string)>();
        var main = Path.Combine(mdir, "db", "types.xml");
        if (File.Exists(main)) list.Add(("db/types.xml", main, "mission"));
        var core = Path.Combine(mdir, "cfgeconomycore.xml");
        if (File.Exists(core))
        {
            try
            {
                var doc = XDocument.Load(core);
                foreach (var ce in doc.Descendants("ce"))
                {
                    var folder = (string?)ce.Attribute("folder") ?? "";
                    foreach (var f in ce.Elements("file").Where(f => string.Equals((string?)f.Attribute("type"), "types", StringComparison.OrdinalIgnoreCase)))
                    {
                        var rel = (folder.Trim('/', '\\') + "/" + ((string?)f.Attribute("name") ?? "")).TrimStart('/');
                        var full = Path.GetFullPath(Path.Combine(mdir, rel.Replace('/', Path.DirectorySeparatorChar)));
                        if (!full.StartsWith(Path.GetFullPath(mdir), StringComparison.OrdinalIgnoreCase)) continue;
                        if (File.Exists(full) && !list.Any(x => string.Equals(x.Item2, full, StringComparison.OrdinalIgnoreCase))) list.Add((rel, full, "ce"));
                    }
                }
            }
            catch { }
        }
        return list;
    }

    public static LootLimits Limits(ServerContext ctx)
    {
        var l = new LootLimits();
        var mdir = MissionDir(ctx);
        var f = Path.Combine(mdir, "cfglimitsdefinition.xml");
        if (File.Exists(f))
        {
            try
            {
                var d = XDocument.Load(f);
                l.Categories = d.Descendants("category").Select(e => (string?)e.Attribute("name") ?? "").Where(x => x.Length > 0).Distinct().ToList();
                l.Tags = d.Descendants("tag").Select(e => (string?)e.Attribute("name") ?? "").Where(x => x.Length > 0).Distinct().ToList();
                l.Usages = d.Descendants("usage").Select(e => (string?)e.Attribute("name") ?? "").Where(x => x.Length > 0).Distinct().ToList();
                l.Values = d.Descendants("value").Select(e => (string?)e.Attribute("name") ?? "").Where(x => x.Length > 0).Distinct().ToList();
            }
            catch { }
        }
        var u = Path.Combine(mdir, "cfglimitsdefinitionuser.xml");
        if (File.Exists(u))
        {
            try
            {
                var d = XDocument.Load(u);
                foreach (var usr in d.Descendants("usageflags").Elements("user"))
                    l.UserUsages[(string?)usr.Attribute("name") ?? ""] = usr.Elements("usage").Select(e => (string?)e.Attribute("name") ?? "").ToList();
                foreach (var usr in d.Descendants("valueflags").Elements("user"))
                    l.UserValues[(string?)usr.Attribute("name") ?? ""] = usr.Elements("value").Select(e => (string?)e.Attribute("name") ?? "").ToList();
            }
            catch { }
        }
        return l;
    }

    public static string FileId(string rel) => rel.Replace('\\', '/').ToLowerInvariant();

    public static (List<LootFile> Files, List<(string File, LootType Type)> Types) Load(ServerContext ctx)
    {
        var files = new List<LootFile>();
        var types = new List<(string, LootType)>();
        foreach (var (rel, path, source) in Files(ctx))
        {
            var tf = new TypesFile(path);
            var id = FileId(rel);
            files.Add(new LootFile(id, rel, path, source, tf.Types.Count, tf.Version, tf.Errors));
            types.AddRange(tf.Types.Select(t => (id, t)));
        }
        return (files, types);
    }

    /// <summary>
    /// Applies changes file by file. versions = file id -> version the client loaded; a file changed on disk since then is not touched.
    /// Every written file is copied to the history first.
    /// </summary>
    public static int Save(ServerContext ctx, IReadOnlyList<LootChange> changes, IReadOnlyDictionary<string, string> versions)
    {
        var files = Files(ctx).ToDictionary(f => FileId(f.Rel), f => f);
        var written = 0;
        // check everything before writing anything
        var plans = new List<(TypesFile File, Dictionary<string, LootType> Changed, HashSet<string> Deleted, List<LootType> Added)>();
        foreach (var g in changes.GroupBy(c => c.File))
        {
            if (!files.TryGetValue(g.Key, out var f)) throw new WardenException("lootFileMissing", "File not found: " + g.Key);
            var tf = new TypesFile(f.Path);
            if (versions.TryGetValue(g.Key, out var v) && v != tf.Version) throw new WardenException("lootFileChanged", $"{f.Rel} was changed outside the editor. Reload the loot list.");
            var changed = new Dictionary<string, LootType>(StringComparer.OrdinalIgnoreCase);
            var deleted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var added = new List<LootType>();
            foreach (var c in g)
            {
                if (c.Delete) { if (tf.Contains(c.Name)) deleted.Add(c.Name); continue; }
                if (c.Type is null) continue;
                Validate(c.Type);
                if (c.Add || !tf.Contains(c.Name))
                {
                    if (tf.Contains(c.Type.Name) || added.Any(a => a.Name.Equals(c.Type.Name, StringComparison.OrdinalIgnoreCase))) throw new WardenException("lootExists", c.Type.Name);
                    added.Add(c.Type);
                }
                else
                {
                    if (!c.Type.Name.Equals(c.Name, StringComparison.OrdinalIgnoreCase)) throw new WardenException("badValue", "Renaming is not supported: " + c.Name);
                    changed[c.Name] = c.Type;
                }
            }
            foreach (var d in deleted) changed.Remove(d);
            plans.Add((tf, changed, deleted, added));
        }
        foreach (var (tf, changed, deleted, added) in plans)
        {
            if (changed.Count + deleted.Count + added.Count == 0) continue;
            var text = tf.Apply(changed, deleted, added);
            SaveHistory(ctx, tf.Path);
            tf.Write(text);
            written += changed.Count + deleted.Count + added.Count;
            ctx.Log.Info($"Loot: {Path.GetRelativePath(MissionDir(ctx), tf.Path)} - {changed.Count} changed, {added.Count} added, {deleted.Count} deleted.");
        }
        return written;
    }

    public static void Validate(LootType t)
    {
        if (string.IsNullOrWhiteSpace(t.Name) || t.Name.Any(c => char.IsWhiteSpace(c) || c is '<' or '>' or '"' or '&')) throw new WardenException("badValue", "Bad type name: " + t.Name);
        foreach (var (n, v) in new[] { ("nominal", t.Nominal), ("min", t.Min), ("lifetime", t.Lifetime), ("restock", t.Restock), ("cost", t.Cost) })
            if (v < 0) throw new WardenException("badValue", $"{t.Name}: {n} < 0");
        foreach (var (n, v) in new[] { ("quantmin", t.QuantMin), ("quantmax", t.QuantMax) })
            if (v < -1 || v > 100) throw new WardenException("badValue", $"{t.Name}: {n} must be -1 or 0..100");
    }

    // ---------------------------------------------------------------- history

    private static string HistoryDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "loot-history");

    public static void SaveHistory(ServerContext ctx, string path)
    {
        var dir = HistoryDir(ctx);
        Directory.CreateDirectory(dir);
        var rel = Path.GetRelativePath(MissionDir(ctx), path).Replace('\\', '/');
        var key = rel.Replace('/', '~');
        File.Copy(path, Path.Combine(dir, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}__{key}"), true);
        foreach (var f in new DirectoryInfo(dir).GetFiles("*__" + key).OrderByDescending(f => f.Name).Skip(50)) try { f.Delete(); } catch { }
    }

    public static List<LootHistoryItem> History(ServerContext ctx)
    {
        var dir = HistoryDir(ctx);
        if (!Directory.Exists(dir)) return new();
        return new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Take(200).Select(f =>
        {
            var parts = f.Name.Split("__", 2);
            DateTime.TryParseExact(parts[0], "yyyyMMdd-HHmmss-fff", null, System.Globalization.DateTimeStyles.None, out var t);
            return new LootHistoryItem(f.Name, parts[1].Replace('~', '/'), t, f.Length);
        }).ToList();
    }

    /// <summary>Puts a history copy back (the current file goes to the history first, so a restore can be undone).</summary>
    public static void Restore(ServerContext ctx, string name)
    {
        var src = Path.Combine(HistoryDir(ctx), Path.GetFileName(name));
        if (!File.Exists(src) || !name.Contains("__")) throw new WardenException("notFound");
        var rel = name.Split("__", 2)[1].Replace('~', '/');
        var target = Files(ctx).FirstOrDefault(f => f.Rel.Equals(rel, StringComparison.OrdinalIgnoreCase));
        if (target.Path is null) throw new WardenException("lootFileMissing", rel);
        XDocument.Load(src);   // must be valid
        SaveHistory(ctx, target.Path);
        File.Copy(src, target.Path, true);
        ctx.Log.Info($"Loot: {rel} restored from {name}.");
    }
}
