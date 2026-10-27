using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Xml.Linq;

namespace Warden.Core.Spawnable;

/// <summary>
/// An element (or a comment, when <see cref="Tag"/> is null) of a CE XML file such as cfgspawnabletypes.xml.
/// <see cref="Id"/> says where it came from in the file ("12", "12.3"); null for new nodes.
/// </summary>
public sealed class CeNode
{
    public string? Tag { get; set; }
    /// <summary>[name, value] pairs in file order.</summary>
    public List<string[]> Attrs { get; set; } = new();
    public List<CeNode> Kids { get; set; } = new();
    /// <summary>Text content of a text-only element, or the body of a comment.</summary>
    public string? Text { get; set; }
    public string? Id { get; set; }

    public string? Attr(string name) => Attrs.FirstOrDefault(a => a.Length == 2 && a[0] == name)?[1];
}

/// <summary>
/// A CE XML file edited node by node. Saving rewrites only the top-level elements that changed, and inside them
/// only the nodes that changed: untouched nodes, comments, indents and attribute spacing stay byte for byte.
/// </summary>
public sealed class CeXmlFile
{
    /// <summary>What the original file had for a node, so an unchanged node is written back exactly.</summary>
    private sealed class Src
    {
        public string Lead = "";       // text between the previous sibling (or the parent's open tag) and this node
        public string Text = "";       // the node itself, from '<' to the final '>'
        public string Core = "";       // open tag without its closing '>' or '/>'
        public string CoreSig = "";
        public string End = ">";       // how the open tag ended: ">", "/>" or " />"
        public string? Tail;           // text between the last child and the close tag
        public string Sig = "";
        public string? Parent;
        public string? ChildIndent;    // indent of the first child that starts its own line
    }

    private sealed record Top(int Start, int End, string Indent, CeNode Node);

    public string Path { get; }
    public string Text { get; private set; } = "";
    public string Version { get; private set; } = "";
    public string Root { get; private set; } = "";
    public List<CeNode> Nodes { get; } = new();
    public List<string> Errors { get; } = new();
    /// <summary>The file parses as strict XML.</summary>
    public bool Strict { get; private set; }

    private readonly List<Top> _tops = new();
    private readonly Dictionary<string, Src> _src = new();
    private Encoding _enc = new UTF8Encoding(false);
    private string _nl = "\n";
    private string _unit = "\t";
    private string _selfClose = " />";
    private int _rootClose = -1;

    public CeXmlFile(string path) { Path = path; Load(); }

    public static string Hash(byte[] b) => Convert.ToHexString(SHA1.HashData(b))[..16];

    private void Load()
    {
        var bytes = File.ReadAllBytes(Path);
        Version = Hash(bytes);
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        _enc = new UTF8Encoding(bom);
        Text = Encoding.UTF8.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
        _nl = Text.Contains("\r\n") ? "\r\n" : "\n";
        Nodes.Clear(); _tops.Clear(); _src.Clear(); Errors.Clear(); Root = ""; _rootClose = -1;
        // some vanilla files are not strict XML (e.g. "--" inside a comment) but the game reads them fine,
        // so the own tolerant parser decides; strict files must stay strict after a save
        try { XDocument.Parse(Text); Strict = true; } catch { Strict = false; }
        var spaced = CountOf(Text, " />"); var tight = CountOf(Text, "/>") - spaced;
        _selfClose = spaced >= tight ? " />" : "/>";
        try { ParseDoc(); }
        catch (Exception ex) { Errors.Add(ex.Message); Nodes.Clear(); _tops.Clear(); }
    }

    private static int CountOf(string s, string what) { var n = 0; for (var i = s.IndexOf(what, StringComparison.Ordinal); i >= 0; i = s.IndexOf(what, i + what.Length, StringComparison.Ordinal)) n++; return n; }

    // ------------------------------------------------------------------ parsing (the file is already known to be well-formed)

    private int _p;

