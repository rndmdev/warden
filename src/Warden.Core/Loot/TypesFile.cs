using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace Warden.Core.Loot;

/// <summary>One &lt;type&gt; of a types.xml. Null numbers = the element is absent in the file.</summary>
public sealed class LootType
{
    public string Name { get; set; } = "";
    public int? Nominal { get; set; }
    public int? Lifetime { get; set; }
    public int? Restock { get; set; }
    public int? Min { get; set; }
    public int? QuantMin { get; set; }
    public int? QuantMax { get; set; }
    public int? Cost { get; set; }
    /// <summary>count_in_cargo, count_in_hoarder, count_in_map, count_in_player, crafted, deloot. Null = no &lt;flags&gt;.</summary>
    public Dictionary<string, int>? Flags { get; set; }
    public string? Category { get; set; }
    /// <summary>Usage names; a "user:" prefix means &lt;usage user="..."/&gt; (cfglimitsdefinitionuser.xml).</summary>
    public List<string> Usage { get; set; } = new();
    public List<string> Value { get; set; } = new();
    public List<string> Tag { get; set; } = new();
    /// <summary>Unknown child elements, kept verbatim.</summary>
    public List<string> Extra { get; set; } = new();
    /// <summary>Order of the children in the file (nominal, flags, usage, extra...), so a rewrite keeps the original layout.</summary>
    public List<string> Layout { get; set; } = new();

    public static readonly string[] Canonical = { "nominal", "lifetime", "restock", "min", "quantmin", "quantmax", "cost", "flags", "category", "usage", "value", "tag", "extra" };

    public static readonly string[] FlagNames = { "count_in_cargo", "count_in_hoarder", "count_in_map", "count_in_player", "crafted", "deloot" };

    public LootType Clone() => new()
    {
        Name = Name, Nominal = Nominal, Lifetime = Lifetime, Restock = Restock, Min = Min, QuantMin = QuantMin, QuantMax = QuantMax, Cost = Cost,
        Flags = Flags == null ? null : new Dictionary<string, int>(Flags), Category = Category,
        Usage = new(Usage), Value = new(Value), Tag = new(Tag), Extra = new(Extra), Layout = new(Layout),
    };
}

/// <summary>
/// A types.xml file. Saving rewrites only the &lt;type&gt; elements that changed (plus adds/deletes);
/// everything else - comments, formatting, order - stays byte for byte.
/// </summary>
public sealed partial class TypesFile
{
    /// <summary>Where an element is, and the indentation its own lines use (files can mix tabs and spaces).</summary>
    private sealed record Span(int Start, int End, string Indent, string? ChildIndent, string? CloseIndent, List<string> LineIndents, List<string> LineKeys);

    public string Path { get; }
    public string Text { get; private set; } = "";
    public string Version { get; private set; } = "";
    public List<LootType> Types { get; } = new();
    public List<string> Errors { get; } = new();
    private readonly Dictionary<string, Span> _spans = new(StringComparer.OrdinalIgnoreCase);
    private Encoding _enc = new UTF8Encoding(false);
    private string _nl = "\n";
    private string _unit = "    ";

    [GeneratedRegex(@"<!--.*?-->", RegexOptions.Singleline)] private static partial Regex CommentRx();
    [GeneratedRegex(@"<type\b[^>]*?\bname\s*=\s*""([^""]*)""[^>]*?(?:/>|>.*?</type\s*>)", RegexOptions.Singleline)] private static partial Regex TypeRx();

    public TypesFile(string path) { Path = path; Load(); }

    public static string Hash(byte[] b) => Convert.ToHexString(SHA1.HashData(b))[..16];

