using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Warden.Core.GameData;

/// <summary>What the game knows about a class: in-game name, description, weight, inventory size, ammo and magazines.</summary>
public sealed class ItemInfo
{
    public string Class { get; set; } = "";
    public string? Name { get; set; }
    public string? Desc { get; set; }
    public int? Weight { get; set; }
    public int? W { get; set; }
    public int? H { get; set; }
    /// <summary>vehicles (most items), weapons or magazines - the config section.</summary>
    public string Kind { get; set; } = "";
    public int? Capacity { get; set; }
    public List<string>? Ammo { get; set; }
    public List<string>? Mags { get; set; }
    /// <summary>"DayZ" or the mod folder (@Name) that defines the class last.</summary>
    public string Source { get; set; } = "";
}

/// <summary>
/// Index of item classes built from the server's PBOs (addons, dta, mods): config.bin/config.cpp files and stringtable.csv.
/// Read-only; cached in the state folder and rebuilt when a PBO changes.
/// </summary>
public static class ItemIndex
{
    private static readonly string[] Sections = { "CfgVehicles", "CfgWeapons", "CfgMagazines" };

    public sealed record Source(string Pbo, string Label);

    private static readonly string[] NoItems = { "worlds_", "structures_", "sounds_", "anims_", "rocks", "plants", "water", "surfaces", "graphics", "gui", "scripts", "bin", "system" };