    private void ParseDoc()
    {
        _p = 0;
        // prolog: declaration, comments, doctype, whitespace
        while (true)
        {
            SkipWs();
            if (At("<?")) { _p = Text.IndexOf("?>", _p, StringComparison.Ordinal) + 2; continue; }
            if (At("<!--")) { _p = Text.IndexOf("-->", _p, StringComparison.Ordinal) + 3; continue; }
            if (At("<!")) { _p = Text.IndexOf('>', _p) + 1; continue; }
            break;
        }
        var (rootTag, _, _, rootSelf) = ReadOpen();
        Root = rootTag;
        if (rootSelf) { _rootClose = -1; return; }
        var idx = 0;
        string? firstChildIndent = null, firstIndent = null;
        while (true)
        {
            var leadStart = _p; SkipWs();
            if (At("</")) { _rootClose = _p; break; }
            if (At("<!--")) { _p = Text.IndexOf("-->", _p, StringComparison.Ordinal) + 3; continue; }
            if (At("<?")) { _p = Text.IndexOf("?>", _p, StringComparison.Ordinal) + 2; continue; }
            if (!At("<")) { _p = Text.IndexOf('<', _p); continue; } // stray text
            var start = _p;
            var node = ParseNode(idx.ToString(), null, Text[leadStart.._p]);
            var ls = Text.LastIndexOf('\n', Math.Max(0, start - 1)) + 1;
            var indent = Text[ls..start];
            if (indent.Trim().Length > 0) indent = "";
            _tops.Add(new Top(start, _p, indent, node));
            Nodes.Add(node);
            if (firstIndent == null && node.Kids.Count > 0)
            {
                firstIndent = indent;
                firstChildIndent = IndentOf(_src[node.Kids[0].Id!].Lead);
            }
            idx++;
        }
        if (firstChildIndent != null && firstIndent != null && firstChildIndent.Length > firstIndent.Length && firstChildIndent.StartsWith(firstIndent))
            _unit = firstChildIndent[firstIndent.Length..];
        else if (!Text.Contains('\t')) _unit = "    ";
    }

    private bool At(string s) => string.CompareOrdinal(Text, _p, s, 0, s.Length) == 0;
    private void SkipWs() { while (_p < Text.Length && char.IsWhiteSpace(Text[_p])) _p++; }

    /// <summary>Reads an open tag at _p. Returns the tag, its attributes, the core text (without the closing '>' / '/>') and whether it is self-closing.</summary>
    private (string Tag, List<string[]> Attrs, string End, bool Self) ReadOpen()
    {
        var start = _p;
        _p++; // '<'
        var ns = _p; while (_p < Text.Length && !char.IsWhiteSpace(Text[_p]) && Text[_p] != '>' && Text[_p] != '/') _p++;
        var tag = Text[ns.._p];
        var attrs = new List<string[]>();
        while (true)
        {
            var before = _p; SkipWs();
            if (At("/>")) { var end = Text[before.._p] + "/>"; _p += 2; return (tag, attrs, end, true); }
            if (At(">")) { var end = Text[before.._p] + ">"; _p++; return (tag, attrs, end, false); }
            var an = _p; while (Text[_p] != '=' && !char.IsWhiteSpace(Text[_p])) _p++;
            var name = Text[an.._p]; SkipWs(); _p++; SkipWs(); // '='
            var q = Text[_p]; _p++;
            var vs = _p; _p = Text.IndexOf(q, _p);
            attrs.Add(new[] { name, WebUtility.HtmlDecode(Text[vs.._p]) });
            _p++;
        }
    }

    private CeNode ParseNode(string id, string? parent, string lead)
    {
        var start = _p;
        var s = new Src { Lead = lead, Parent = parent };
        CeNode node;
        if (At("<!--"))
        {
            var e = Text.IndexOf("-->", _p, StringComparison.Ordinal);
            node = new CeNode { Text = Text[(_p + 4)..e], Id = id };
            _p = e + 3;
            s.Text = Text[start.._p];
            s.Sig = Sig(node);
            _src[id] = s;
            return node;
        }
        var (tag, attrs, end, self) = ReadOpen();
        node = new CeNode { Tag = tag, Attrs = attrs, Id = id };
        s.Core = Text[start..(_p - end.Length)];
        s.End = end;
        if (!self)
        {
            var k = 0;
            while (true)
            {
                var leadStart = _p;
                while (_p < Text.Length && Text[_p] != '<') _p++;
                var between = Text[leadStart.._p];
                if (At("</"))
                {
                    if (node.Kids.Count == 0)
                    {
                        if (between.Trim().Length > 0) node.Text = WebUtility.HtmlDecode(between);
                        else if (between.Length > 0) s.Tail = between;
                    }
                    else s.Tail = between;
                    _p = Text.IndexOf('>', _p) + 1;
                    break;
                }
                if (between.Trim().Length > 0) throw new FormatException($"Mixed text in <{tag}> is not supported");
                if (At("<?")) { _p = Text.IndexOf("?>", _p, StringComparison.Ordinal) + 2; continue; }
                if (s.ChildIndent == null && between.Contains('\n')) s.ChildIndent = IndentOf(between);
                node.Kids.Add(ParseNode(id + "." + k, id, between));
                k++;
            }
        }
        s.Text = Text[start.._p];
        s.CoreSig = CoreSig(node);
        s.Sig = Sig(node);
        _src[id] = s;
        return node;
    }

    private static string IndentOf(string lead)
    {
        var i = lead.LastIndexOf('\n');
        return i < 0 ? "" : lead[(i + 1)..];
    }

    // ------------------------------------------------------------------ signatures

    private static string CoreSig(CeNode n) => n.Tag + "\u0001" + string.Join("\u0002", n.Attrs.Select(a => a[0] + "=" + a[1]));

