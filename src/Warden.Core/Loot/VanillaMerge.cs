using System.Text;
using System.Text.Json;
using Warden.Core.Events;
using Warden.Core.Server;
using Warden.Core.Spawnable;

namespace Warden.Core.Loot;

/// <summary>A vanilla change for events, item contents or presets: new, update (you did not touch it) or conflict.</summary>
public sealed record VanillaItem(string Name, string Kind, string? File, string Vanilla, string? Mine, string? Base);

/// <summary>
/// Three-way merge of vanilla updates (base snapshot / own mission / current vanilla) for events.xml,
/// cfgspawnabletypes.xml and cfgrandompresets.xml - the same idea as the loot merge in <see cref="Missions"/>.
/// </summary>
public static class VanillaMerge
{
    public static readonly string[] Kinds = { "events", "spawnable", "presets" };

    public static string Rel(string kind) => kind switch
    {
        "events" => "db/events.xml",
        "spawnable" => "cfgspawnabletypes.xml",
        "presets" => "cfgrandompresets.xml",
        _ => throw new WardenException("badValue", kind),
    };

    private sealed record Entry(string Name, string Key, string Text, object Item, string? File, int? Idx);

    private static string BaseDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "mission-base", ctx.Template);
    private static string BootstrapFile(ServerContext ctx, string kind) => Path.Combine(BaseDir(ctx), kind + "-base.json");
    private static string IgnoredFile(ServerContext ctx, string kind) => Path.Combine(BaseDir(ctx), "ignored-" + kind + ".json");

    // ---------------------------------------------------------------- keys and texts

    private static readonly JsonSerializerOptions KeyJson = new() { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };

    private static string EventKey(DzEvent e) => JsonSerializer.Serialize(new
    {
        e.Nominal, e.Min, e.Max, e.Lifetime, e.Restock, e.SafeRadius, e.DistanceRadius, e.CleanupRadius, e.Secondary,
        Flags = e.Flags?.OrderBy(k => k.Key).ToList(), e.Position, e.Limit, e.Active,
        Children = e.Children?.Select(c => new { c.Type, c.Min, c.Max, c.LootMin, c.LootMax, Other = c.Other.OrderBy(k => k.Key).ToList() }),
        e.Extra,
    }, KeyJson);

    /// <summary>Content of a node without comments and with attributes in a fixed order.</summary>
    public static string NodeKey(CeNode n)
    {
        var sb = new StringBuilder();
        void W(CeNode x)
        {
            if (x.Tag == null) return;
            sb.Append('<').Append(x.Tag);
            foreach (var a in x.Attrs.OrderBy(a => a[0], StringComparer.Ordinal)) sb.Append(' ').Append(a[0]).Append('=').Append(a[1]);
            sb.Append('|').Append(x.Text?.Trim()).Append('[');
            foreach (var k in x.Kids) W(k);
            sb.Append("]>");
        }
        W(n);
        return sb.ToString();
    }

    /// <summary>Readable XML of a node for the dialog.</summary>
    public static string NodeText(CeNode n)
    {
        var sb = new StringBuilder();
        void W(CeNode x, string ind)
        {
            if (x.Tag == null) { sb.Append(ind).Append("<!--").Append(x.Text).Append("-->\n"); return; }
            sb.Append(ind).Append('<').Append(x.Tag);
            foreach (var a in x.Attrs) sb.Append(' ').Append(a[0]).Append("=\"").Append(a[1]).Append('"');
            if (x.Kids.Count == 0 && x.Text == null) { sb.Append(" />\n"); return; }
            if (x.Kids.Count == 0) { sb.Append('>').Append(x.Text).Append("</").Append(x.Tag).Append(">\n"); return; }
            sb.Append(">\n");
            foreach (var k in x.Kids) W(k, ind + "  ");
            sb.Append(ind).Append("</").Append(x.Tag).Append(">\n");
        }
        W(n, "");
        return sb.ToString().TrimEnd();
    }

    private static string NodeName(string kind, CeNode n) => kind == "presets" ? n.Tag + ":" + n.Attr("name") : n.Attr("name") ?? "";

    private static void StripIds(CeNode n) { n.Id = null; foreach (var k in n.Kids) StripIds(k); }

    // ---------------------------------------------------------------- loading

    /// <summary>A vanilla/base file: first definition of every name wins (later duplicates are the file's own problem).</summary>
    private static Dictionary<string, Entry> LoadFile(string kind, string path)
    {
        var d = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);
        if (kind == "events")
        {
            var ef = new EventsFile(path);
            foreach (var e in ef.Events) if (!d.ContainsKey(e.Name)) d[e.Name] = new Entry(e.Name, EventKey(e), ef.Render(e, "").Replace("\r\n", "\n"), e, null, null);
            return d;
        }
        var cf = new CeXmlFile(path);
        foreach (var n in cf.Nodes)
        {
            if (n.Tag == null || (kind == "spawnable" && n.Tag != "type") || (kind == "presets" && n.Tag is not ("cargo" or "attachments"))) continue;
            var name = NodeName(kind, n);
            if (!d.ContainsKey(name)) d[name] = new Entry(name, NodeKey(n), NodeText(n), n, null, null);
        }
        return d;
    }

    /// <summary>The own mission (all files of the kind): the game uses the last definition, so later ones win.</summary>
    private static Dictionary<string, Entry> LoadMine(ServerContext ctx, string kind)
    {
        var d = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);
        if (kind == "events")
        {
            var (files, events) = EventsDb.Load(ctx);
            var render = files.Count > 0 ? new EventsFile(files[0].Path) : null;
            foreach (var (f, e) in events) d[e.Name] = new Entry(e.Name, EventKey(e), render?.Render(e, "").Replace("\r\n", "\n") ?? e.Name, e, f, null);
            return d;
        }
        var (sfiles, nodes) = SpawnableDb.Load(ctx);
        var want = kind == "spawnable" ? SpawnableDb.Types : SpawnableDb.Presets;
        var ids = sfiles.Where(f => f.Kind == want).Select(f => f.Id).ToHashSet();
        foreach (var (f, idx, n) in nodes)
        {
            if (!ids.Contains(f) || n.Tag == null) continue;
            var name = NodeName(kind, n);
            d[name] = new Entry(name, NodeKey(n), NodeText(n), n, f, idx);
        }
        return d;
    }

    private sealed record BootEntry(string Key, string Text);

    /// <summary>
    /// The base: the vanilla file kept when the own mission was created, or - for missions made before Warden kept
    /// one - a snapshot taken now of the vanilla items the mission already has (so missing ones still show as new).
    /// </summary>
    private static Dictionary<string, (string Key, string Text)> LoadBase(ServerContext ctx, string kind, Dictionary<string, Entry> vanilla, Dictionary<string, Entry> mine)
    {
        var xml = Path.Combine(BaseDir(ctx), Rel(kind).Replace('/', Path.DirectorySeparatorChar));
        if (File.Exists(xml))
            return LoadFile(kind, xml).ToDictionary(x => x.Key, x => (x.Value.Key, x.Value.Text), StringComparer.OrdinalIgnoreCase);
        var boot = BootstrapFile(ctx, kind);
        try
        {
            if (File.Exists(boot))
            {
                var b = JsonSerializer.Deserialize<Dictionary<string, BootEntry>>(File.ReadAllText(boot));
                if (b != null) return b.ToDictionary(x => x.Key, x => (x.Value.Key, x.Value.Text), StringComparer.OrdinalIgnoreCase);
            }
        }
        catch { }
        var snap = vanilla.Where(v => mine.ContainsKey(v.Key)).ToDictionary(v => v.Key, v => new BootEntry(v.Value.Key, v.Value.Text), StringComparer.OrdinalIgnoreCase);
        Directory.CreateDirectory(Path.GetDirectoryName(boot)!);
        File.WriteAllText(boot, JsonSerializer.Serialize(snap));
        ctx.Log.Info($"Vanilla base for {Rel(kind)} taken now ({snap.Count} entries): later vanilla changes will be offered from here on.");
        return snap.ToDictionary(x => x.Key, x => (x.Value.Key, x.Value.Text), StringComparer.OrdinalIgnoreCase);
    }

    private static Dictionary<string, string> Ignored(ServerContext ctx, string kind)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(IgnoredFile(ctx, kind))) ?? new(); } catch { return new(); }
    }

    // ---------------------------------------------------------------- merge

    private static (List<VanillaItem> Items, Dictionary<string, Entry> Vanilla, Dictionary<string, Entry> Mine) Compute(ServerContext ctx, string kind)
    {
        var vdir = Missions.VanillaDir(ctx);
        var vfile = vdir != null ? Path.Combine(vdir, Rel(kind).Replace('/', Path.DirectorySeparatorChar)) : null;
        if (vfile is null || !File.Exists(vfile)) return (new(), new(), new());
        var vanilla = LoadFile(kind, vfile);
        var mine = LoadMine(ctx, kind);
        var bas = LoadBase(ctx, kind, vanilla, mine);
        var ignored = Ignored(ctx, kind);
        var outp = new List<VanillaItem>();
        foreach (var (name, v) in vanilla)
        {
            if (ignored.TryGetValue(name, out var ik) && ik == v.Key) continue;
            var hasBase = bas.TryGetValue(name, out var b);
            if (!mine.TryGetValue(name, out var m))
            {
                if (hasBase) continue;                      // it was in the base and you removed it: keep it removed
                outp.Add(new VanillaItem(name, "new", null, v.Text, null, null));
                continue;
            }
            if (!hasBase) continue;                         // no base: we cannot tell who changed what
            if (v.Key == b.Key || m.Key == v.Key) continue; // vanilla did not change, or you already have the same
            outp.Add(new VanillaItem(name, m.Key == b.Key ? "update" : "conflict", m.File, v.Text, m.Text, b.Text));
        }
        return (outp.OrderBy(c => c.Kind switch { "new" => 0, "update" => 1, _ => 2 }).ThenBy(c => c.Name).ToList(), vanilla, mine);
    }

    /// <summary>Null when the server runs the vanilla mission itself.</summary>
    public static List<VanillaItem>? Changes(ServerContext ctx, string kind)
    {
        Rel(kind);
        if (Missions.IsVanilla(ctx.Template)) return null;
        return Compute(ctx, kind).Items;
    }

    public static int Apply(ServerContext ctx, string kind, ICollection<string> names, bool skip)
    {
        Rel(kind);
        if (Missions.IsVanilla(ctx.Template)) throw new WardenException("missionVanilla");
        var (items, vanilla, mine) = Compute(ctx, kind);
        var pick = items.Where(c => names.Contains(c.Name, StringComparer.OrdinalIgnoreCase)).ToList();
        if (pick.Count == 0) return 0;
        if (skip)
        {
            var ign = Ignored(ctx, kind);
            foreach (var c in pick) ign[c.Name] = vanilla[c.Name].Key;
            Directory.CreateDirectory(BaseDir(ctx));
            File.WriteAllText(IgnoredFile(ctx, kind), JsonSerializer.Serialize(ign));
            ctx.Log.Info($"Vanilla updates skipped ({Rel(kind)}): {pick.Count}.");
            return pick.Count;
        }
        int n;
        if (kind == "events")
        {
            var main = EventsDb.FileId(Rel(kind));
            if (!EventsDb.Files(ctx).Any(f => EventsDb.FileId(f.Rel) == main)) throw new WardenException("lootFileMissing", Rel(kind));
            var list = new List<EventChange>();
            foreach (var c in pick)
            {
                var ev = JsonSerializer.Deserialize<DzEvent>(JsonSerializer.Serialize((DzEvent)vanilla[c.Name].Item))!;
                if (c.Kind == "new") list.Add(new EventChange(main, c.Name, ev, false, true));
                else
                {
                    var m = mine[c.Name];
                    ev.Layout = ((DzEvent)m.Item).Layout;
                    list.Add(new EventChange(m.File!, ((DzEvent)m.Item).Name, ev, false, false));
                }
            }
            n = EventsDb.Save(ctx, list, new Dictionary<string, string>());
        }
        else
        {
            var main = SpawnableDb.FileId(Rel(kind));
            if (!SpawnableDb.Files(ctx).Any(f => SpawnableDb.FileId(f.Rel) == main)) throw new WardenException("lootFileMissing", Rel(kind));
            var list = new List<SpawnableChange>();
            foreach (var c in pick)
            {
                // vanilla node ids point into the vanilla file: drop them so the node is written fresh
                var node = JsonSerializer.Deserialize<CeNode>(JsonSerializer.Serialize((CeNode)vanilla[c.Name].Item))!;
                StripIds(node);
                if (c.Kind == "new") list.Add(new SpawnableChange(main, null, node.Attr("name") ?? "", node, false));
                else { var m = mine[c.Name]; list.Add(new SpawnableChange(m.File!, m.Idx, ((CeNode)m.Item).Attr("name") ?? "", node, false)); }
            }
            n = SpawnableDb.Save(ctx, list, new Dictionary<string, string>());
        }
        ctx.Log.Ok($"Vanilla updates applied ({Rel(kind)}): {n}.");
        return n;
    }
}
