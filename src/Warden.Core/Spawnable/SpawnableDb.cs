using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Warden.Core.Server;

namespace Warden.Core.Spawnable;

public sealed record SpawnableFileInfo(string Id, string Rel, string Kind, string Source, int Count, string Version, bool Strict, List<string> Errors);
/// <summary>Idx = position among the top-level elements of the file; null = a new element.</summary>
public sealed record SpawnableChange(string File, int? Idx, string Name, CeNode? Node, bool Delete);
public sealed record SpawnableHistoryItem(string Name, string File, DateTime Time, long Size);

/// <summary>
/// "Item contents": cfgspawnabletypes.xml (what spawns on/in an item: attachments, cargo, damage) and
/// cfgrandompresets.xml (named attachment/cargo sets), plus the mod files listed in cfgeconomycore.xml.
/// </summary>
public static class SpawnableDb
{
    public const string Types = "types", Presets = "presets";

    private static readonly Regex NameRx = new(@"^[A-Za-z0-9_.\-]+$");
    private static readonly Regex TagRx = new(@"^[A-Za-z_][A-Za-z0-9_.\-]*$");

    public static List<(string Rel, string Path, string Kind, string Source)> Files(ServerContext ctx)
    {
        var mdir = ctx.MissionDir;
        var list = new List<(string, string, string, string)>();
        void Main(string name, string kind) { var p = Path.Combine(mdir, name); if (File.Exists(p)) list.Add((name, p, kind, "mission")); }
        Main("cfgspawnabletypes.xml", Types);
        Main("cfgrandompresets.xml", Presets);
        var core = Path.Combine(mdir, "cfgeconomycore.xml");
        if (!File.Exists(core)) return list;
        try
        {
            foreach (var ce in XDocument.Load(core).Descendants("ce"))
            {
                var folder = (string?)ce.Attribute("folder") ?? "";
                foreach (var f in ce.Elements("file"))
                {
                    var type = ((string?)f.Attribute("type") ?? "").ToLowerInvariant();
                    var kind = type == "spawnabletypes" ? Types : type == "randompresets" ? Presets : null;
                    if (kind == null) continue;
                    var rel = (folder.Trim('/', '\\') + "/" + ((string?)f.Attribute("name") ?? "")).TrimStart('/');
                    var full = Path.GetFullPath(Path.Combine(mdir, rel.Replace('/', Path.DirectorySeparatorChar)));
                    if (!full.StartsWith(Path.GetFullPath(mdir), StringComparison.OrdinalIgnoreCase)) continue;
                    if (File.Exists(full) && !list.Any(x => string.Equals(x.Item2, full, StringComparison.OrdinalIgnoreCase))) list.Add((rel, full, kind, "ce"));
                }
            }
        }
        catch { }
        return list;
    }

    public static string FileId(string rel) => rel.Replace('\\', '/').ToLowerInvariant();

    public static (List<SpawnableFileInfo> Files, List<(string File, int Idx, CeNode Node)> Nodes) Load(ServerContext ctx)
    {
        var files = new List<SpawnableFileInfo>();
        var nodes = new List<(string, int, CeNode)>();
        foreach (var (rel, path, kind, source) in Files(ctx))
        {
            var f = new CeXmlFile(path);
            var id = FileId(rel);
            files.Add(new SpawnableFileInfo(id, rel, kind, source, f.Count, f.Version, f.Strict, f.Errors));
            for (var i = 0; i < f.Nodes.Count; i++) nodes.Add((id, i, f.Nodes[i]));
        }
        return (files, nodes);
    }

    // ---------------------------------------------------------------- validation

    private static void Bad(string what) => throw new WardenException("badValue", what);