    public static string Sig(CeNode n)
    {
        var sb = new StringBuilder();
        void W(CeNode x)
        {
            if (x.Tag == null) { sb.Append("<!").Append(x.Text).Append('>'); return; }
            sb.Append('<').Append(CoreSig(x)).Append('|').Append(x.Text).Append('[');
            foreach (var k in x.Kids) W(k);
            sb.Append("]>");
        }
        W(n);
        return sb.ToString();
    }

    // ------------------------------------------------------------------ rendering

    private static string Esc(string s) => s.Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;").Replace(">", "&gt;");

    /// <summary>The node from '<' to the final '>' with children at <paramref name="indent"/> + one unit.</summary>
    public string Render(CeNode n, string indent)
    {
        _src.TryGetValue(n.Id ?? "", out var o);
        if (o != null && o.Sig == Sig(n)) return o.Text;
        if (n.Tag == null) return "<!--" + (n.Text ?? "").Replace("--", "- -") + "-->";
        var core = o != null && o.CoreSig == CoreSig(n) && o.Core.Length > 0
            ? o.Core
            : "<" + n.Tag + string.Concat(n.Attrs.Select(a => " " + a[0] + "=\"" + Esc(a[1]) + "\""));
        if (n.Text != null && n.Kids.Count == 0) return core + ">" + Esc(n.Text) + "</" + n.Tag + ">";
        if (n.Kids.Count == 0)
        {
            var self = o != null && o.End.EndsWith("/>") ? o.End : _selfClose;
            return core + self;
        }
        var ci = o?.ChildIndent ?? indent + _unit;
        var sb = new StringBuilder(core).Append('>');
        foreach (var k in n.Kids)
        {
            string lead;
            if (k.Id != null && _src.TryGetValue(k.Id, out var ko) && ko.Parent == n.Id && n.Id != null) lead = ko.Lead;
            else lead = _nl + ci;
            var kindent = lead.Contains('\n') ? IndentOf(lead) : ci;
            sb.Append(lead).Append(Render(k, kindent));
        }
        var tail = o?.Tail != null && o.Tail.Contains('\n') ? o.Tail : _nl + indent;
        sb.Append(tail).Append("</").Append(n.Tag).Append('>');
        return sb.ToString();
    }

    public int Count => Nodes.Count;

    /// <summary>
    /// New file text: top-level elements at the given indexes replaced, deleted ones removed with their line,
    /// added ones before the root's close tag.
    /// </summary>
    public string Apply(IReadOnlyDictionary<int, CeNode> changed, ICollection<int> deleted, IReadOnlyList<CeNode> added)
    {
        var edits = new List<(int Start, int End, string Text)>();
        foreach (var (i, n) in changed)
        {
            if (i < 0 || i >= _tops.Count) throw new InvalidOperationException($"No element #{i} in {System.IO.Path.GetFileName(Path)}");
            var t = _tops[i];
            n.Id = i.ToString();
            edits.Add((t.Start, t.End, Render(n, t.Indent)));
        }
        foreach (var i in deleted)
        {
            if (i < 0 || i >= _tops.Count) continue;
            var t = _tops[i];
            var ls = Text.LastIndexOf('\n', Math.Max(0, t.Start - 1)) + 1;
            var start = Text[ls..t.Start].Trim().Length == 0 ? ls : t.Start;
            var end = t.End;
            if (end < Text.Length && Text[end] == '\r') end++;
            if (end < Text.Length && Text[end] == '\n') end++;
            edits.Add((start, end, ""));
        }
        if (added.Count > 0)
        {
            if (_rootClose < 0) throw new InvalidOperationException("No </" + Root + "> in " + Path);
            var indent = _tops.Count > 0 ? _tops[0].Indent : _unit;
            var ls = Text.LastIndexOf('\n', Math.Max(0, _rootClose - 1)) + 1;
            foreach (var n in added) StripIds(n);
            var block = string.Concat(added.Select(n => indent + Render(n, indent) + _nl));
            if (Text[ls.._rootClose].Trim().Length == 0) edits.Add((ls, ls, block));
            else edits.Add((_rootClose, _rootClose, _nl + block));
        }
        var outp = new StringBuilder(Text);
        foreach (var e in edits.OrderByDescending(e => e.Start))
        {
            outp.Remove(e.Start, e.End - e.Start);
            outp.Insert(e.Start, e.Text);
        }
        return outp.ToString();
    }

    private static void StripIds(CeNode n) { n.Id = null; foreach (var k in n.Kids) StripIds(k); }

    public void Write(string text)
    {
        var tmp = Path + ".warden-tmp";
        File.WriteAllText(tmp, text, _enc);
        // must still parse (as strict XML if the original was) before it replaces the original
        try
        {
            if (Strict) XDocument.Parse(File.ReadAllText(tmp));
            var check = new CeXmlFile(tmp);
            if (check.Errors.Count > 0) throw new FormatException(string.Join("; ", check.Errors));
        }
        catch { File.Delete(tmp); throw; }
        File.Move(tmp, Path, true);
        Load();
    }
}
