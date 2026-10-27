using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Warden.Core.Loot;

namespace Warden.Core.Events;

/// <summary>A child of an event: what spawns and how many.</summary>
public sealed class EventChild
{
    public string Type { get; set; } = "";
    public int Min { get; set; }
    public int Max { get; set; }
    public int LootMin { get; set; }
    public int LootMax { get; set; }
    /// <summary>Attribute order as in the file (vanilla: lootmax lootmin max min type) plus unknown attributes.</summary>
    public List<string> Attrs { get; set; } = new();
    public Dictionary<string, string> Other { get; set; } = new();
}

/// <summary>One &lt;event&gt; of an events.xml. Null numbers = the element is absent in the file.</summary>
public sealed class DzEvent
{
    public string Name { get; set; } = "";
    public int? Nominal { get; set; }
    public int? Min { get; set; }
    public int? Max { get; set; }
    public int? Lifetime { get; set; }
    public int? Restock { get; set; }
    public int? SafeRadius { get; set; }
    public int? DistanceRadius { get; set; }
    public int? CleanupRadius { get; set; }
    public string? Secondary { get; set; }
    /// <summary>deletable, init_random, remove_damaged. Null = no &lt;flags&gt;.</summary>
    public Dictionary<string, int>? Flags { get; set; }
    public string? Position { get; set; }
    public string? Limit { get; set; }
    public int? Active { get; set; }
    /// <summary>Null = no &lt;children&gt; element at all.</summary>
    public List<EventChild>? Children { get; set; }
    public List<string> Extra { get; set; } = new();
    public List<string> Layout { get; set; } = new();

    public static readonly string[] Canonical = { "nominal", "min", "max", "lifetime", "restock", "saferadius", "distanceradius", "cleanupradius", "secondary", "flags", "position", "limit", "active", "children", "extra" };
    public static readonly string[] FlagNames = { "deletable", "init_random", "remove_damaged" };
    public static readonly string[] ChildAttrs = { "lootmax", "lootmin", "max", "min", "type" };
}

/// <summary>
/// An events.xml file. Like the types editor, saving rewrites only the changed &lt;event&gt; elements
/// (plus adds/deletes); comments, formatting and order of everything else stay byte for byte.
/// </summary>
public sealed partial class EventsFile
{
    /// <summary>Where an element is, and the indentation its own lines use (files can mix tabs and spaces).</summary>
    private sealed record Span(int Start, int End, string Indent, string? ChildIndent, string? CloseIndent, List<string> LineIndents, List<string> LineKeys);

    public string Path { get; }
    public string Text { get; private set; } = "";
    public string Version { get; private set; } = "";
    public List<DzEvent> Events { get; } = new();
    public List<string> Errors { get; } = new();
    private readonly Dictionary<string, Span> _spans = new(StringComparer.OrdinalIgnoreCase);
    private Encoding _enc = new UTF8Encoding(false);
    private string _nl = "\n";
    private string _unit = "    ";

    [GeneratedRegex(@"<!--.*?-->", RegexOptions.Singleline)] private static partial Regex CommentRx();
    [GeneratedRegex(@"<event\b[^>]*?\bname\s*=\s*""([^""]*)""[^>]*?(?:/>|>.*?</event\s*>)", RegexOptions.Singleline)] private static partial Regex EventRx();

    public EventsFile(string path) { Path = path; Load(); }

    private void Load()
    {
        var bytes = File.ReadAllBytes(Path);
        Version = Convert.ToHexString(SHA1.HashData(bytes))[..16];
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        _enc = new UTF8Encoding(bom);
        Text = Encoding.UTF8.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
        _nl = Text.Contains("\r\n") ? "\r\n" : "\n";
        Events.Clear(); _spans.Clear(); Errors.Clear();
        var masked = CommentRx().Replace(Text, m => Regex.Replace(m.Value, @"[^\r\n]", " "));
        foreach (Match m in EventRx().Matches(masked))
        {
            DzEvent e;
            try { e = Parse(XElement.Parse(Text.Substring(m.Index, m.Length))); }
            catch (Exception ex) { Errors.Add($"{m.Groups[1].Value}: {ex.Message}"); continue; }
            if (_spans.ContainsKey(e.Name)) { Errors.Add($"{e.Name}: duplicate in this file"); continue; }
            var ls = Text.LastIndexOf('\n', Math.Max(0, m.Index - 1)) + 1;
            var indent = Text[ls..m.Index];
            if (indent.Trim().Length > 0) indent = "";
            var srcevent = Text.Substring(m.Index, m.Length);
            var cim = Regex.Match(srcevent, @">\r?\n([ \t]*)<");
            var clm = Regex.Match(srcevent, @"\n([ \t]*)</event\s*>$");
            // indentation of every inner line, so a rewrite keeps even odd spacing
            var lines = Regex.Matches(srcevent, @"\n([ \t]*)<(?!/event\s*>)").Select(x => x.Groups[1].Value).ToList();
            var keys = Regex.Matches(srcevent, @"\n[ \t]*<(?!/event\s*>)(/?[\w!.:-]*)").Select(x => x.Groups[1].Value).ToList();
            _spans[e.Name] = new Span(m.Index, m.Index + m.Length, indent, cim.Success ? cim.Groups[1].Value : null, clm.Success ? clm.Groups[1].Value : null, lines, keys);
            Events.Add(e);
        }
        var cm = Regex.Match(Text, @"<event\b[^>]*>\r?\n([ \t]+)<");
        if (cm.Success && Events.Count > 0)
        {
            var first = _spans.Values.OrderBy(s => s.Start).First();
            var child = cm.Groups[1].Value;
            _unit = child.Length > first.Indent.Length && child.StartsWith(first.Indent) ? child[first.Indent.Length..] : "    ";
        }
    }