    private void Load()
    {
        var bytes = File.ReadAllBytes(Path);
        Version = Hash(bytes);
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        _enc = new UTF8Encoding(bom);
        Text = Encoding.UTF8.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
        _nl = Text.Contains("\r\n") ? "\r\n" : "\n";
        Types.Clear(); _spans.Clear(); Errors.Clear();

        // comments are blanked out (same length) so commented-out types are not picked up
        var masked = CommentRx().Replace(Text, m => Regex.Replace(m.Value, @"[^\r\n]", " "));
        foreach (Match m in TypeRx().Matches(masked))
        {
            var src = Text.Substring(m.Index, m.Length);
            LootType t;
            try { t = Parse(XElement.Parse(src)); }
            catch (Exception ex) { Errors.Add($"{m.Groups[1].Value}: {ex.Message}"); continue; }
            if (_spans.ContainsKey(t.Name)) { Errors.Add($"{t.Name}: duplicate in this file (the later one is ignored by the game)"); continue; }
            var ls = Text.LastIndexOf('\n', Math.Max(0, m.Index - 1)) + 1;
            var indent = Text[ls..m.Index];
            if (indent.Trim().Length > 0) indent = "";
            var srctype = Text.Substring(m.Index, m.Length);
            var cim = Regex.Match(srctype, @">\r?\n([ \t]*)<");
            var clm = Regex.Match(srctype, @"\n([ \t]*)</type\s*>$");
            // indentation of every inner line, so a rewrite keeps even odd spacing
            var lines = Regex.Matches(srctype, @"\n([ \t]*)<(?!/type\s*>)").Select(x => x.Groups[1].Value).ToList();
            var keys = Regex.Matches(srctype, @"\n[ \t]*<(?!/type\s*>)(/?[\w!.:-]*)").Select(x => x.Groups[1].Value).ToList();
            _spans[t.Name] = new Span(m.Index, m.Index + m.Length, indent, cim.Success ? cim.Groups[1].Value : null, clm.Success ? clm.Groups[1].Value : null, lines, keys);
            Types.Add(t);
        }
        // indentation unit from the first child line of the first type
        var cm = Regex.Match(Text, @"<type\b[^>]*>\r?\n([ \t]+)<");
        if (cm.Success && Types.Count > 0)
        {
            var first = _spans.Values.OrderBy(s => s.Start).First();
            var child = cm.Groups[1].Value;
            _unit = child.Length > first.Indent.Length && child.StartsWith(first.Indent) ? child[first.Indent.Length..] : "    ";
        }
    }

