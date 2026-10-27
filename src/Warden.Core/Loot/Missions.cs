using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Loot;

public sealed record VanillaChange(string Name, string Kind, LootType Vanilla, LootType? Mine, LootType? Base, string? File);

/// <summary>
/// Own mission folder vs the vanilla one (dayzOffline.&lt;world&gt;), which SteamCMD overwrites on updates.
/// When an own mission is created, the vanilla types.xml is kept as a "base" snapshot, so later vanilla
/// updates can be merged in three ways: new items, safe updates (you did not touch the item), conflicts.
/// </summary>
public static partial class Missions
{
    [GeneratedRegex(@"^[A-Za-z0-9_\-]{1,40}$")] private static partial Regex NameRx();

    public static bool IsVanilla(string template) => template.StartsWith("dayzOffline.", StringComparison.OrdinalIgnoreCase);

    /// <summary>"myserver.chernarusplus" -> "chernarusplus" (the part after the first dot tells the game which map it is).</summary>
    public static string World(string template) { var i = template.IndexOf('.'); return i < 0 ? template : template[(i + 1)..]; }

    public static string? VanillaDir(ServerContext ctx)
    {
        if (!Directory.Exists(ctx.MissionsDir)) return null;
        var want = "dayzOffline." + World(ctx.Template);
        return Directory.GetDirectories(ctx.MissionsDir).FirstOrDefault(d => string.Equals(Path.GetFileName(d), want, StringComparison.OrdinalIgnoreCase));
    }

    private static string BaseDir(ServerContext ctx, string template) => Path.Combine(ctx.StateDir, "mission-base", template);

    /// <summary>The template a new own mission would get; throws if the name is bad or taken.</summary>
    public static string CheckName(ServerContext ctx, string name)
    {
        name = name.Trim();
        if (!NameRx().IsMatch(name)) throw new WardenException("badMissionName");
        var template = $"{name}.{World(ctx.Template)}";
        if (Directory.Exists(Path.Combine(ctx.MissionsDir, template))) throw new WardenException("missionExists", template);
        return template;
    }