    public static List<Source> Pbos(string serverDir, IEnumerable<string> modDirs)
    {
        var list = new List<Source>();
        void Dir(string dir, string label)
        {
            if (!Directory.Exists(dir)) return;
            foreach (var f in Directory.GetFiles(dir, "*.pbo").OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
            {
                // vanilla archives without items (terrains, buildings, sounds, animations): not worth reading
                if (label == "DayZ" && NoItems.Any(p => Path.GetFileName(f).StartsWith(p, StringComparison.OrdinalIgnoreCase))) continue;
                list.Add(new Source(f, label));
            }
        }
        Dir(Path.Combine(serverDir, "dta"), "DayZ");
        Dir(Path.Combine(serverDir, "addons"), "DayZ");
        foreach (var m in modDirs)
        {
            var label = Path.GetFileName(m.TrimEnd('\\', '/'));
            var sub = Directory.Exists(m) ? Directory.GetDirectories(m).FirstOrDefault(d => Path.GetFileName(d).Equals("addons", StringComparison.OrdinalIgnoreCase)) : null;
            if (sub != null) Dir(sub, label);
        }
        return list;
    }

    public static string Signature(IEnumerable<Source> pbos)
    {
        var sb = new StringBuilder("v2|");
        foreach (var s in pbos)
        {
            var fi = new FileInfo(s.Pbo);
            sb.Append(s.Pbo).Append('|').Append(fi.Length).Append('|').Append(fi.LastWriteTimeUtc.Ticks).Append('\n');
        }
        return Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(sb.ToString())))[..16];
    }

    /// <summary>Reads the configs and string tables of the given PBOs. Skips files it cannot read (reported in <paramref name="errors"/>).</summary>
    public static Dictionary<string, ItemInfo> Build(IReadOnlyList<Source> pbos, List<string> errors, CancellationToken ct = default)
    {
        var root = new CfgClass { Name = "" };
        var owner = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); // section/class -> source label
        var strings = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        void MergeConfig(CfgClass cfg, string label)
        {
            foreach (var sec in Sections)
            {
                var s = cfg.Sub(sec);
                if (s == null) continue;
                foreach (var (n, c) in s.Classes) if (c.Full) owner[sec + "/" + n] = label;
                var mine = root.Sub(sec);
                if (mine == null) { s.Owner = root; root.Classes[sec] = s; }
                else mine.Merge(s, true);
            }
        }

        foreach (var src in pbos)
        {
            ct.ThrowIfCancellationRequested();
            Pbo pbo;
            try { pbo = new Pbo(src.Pbo); }
            catch (Exception ex) { errors.Add(Path.GetFileName(src.Pbo) + ": " + ex.Message); continue; }

            var binDirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var e in pbo.Entries)
            {
                var slash = e.Name.LastIndexOf('\\');
                var file = e.Name[(slash + 1)..];
                if (file.Equals("config.bin", StringComparison.OrdinalIgnoreCase))
                    binDirs.Add(slash >= 0 ? e.Name[..slash] : "");
            }

            foreach (var e in pbo.Entries)
            {
                var slash = e.Name.LastIndexOf('\\');
                var dir = slash >= 0 ? e.Name[..slash] : "";
                var file = e.Name[(slash + 1)..]; // PBO paths use '\' on every OS
                try
                {
                    if (file.Equals("config.bin", StringComparison.OrdinalIgnoreCase))
                    {
                        MergeConfig(RapConfig.Parse(pbo.Read(e)), src.Label);
                    }
                    else if (file.Equals("config.cpp", StringComparison.OrdinalIgnoreCase))
                    {
                        if (binDirs.Contains(dir)) continue;
                        var raw = pbo.Read(e);
                        MergeConfig(RapConfig.IsRap(raw) ? RapConfig.Parse(raw) : TextConfig.Parse(raw), src.Label);
                    }
                    else if (file.Equals("stringtable.csv", StringComparison.OrdinalIgnoreCase))
                        ReadStrings(pbo.Read(e), strings);
                }
                catch (Exception ex) { errors.Add($"{Path.GetFileName(src.Pbo)}/{e.Name}: {ex.Message}"); }
            }
        }

        var items = new Dictionary<string, ItemInfo>(StringComparer.OrdinalIgnoreCase);
        string? Str(object? v)
        {
            if (v is not string s || s.Length == 0) return null;
            if (s.StartsWith('$')) return strings.TryGetValue(s[1..], out var t) ? t : null;
            return s;
        }
        foreach (var sec in Sections)
        {
            var s = root.Sub(sec);
            if (s == null) continue;
            var kind = sec switch { "CfgWeapons" => "weapons", "CfgMagazines" => "magazines", _ => "vehicles" };
            foreach (var (name, c) in s.Classes)
            {
                ct.ThrowIfCancellationRequested();
                if (!c.Full) continue;
                if (Num(Get(c, "scope")) is int scope && scope < 1) continue;
                var info = new ItemInfo
                {
                    Class = name, Kind = kind,
                    Name = Clean(Str(Get(c, "displayName"))),
                    Desc = Clean(Str(Get(c, "descriptionShort"))),
                    Weight = Num(Get(c, "weight")),
                    Source = owner.TryGetValue(sec + "/" + name, out var o) ? o : "DayZ",
                };
                if (Get(c, "itemSize") is List<object> sz && sz.Count >= 2) { info.W = Num(sz[0]); info.H = Num(sz[1]); }
                if (kind == "magazines") info.Capacity = Num(Get(c, "count"));
                if (kind == "weapons")
                {
                    info.Ammo = Names(Get(c, "chamberableFrom"), root, Str);
                    info.Mags = Names(Get(c, "magazines"), root, Str);
                }
                if (info.Name == null && info.Desc == null && info.Weight == null) continue;
                // a later section does not replace a richer earlier entry with the same class name
                if (!items.ContainsKey(name)) items[name] = info;
            }
        }
        return items;
    }

    private static string? Clean(string? s)
    {
        if (s == null) return null;
        s = s.Replace("<br/>", " ").Replace("<br />", " ").Replace("\\n", " ").Trim();
        return s.Length == 0 ? null : s;
    }

    private static List<string>? Names(object? arr, CfgClass root, Func<object?, string?> str)
    {
        if (arr is not List<object> list || list.Count == 0) return null;
        var outp = new List<string>();
        foreach (var x in list)
        {
            if (x is not string cls) continue;
            string? n = null;
            foreach (var sec in Sections) { var c = root.Sub(sec)?.Sub(cls); if (c != null && c.Full) { n = str(Get(c, "displayName")); if (n != null) break; } }
            n ??= cls;
            if (!outp.Contains(n)) outp.Add(n);
            if (outp.Count >= 8) break;
        }
        return outp.Count > 0 ? outp : null;
    }

    private static int? Num(object? v) => v switch
    {
        int i => i, long l => (int)l, float f => (int)Math.Round(f),
        string s when double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) => (int)Math.Round(d),
        _ => null,
    };

    /// <summary>A value with inheritance: the class, then its parent (looked up in the enclosing classes), and so on.</summary>
    public static object? Get(CfgClass c, string key)
    {
        var cur = c;
        for (var depth = 0; cur != null && depth < 64; depth++)
        {
            if (cur.Values.TryGetValue(key, out var v)) return v;
            if (cur.Parent == null) return null;
            CfgClass? next = null;
            for (var scope = cur.Owner; scope != null && next == null; scope = scope.Owner)
            {
                var cand = scope.Sub(cur.Parent);
                if (cand != null && cand != cur) next = cand;
            }
            cur = next;
        }
        return null;
    }

    /// <summary>stringtable.csv: key -> English text (falls back to "original").</summary>
    public static void ReadStrings(byte[] data, Dictionary<string, string> into)
    {
        var text = Encoding.UTF8.GetString(data);
        int en = -1, orig = -1;
        var first = true;
        foreach (var row in Csv(text))
        {
            if (first)
            {
                first = false;
                en = row.FindIndex(x => x.Equals("english", StringComparison.OrdinalIgnoreCase));
                orig = row.FindIndex(x => x.Equals("original", StringComparison.OrdinalIgnoreCase));
                if (en < 0 && orig < 0) { en = 2; orig = 1; }
                continue;
            }
            if (row.Count < 2 || row[0].Length == 0) continue;
            var v = en >= 0 && en < row.Count && row[en].Length > 0 ? row[en] : orig >= 0 && orig < row.Count ? row[orig] : null;
            if (!string.IsNullOrEmpty(v)) into[row[0]] = v;
        }
    }

    private static IEnumerable<List<string>> Csv(string s)
    {
        var row = new List<string>(); var cell = new StringBuilder(); var q = false;
        for (var i = 0; i < s.Length; i++)
        {
            var ch = s[i];
            if (q)
            {
                if (ch == '"') { if (i + 1 < s.Length && s[i + 1] == '"') { cell.Append('"'); i++; } else q = false; }
                else cell.Append(ch);
                continue;
            }
            switch (ch)
            {
                case '"': q = true; break;
                case ',': row.Add(cell.ToString()); cell.Clear(); break;
                case '\r': break;
                case '\n': row.Add(cell.ToString()); cell.Clear(); yield return row; row = new List<string>(); break;
                default: cell.Append(ch); break;
            }
        }
        if (cell.Length > 0 || row.Count > 0) { row.Add(cell.ToString()); yield return row; }
    }

    // ---------------------------------------------------------------- cache

    private sealed record CacheFile(string Sig, Dictionary<string, ItemInfo> Items, List<string> Errors, DateTime Built);

    public static (Dictionary<string, ItemInfo> Items, List<string> Errors)? LoadCache(string path, string sig)
    {
        try
        {
            if (!File.Exists(path)) return null;
            var c = JsonSerializer.Deserialize<CacheFile>(File.ReadAllText(path));
            if (c == null || c.Sig != sig) return null;
            return (new Dictionary<string, ItemInfo>(c.Items, StringComparer.OrdinalIgnoreCase), c.Errors);
        }
        catch { return null; }
    }

    public static void SaveCache(string path, string sig, Dictionary<string, ItemInfo> items, List<string> errors)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(new CacheFile(sig, items, errors, DateTime.Now), new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull }));
        File.Move(tmp, path, true);
    }
}