    private static void Chance(CeNode n, string attr, string where)
    {
        var v = n.Attr(attr);
        if (v == null) return;
        if (!double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) || d < 0 || d > 1) Bad($"{where}: {attr}=\"{v}\" (0..1)");
    }

    private static void Common(CeNode n, string where)
    {
        if (n.Tag == null) { if ((n.Text ?? "").Contains("-->")) Bad(where + ": comment"); return; }
        if (!TagRx.IsMatch(n.Tag)) Bad(where + ": <" + n.Tag + ">");
        foreach (var a in n.Attrs) if (a.Length != 2 || !TagRx.IsMatch(a[0]) || a[1].Contains('\n')) Bad(where + ": attribute");
        foreach (var k in n.Kids) Common(k, where);
    }

    private static void Items(CeNode block, string where)
    {
        foreach (var it in block.Kids)
        {
            if (it.Tag == null) continue;
            if (it.Tag != "item") continue; // unknown elements kept as they are
            var nm = it.Attr("name");
            if (nm == null || !NameRx.IsMatch(nm)) Bad($"{where}: item \"{nm}\"");
            Chance(it, "chance", where + "/" + nm);
        }
    }

    public static void Validate(string kind, CeNode n)
    {
        var name = n.Attr("name") ?? "";
        Common(n, name);
        if (kind == Types)
        {
            if (n.Tag != "type" || !NameRx.IsMatch(name)) Bad("type \"" + name + "\"");
            foreach (var b in n.Kids.Where(k => k.Tag != null))
                switch (b.Tag)
                {
                    case "damage": Chance(b, "min", name + "/damage"); Chance(b, "max", name + "/damage"); break;
                    case "attachments":
                    case "cargo":
                        Chance(b, "chance", name + "/" + b.Tag);
                        var p = b.Attr("preset");
                        if (p != null && !NameRx.IsMatch(p)) Bad($"{name}: preset \"{p}\"");
                        Items(b, name);
                        break;
                    case "tag": if (!NameRx.IsMatch(b.Attr("name") ?? "")) Bad(name + ": tag"); break;
                }
        }
        else
        {
            if (n.Tag is not ("cargo" or "attachments") || !NameRx.IsMatch(name)) Bad("preset \"" + name + "\"");
            Chance(n, "chance", name);
            Items(n, name);
        }
    }

    // ---------------------------------------------------------------- save

    public static int Save(ServerContext ctx, IReadOnlyList<SpawnableChange> changes, IReadOnlyDictionary<string, string> versions)
    {
        var files = Files(ctx).ToDictionary(f => FileId(f.Rel), f => f);
        var plans = new List<(CeXmlFile File, Dictionary<int, CeNode> Changed, HashSet<int> Deleted, List<CeNode> Added)>();
        foreach (var g in changes.GroupBy(c => c.File))
        {
            if (!files.TryGetValue(g.Key, out var f)) throw new WardenException("lootFileMissing", "File not found: " + g.Key);
            var cf = new CeXmlFile(f.Path);
            if (cf.Errors.Count > 0) throw new WardenException("badValue", f.Rel + ": " + string.Join("; ", cf.Errors));
            if (versions.TryGetValue(g.Key, out var v) && v != cf.Version) throw new WardenException("lootFileChanged", $"{f.Rel} was changed outside the editor. Reload the list.");
            var changed = new Dictionary<int, CeNode>();
            var deleted = new HashSet<int>();
            var added = new List<CeNode>();
            foreach (var c in g)
            {
                if (c.Idx is int i)
                {
                    // the element at that place must still be the one the editor showed
                    if (i < 0 || i >= cf.Nodes.Count || !string.Equals(cf.Nodes[i].Attr("name"), c.Name, StringComparison.Ordinal))
                        throw new WardenException("lootFileChanged", $"{f.Rel} was changed outside the editor. Reload the list.");
                    if (c.Delete) { deleted.Add(i); changed.Remove(i); continue; }
                    if (c.Node is null || deleted.Contains(i)) continue;
                    Validate(f.Kind, c.Node);
                    changed[i] = c.Node;
                }
                else if (!c.Delete && c.Node != null)
                {
                    Validate(f.Kind, c.Node);
                    added.Add(c.Node);
                }
            }
            plans.Add((cf, changed, deleted, added));
        }
        var written = 0;
        foreach (var (cf, changed, deleted, added) in plans)
        {
            if (changed.Count + deleted.Count + added.Count == 0) continue;
            var text = cf.Apply(changed, deleted, added);
            if (text == cf.Text) continue;
            SaveHistory(ctx, cf.Path);
            cf.Write(text);
            written += changed.Count + deleted.Count + added.Count;
            ctx.Log.Info($"Item contents: {Path.GetRelativePath(ctx.MissionDir, cf.Path)} - {changed.Count} changed, {added.Count} added, {deleted.Count} deleted.");
        }
        return written;
    }

    // ---------------------------------------------------------------- history

    private static string HistoryDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "spawnable-history");

    public static void SaveHistory(ServerContext ctx, string path)
    {
        var dir = HistoryDir(ctx);
        Directory.CreateDirectory(dir);
        var key = Path.GetRelativePath(ctx.MissionDir, path).Replace('\\', '/').Replace('/', '~');
        File.Copy(path, Path.Combine(dir, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}__{key}"), true);
        foreach (var f in new DirectoryInfo(dir).GetFiles("*__" + key).OrderByDescending(f => f.Name).Skip(50)) try { f.Delete(); } catch { }
    }

    public static List<SpawnableHistoryItem> History(ServerContext ctx)
    {
        var dir = HistoryDir(ctx);
        if (!Directory.Exists(dir)) return new();
        return new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Take(200).Select(f =>
        {
            var parts = f.Name.Split("__", 2);
            DateTime.TryParseExact(parts[0], "yyyyMMdd-HHmmss-fff", null, DateTimeStyles.None, out var t);
            return new SpawnableHistoryItem(f.Name, parts[1].Replace('~', '/'), t, f.Length);
        }).ToList();
    }

    public static void Restore(ServerContext ctx, string name)
    {
        var src = Path.Combine(HistoryDir(ctx), Path.GetFileName(name));
        if (!File.Exists(src) || !name.Contains("__")) throw new WardenException("notFound");
        var rel = name.Split("__", 2)[1].Replace('~', '/');
        var target = Files(ctx).FirstOrDefault(f => f.Rel.Equals(rel, StringComparison.OrdinalIgnoreCase));
        if (target.Path is null) throw new WardenException("lootFileMissing", rel);
        if (new CeXmlFile(src).Errors.Count > 0) throw new WardenException("badValue", name);
        SaveHistory(ctx, target.Path);
        File.Copy(src, target.Path, true);
        ctx.Log.Info($"Item contents: {rel} restored from {name}.");
    }
}