    public static DzEvent Parse(XElement x)
    {
        var e = new DzEvent { Name = (string?)x.Attribute("name") ?? "" };
        foreach (var c in x.Elements())
        {
            var n = c.Name.LocalName;
            var key = DzEvent.Canonical.Contains(n) && n != "extra" ? n : "extra";
            e.Layout.Add(key);
            int? Num() => int.TryParse(c.Value.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v
                : double.TryParse(c.Value.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? (int)Math.Round(d) : null;
            switch (n)
            {
                case "nominal": e.Nominal = Num(); break;
                case "min": e.Min = Num(); break;
                case "max": e.Max = Num(); break;
                case "lifetime": e.Lifetime = Num(); break;
                case "restock": e.Restock = Num(); break;
                case "saferadius": e.SafeRadius = Num(); break;
                case "distanceradius": e.DistanceRadius = Num(); break;
                case "cleanupradius": e.CleanupRadius = Num(); break;
                case "secondary": e.Secondary = c.Value.Trim(); break;
                case "flags":
                    e.Flags = new();
                    foreach (var a in c.Attributes()) e.Flags[a.Name.LocalName] = int.TryParse(a.Value, out var fv) ? fv : 0;
                    break;
                case "position": e.Position = c.Value.Trim(); break;
                case "limit": e.Limit = c.Value.Trim(); break;
                case "active": e.Active = Num(); break;
                case "children":
                    e.Children = new();
                    foreach (var ch in c.Elements("child"))
                    {
                        var k = new EventChild();
                        foreach (var a in ch.Attributes())
                        {
                            var an = a.Name.LocalName;
                            k.Attrs.Add(an);
                            int I() => int.TryParse(a.Value, out var iv) ? iv : 0;
                            switch (an)
                            {
                                case "type": k.Type = a.Value; break;
                                case "min": k.Min = I(); break;
                                case "max": k.Max = I(); break;
                                case "lootmin": k.LootMin = I(); break;
                                case "lootmax": k.LootMax = I(); break;
                                default: k.Other[an] = a.Value; break;
                            }
                        }
                        e.Children.Add(k);
                    }
                    break;
                default: e.Extra.Add(c.ToString(SaveOptions.DisableFormatting)); break;
            }
        }
        return e;
    }

    private static List<string> Order(DzEvent e)
    {
        var order = new List<string>();
        foreach (var k in e.Layout) if (k == "extra" || !order.Contains(k)) order.Add(k);
        for (var i = 0; i < DzEvent.Canonical.Length; i++)
        {
            var k = DzEvent.Canonical[i];
            if (k == "extra" || order.Contains(k)) continue;
            var pos = 0;
            for (var j = i - 1; j >= 0; j--) { var at = order.LastIndexOf(DzEvent.Canonical[j]); if (at >= 0) { pos = at + 1; break; } }
            order.Insert(pos, k);
        }
        return order;
    }

    private static string Esc(string s) => s.Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;").Replace(">", "&gt;");

    public string Render(DzEvent e, string indent, string? childIndent = null, string? closeIndent = null, IReadOnlyList<string>? lineIndents = null)
    {
        var ci = childIndent ?? indent + _unit;
        var li = 0;
        string I(string def) => lineIndents != null && li < lineIndents.Count ? lineIndents[li++] : def;
        var unit = childIndent != null && childIndent.StartsWith(indent) && childIndent.Length > indent.Length ? childIndent[indent.Length..] : _unit;
        var sb = new StringBuilder();
        sb.Append("<event name=\"").Append(Esc(e.Name)).Append("\">").Append(_nl);
        void Num(string tag, int? v) { if (v != null) sb.Append(I(ci)).Append('<').Append(tag).Append('>').Append(v.Value.ToString(CultureInfo.InvariantCulture)).Append("</").Append(tag).Append('>').Append(_nl); }
        void Str(string tag, string? v) { if (v != null) sb.Append(I(ci)).Append('<').Append(tag).Append('>').Append(Esc(v)).Append("</").Append(tag).Append('>').Append(_nl); }
        var extra = 0;
        foreach (var k in Order(e))
        {
            switch (k)
            {
                case "nominal": Num(k, e.Nominal); break;
                case "min": Num(k, e.Min); break;
                case "max": Num(k, e.Max); break;
                case "lifetime": Num(k, e.Lifetime); break;
                case "restock": Num(k, e.Restock); break;
                case "saferadius": Num(k, e.SafeRadius); break;
                case "distanceradius": Num(k, e.DistanceRadius); break;
                case "cleanupradius": Num(k, e.CleanupRadius); break;
                case "secondary": if (!string.IsNullOrEmpty(e.Secondary)) Str(k, e.Secondary); break;
                case "flags":
                    if (e.Flags == null) break;
                    sb.Append(I(ci)).Append("<flags");
                    foreach (var f in DzEvent.FlagNames.Where(e.Flags.ContainsKey).Concat(e.Flags.Keys.Where(x => !DzEvent.FlagNames.Contains(x))))
                        sb.Append(' ').Append(f).Append("=\"").Append(e.Flags[f]).Append('"');
                    sb.Append("/>").Append(_nl);
                    break;
                case "position": Str(k, e.Position); break;
                case "limit": Str(k, e.Limit); break;
                case "active": Num(k, e.Active); break;
                case "children":
                    if (e.Children == null) break;
                    if (e.Children.Count == 0) { sb.Append(I(ci)).Append("<children/>").Append(_nl); break; }
                    sb.Append(I(ci)).Append("<children>").Append(_nl);
                    foreach (var c in e.Children)
                    {
                        sb.Append(I(ci + unit)).Append("<child");
                        var attrs = c.Attrs.Count > 0 ? c.Attrs.ToList() : DzEvent.ChildAttrs.ToList();
                        foreach (var a in DzEvent.ChildAttrs) if (!attrs.Contains(a)) attrs.Add(a);
                        foreach (var a in c.Other.Keys) if (!attrs.Contains(a)) attrs.Add(a);
                        foreach (var a in attrs)
                        {
                            var v = a switch
                            {
                                "type" => c.Type, "min" => c.Min.ToString(CultureInfo.InvariantCulture), "max" => c.Max.ToString(CultureInfo.InvariantCulture),
                                "lootmin" => c.LootMin.ToString(CultureInfo.InvariantCulture), "lootmax" => c.LootMax.ToString(CultureInfo.InvariantCulture),
                                _ => c.Other.GetValueOrDefault(a),
                            };
                            if (v != null) sb.Append(' ').Append(a).Append("=\"").Append(Esc(v)).Append('"');
                        }
                        sb.Append("/>").Append(_nl);
                    }
                    sb.Append(I(ci)).Append("</children>").Append(_nl);
                    break;
                case "extra": if (extra < e.Extra.Count) sb.Append(I(ci)).Append(e.Extra[extra++]).Append(_nl); break;
            }
        }
        while (extra < e.Extra.Count) sb.Append(I(ci)).Append(e.Extra[extra++]).Append(_nl);
        sb.Append(closeIndent ?? indent).Append("</event>");
        return sb.ToString();
    }

    public bool Contains(string name) => _spans.ContainsKey(name);

    public string Apply(IReadOnlyDictionary<string, DzEvent> changed, ICollection<string> deleted, IReadOnlyList<DzEvent> added)
    {
        var edits = new List<(int Start, int End, string Text)>();
        foreach (var (name, e) in changed)
        {
            if (!_spans.TryGetValue(name, out var sp)) throw new InvalidOperationException($"{name} is not in {System.IO.Path.GetFileName(Path)}");
            edits.Add((sp.Start, sp.End, Indents.Keep(Render(e, sp.Indent, sp.ChildIndent, sp.CloseIndent), _nl, sp.LineIndents, sp.LineKeys)));
        }
        foreach (var name in deleted)
        {
            if (!_spans.TryGetValue(name, out var sp)) continue;
            var end = sp.End;
            if (end < Text.Length && Text[end] == '\r') end++;
            if (end < Text.Length && Text[end] == '\n') end++;
            edits.Add((sp.Start - sp.Indent.Length, end, ""));
        }
        if (added.Count > 0)
        {
            var close = Regex.Matches(Text, @"</events\s*>").LastOrDefault() ?? throw new InvalidOperationException("No </events> in " + Path);
            var indent = _spans.Values.FirstOrDefault()?.Indent ?? _unit;
            var ls = Text.LastIndexOf('\n', Math.Max(0, close.Index - 1)) + 1;
            var block = string.Concat(added.Select(e => indent + Render(e, indent) + _nl));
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
        XDocument.Parse(File.ReadAllText(tmp));
        File.Move(tmp, Path, true);
        Load();
    }
}