    public static LootType Parse(XElement e)
    {
        var t = new LootType { Name = (string?)e.Attribute("name") ?? "" };
        foreach (var c in e.Elements())
        {
            var key = LootType.Canonical.Contains(c.Name.LocalName) && c.Name.LocalName != "extra" ? c.Name.LocalName : "extra";
            if (t.Layout.Count == 0 || t.Layout[^1] != key || key is not ("usage" or "value" or "tag")) t.Layout.Add(key);
            int? Num() => int.TryParse(c.Value.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v
                : double.TryParse(c.Value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? (int)Math.Round(d) : null;
            string Ref() => c.Attribute("user") is { } u ? "user:" + u.Value : (string?)c.Attribute("name") ?? "";
            switch (c.Name.LocalName)
            {
                case "nominal": t.Nominal = Num(); break;
                case "lifetime": t.Lifetime = Num(); break;
                case "restock": t.Restock = Num(); break;
                case "min": t.Min = Num(); break;
                case "quantmin": t.QuantMin = Num(); break;
                case "quantmax": t.QuantMax = Num(); break;
                case "cost": t.Cost = Num(); break;
                case "flags":
                    t.Flags = new();
                    foreach (var a in c.Attributes()) t.Flags[a.Name.LocalName] = int.TryParse(a.Value, out var fv) ? fv : 0;
                    break;
                case "category": t.Category = (string?)c.Attribute("name"); break;
                case "usage": t.Usage.Add(Ref()); break;
                case "value": t.Value.Add(Ref()); break;
                case "tag": t.Tag.Add((string?)c.Attribute("name") ?? ""); break;
                default: t.Extra.Add(c.ToString(SaveOptions.DisableFormatting)); break;
            }
        }
        return t;
    }

    /// <summary>Vanilla layout: one child per line, attributes without a space before "/&gt;".</summary>
    public string Render(LootType t, string indent, string? childIndent = null, string? closeIndent = null, IReadOnlyList<string>? lineIndents = null)
    {
        var ci = childIndent ?? indent + _unit;
        var li = 0;
        string I(string def) => lineIndents != null && li < lineIndents.Count ? lineIndents[li++] : def;
        var unit = childIndent != null && childIndent.StartsWith(indent) && childIndent.Length > indent.Length ? childIndent[indent.Length..] : _unit;
        var sb = new StringBuilder();
        sb.Append("<type name=\"").Append(Esc(t.Name)).Append("\">").Append(_nl);
        void Num(string tag, int? v) { if (v != null) sb.Append(I(ci)).Append('<').Append(tag).Append('>').Append(v.Value.ToString(CultureInfo.InvariantCulture)).Append("</").Append(tag).Append('>').Append(_nl); }
        void Ref(string tag, string v)
        {
            sb.Append(I(ci)).Append('<').Append(tag);
            if (v.StartsWith("user:")) sb.Append(" user=\"").Append(Esc(v[5..])).Append('"'); else sb.Append(" name=\"").Append(Esc(v)).Append('"');
            sb.Append("/>").Append(_nl);
        }
        var extra = 0;
        foreach (var k in Order(t))
        {
            switch (k)
            {
                case "nominal": Num(k, t.Nominal); break;
                case "lifetime": Num(k, t.Lifetime); break;
                case "restock": Num(k, t.Restock); break;
                case "min": Num(k, t.Min); break;
                case "quantmin": Num(k, t.QuantMin); break;
                case "quantmax": Num(k, t.QuantMax); break;
                case "cost": Num(k, t.Cost); break;
                case "flags":
                    if (t.Flags == null) break;
                    sb.Append(I(ci)).Append("<flags");
                    foreach (var f in LootType.FlagNames.Where(t.Flags.ContainsKey).Concat(t.Flags.Keys.Where(x => !LootType.FlagNames.Contains(x))))
                        sb.Append(' ').Append(f).Append("=\"").Append(t.Flags[f]).Append('"');
                    sb.Append("/>").Append(_nl);
                    break;
                case "category": if (!string.IsNullOrEmpty(t.Category)) Ref("category", t.Category); break;
                case "usage": foreach (var u in t.Usage) Ref("usage", u); break;
                case "value": foreach (var v in t.Value) Ref("value", v); break;
                case "tag": foreach (var g in t.Tag) Ref("tag", g); break;
                case "extra": if (extra < t.Extra.Count) sb.Append(I(ci)).Append(t.Extra[extra++]).Append(_nl); break;
            }
        }
        while (extra < t.Extra.Count) sb.Append(I(ci)).Append(t.Extra[extra++]).Append(_nl);
        sb.Append(closeIndent ?? indent).Append("</type>");
        return sb.ToString();
    }

    /// <summary>The file's own child order; anything new goes to its usual (vanilla) place.</summary>
    private static List<string> Order(LootType t)
    {
        var order = new List<string>();
        foreach (var k in t.Layout) if (k == "extra" || !order.Contains(k)) order.Add(k);
        for (var i = 0; i < LootType.Canonical.Length; i++)
        {
            var k = LootType.Canonical[i];
            if (k == "extra" || order.Contains(k)) continue;
            // after the nearest earlier canonical element that is present
            var pos = 0;
            for (var j = i - 1; j >= 0; j--) { var at = order.LastIndexOf(LootType.Canonical[j]); if (at >= 0) { pos = at + 1; break; } }
            order.Insert(pos, k);
        }
        return order;
    }

    private static string Esc(string s) => s.Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;");

    public bool Contains(string name) => _spans.ContainsKey(name);

    /// <summary>Builds the new file text: changed types replaced in place, deleted removed (with their line), added before &lt;/types&gt;.</summary>
    public string Apply(IReadOnlyDictionary<string, LootType> changed, ICollection<string> deleted, IReadOnlyList<LootType> added)
    {
        var edits = new List<(int Start, int End, string Text)>();
        foreach (var (name, t) in changed)
        {
            if (!_spans.TryGetValue(name, out var sp)) throw new InvalidOperationException($"{name} is not in {System.IO.Path.GetFileName(Path)}");
            edits.Add((sp.Start, sp.End, Indents.Keep(Render(t, sp.Indent, sp.ChildIndent, sp.CloseIndent), _nl, sp.LineIndents, sp.LineKeys)));
        }
        foreach (var name in deleted)
        {
            if (!_spans.TryGetValue(name, out var sp)) continue;
            var ls = sp.Start - sp.Indent.Length;
            var end = sp.End;
            if (end < Text.Length && Text[end] == '\r') end++;
            if (end < Text.Length && Text[end] == '\n') end++;
            edits.Add((ls, end, ""));
        }
        if (added.Count > 0)
        {
            var close = Regex.Matches(Text, @"</types\s*>").LastOrDefault() ?? throw new InvalidOperationException("No </types> in " + Path);
            var indent = _spans.Values.FirstOrDefault()?.Indent ?? _unit;
            var ls = Text.LastIndexOf('\n', Math.Max(0, close.Index - 1)) + 1;
            var block = string.Concat(added.Select(t => indent + Render(t, indent) + _nl));
            // normally </types> starts its own line: new types go right before that line
            if (Text[ls..close.Index].Trim().Length == 0) edits.Add((ls, ls, block));
            else edits.Add((close.Index, close.Index, _nl + block));
        }
        var outp = new StringBuilder(Text);
        foreach (var e in edits.OrderByDescending(e => e.Start))
        {
            outp.Remove(e.Start, e.End - e.Start);
            outp.Insert(e.Start, e.Text);
        }
        return outp.ToString();
    }

    public void Write(string text)
    {
        var tmp = Path + ".warden-tmp";
        File.WriteAllText(tmp, text, _enc);
        // must still be valid XML before it replaces the original
        XDocument.Parse(File.ReadAllText(tmp));
        File.Move(tmp, Path, true);
        Load();
    }
}