    /// <summary>Copies the current mission (with the world in storage_*) to "&lt;name&gt;.&lt;world&gt;" and switches the server to it.</summary>
    public static string CreateCustom(ServerContext ctx, string name, bool serverRunning, Action<string>? log = null)
    {
        if (serverRunning) throw new WardenException("stopFirst");
        name = name.Trim();
        if (!NameRx().IsMatch(name)) throw new WardenException("badMissionName");
        var src = ctx.MissionDir;
        if (!Directory.Exists(src)) throw new WardenException("lootNoMission", src);
        var template = $"{name}.{World(ctx.Template)}";
        var dst = Path.Combine(ctx.MissionsDir, template);
        if (Directory.Exists(dst)) throw new WardenException("missionExists", template);
        log?.Invoke($"Copying {Path.GetFileName(src)} -> {template} ...");
        CopyTree(src, dst);
        // the vanilla state at this moment is the base for later merges
        var vanilla = VanillaDir(ctx);
        var baseTypes = vanilla != null ? Path.Combine(vanilla, "db", "types.xml") : Path.Combine(src, "db", "types.xml");
        if (File.Exists(baseTypes))
        {
            var bd = BaseDir(ctx, template);
            Directory.CreateDirectory(Path.Combine(bd, "db"));
            File.Copy(baseTypes, Path.Combine(bd, "db", "types.xml"), true);
        }
        foreach (var rel in new[] { "db/events.xml", "cfgspawnabletypes.xml", "cfgrandompresets.xml" })
        {
            var from = Path.Combine(vanilla ?? src, rel.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(from)) continue;
            var to = Path.Combine(BaseDir(ctx, template), rel.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(from, to, true);
        }
        ctx.Update(p => p.Settings.Values["template"] = template);
        ServerFiles.WriteConfig(ctx);
        ctx.Log.Ok($"Own mission created: {template} (copied from {Path.GetFileName(src)}). The server now uses it.");
        return template;
    }

    private static void CopyTree(string src, string dst)
    {
        Directory.CreateDirectory(dst);
        foreach (var d in Directory.EnumerateDirectories(src, "*", SearchOption.AllDirectories))
            Directory.CreateDirectory(Path.Combine(dst, Path.GetRelativePath(src, d)));
        foreach (var f in Directory.EnumerateFiles(src, "*", SearchOption.AllDirectories))
            File.Copy(f, Path.Combine(dst, Path.GetRelativePath(src, f)), false);
    }

    // ------------------------------------------------------------ vanilla updates

    private static string Key(LootType t) => JsonSerializer.Serialize(new
    {
        t.Nominal, t.Lifetime, t.Restock, t.Min, t.QuantMin, t.QuantMax, t.Cost,
        Flags = t.Flags?.OrderBy(k => k.Key).ToList(), t.Category, t.Usage, t.Value, t.Tag, t.Extra,
    });

    private static string IgnoredFile(ServerContext ctx) => Path.Combine(BaseDir(ctx, ctx.Template), "ignored.json");

    private static Dictionary<string, string> Ignored(ServerContext ctx)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(IgnoredFile(ctx))) ?? new(); } catch { return new(); }
    }

    /// <summary>What vanilla has that the own mission does not. Null when the server runs the vanilla mission itself.</summary>
    public static List<VanillaChange>? VanillaChanges(ServerContext ctx)
    {
        if (IsVanilla(ctx.Template)) return null;
        var vdir = VanillaDir(ctx);
        var vfile = vdir != null ? Path.Combine(vdir, "db", "types.xml") : null;
        if (vfile is null || !File.Exists(vfile)) return new();
        var vanilla = new TypesFile(vfile).Types.GroupBy(t => t.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var bfile = Path.Combine(BaseDir(ctx, ctx.Template), "db", "types.xml");
        Dictionary<string, LootType>? bas = File.Exists(bfile)
            ? new TypesFile(bfile).Types.GroupBy(t => t.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase) : null;
        // the game uses the last definition loaded, so later files win
        var (_, types) = LootDb.Load(ctx);
        var mine = new Dictionary<string, (string File, LootType Type)>(StringComparer.OrdinalIgnoreCase);
        foreach (var (f, t) in types) mine[t.Name] = (f, t);
        var ignored = Ignored(ctx);

        var outp = new List<VanillaChange>();
        foreach (var (name, v) in vanilla)
        {
            var vk = Key(v);
            if (ignored.TryGetValue(name, out var ik) && ik == vk) continue;
            LootType? b = null; bas?.TryGetValue(name, out b);
            if (!mine.TryGetValue(name, out var m))
            {
                if (b != null) continue;                     // it was in the base and you removed it: keep it removed
                outp.Add(new VanillaChange(name, "new", v, null, null, null));
                continue;
            }
            if (b is null) continue;                         // no base: we cannot tell who changed what
            var bk = Key(b);
            if (vk == bk || Key(m.Type) == vk) continue;     // vanilla did not change, or you already have the same
            outp.Add(new VanillaChange(name, Key(m.Type) == bk ? "update" : "conflict", v, m.Type, b, m.File));
        }
        return outp.OrderBy(c => c.Kind switch { "new" => 0, "update" => 1, _ => 2 }).ThenBy(c => c.Name).ToList();
    }

    /// <summary>Applies vanilla versions for the given names (new ones go to db/types.xml), or marks them as skipped.</summary>
    public static int ApplyVanilla(ServerContext ctx, ICollection<string> names, bool skip)
    {
        var changes = VanillaChanges(ctx) ?? throw new WardenException("missionVanilla");
        var pick = changes.Where(c => names.Contains(c.Name, StringComparer.OrdinalIgnoreCase)).ToList();
        if (pick.Count == 0) return 0;
        if (skip)
        {
            var ign = Ignored(ctx);
            foreach (var c in pick) ign[c.Name] = Key(c.Vanilla);
            Directory.CreateDirectory(Path.GetDirectoryName(IgnoredFile(ctx))!);
            File.WriteAllText(IgnoredFile(ctx), JsonSerializer.Serialize(ign));
            ctx.Log.Info($"Vanilla updates skipped: {pick.Count}.");
            return pick.Count;
        }
        var files = LootDb.Files(ctx);
        var main = files.FirstOrDefault(f => f.Rel == "db/types.xml");
        if (main.Path is null) throw new WardenException("lootFileMissing", "db/types.xml");
        var list = new List<LootChange>();
        foreach (var c in pick)
        {
            var t = c.Vanilla.Clone();
            if (c.Kind == "new") list.Add(new LootChange("db/types.xml", c.Name, t, false, true));
            else { t.Layout = c.Mine?.Layout ?? t.Layout; list.Add(new LootChange(c.File!, c.Name, t, false, false)); }
        }
        var n = LootDb.Save(ctx, list, new Dictionary<string, string>());
        ctx.Log.Ok($"Vanilla updates applied: {n}.");
        return n;
    }
}
