using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace Warden.Core.Gameplay;

/// <summary>
/// db/globals.xml edited value by value: only the changed value="..." attribute contents are replaced.
/// Comments, indentation, attribute order, quote style and line endings stay byte for byte.
/// </summary>
public sealed partial class GlobalsFile
{
    public sealed record Var(string Name, int Type, string Value, int ValueStart, int ValueEnd);

    public string Path { get; }
    public string Text { get; private set; } = "";
    public string Version { get; private set; } = "";
    public List<string> Errors { get; } = new();
    public List<Var> Vars { get; } = new();
    private Encoding _enc = new UTF8Encoding(false);

    [GeneratedRegex(@"<!--.*?-->", RegexOptions.Singleline)]
    private static partial Regex CommentRx();

    [GeneratedRegex(@"<var\b[^>]*?>", RegexOptions.Singleline | RegexOptions.IgnoreCase)]
    private static partial Regex VarTagRx();

    [GeneratedRegex(@"\b(?<k>[A-Za-z_][\w:.-]*)\s*=\s*(?<q>[""'])(?<v>.*?)\k<q>", RegexOptions.Singleline)]
    private static partial Regex AttrRx();

    public GlobalsFile(string path) { Path = path; Load(); }

    private void Load()
    {
        var bytes = File.ReadAllBytes(Path);
        Version = Convert.ToHexString(SHA1.HashData(bytes))[..16];
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        _enc = new UTF8Encoding(bom);
        Text = Encoding.UTF8.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
        Vars.Clear(); Errors.Clear();

        try { XDocument.Parse(Text); }
        catch (Exception ex) { Errors.Add(ex.Message); return; }

        // blank out comments (same length) so commented-out <var> entries are ignored and kept verbatim
        var clean = CommentRx().Replace(Text, m => new string(' ', m.Length));
        foreach (Match m in VarTagRx().Matches(clean))
        {
            string? name = null;
            int type = 0;
            Group? valGroup = null;
            foreach (Match a in AttrRx().Matches(m.Value))
            {
                var k = a.Groups["k"].Value;
                if (k.Equals("name", StringComparison.OrdinalIgnoreCase))
                    name = WebUtility.HtmlDecode(a.Groups["v"].Value);
                else if (k.Equals("type", StringComparison.OrdinalIgnoreCase))
                    int.TryParse(a.Groups["v"].Value.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out type);
                else if (k.Equals("value", StringComparison.OrdinalIgnoreCase))
                    valGroup = a.Groups["v"];
            }
            if (string.IsNullOrEmpty(name) || valGroup is null) continue;
            var start = m.Index + valGroup.Index;
            var end = start + valGroup.Length;
            Vars.Add(new Var(name, type, WebUtility.HtmlDecode(valGroup.Value), start, end));
        }
    }

    public Var? Find(string name) => Vars.FirstOrDefault(v => v.Name == name);

    private static string EscapeAttr(string s) =>
        s.Replace("&", "&amp;")
         .Replace("\"", "&quot;")
         .Replace("'", "&apos;")
         .Replace("<", "&lt;")
         .Replace(">", "&gt;");

    private string FormatValue(Var v, string raw, string oldRaw)
    {
        raw ??= "";
        switch (v.Type)
        {
            case 0:
                if (int.TryParse(raw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var iv))
                    return iv.ToString(CultureInfo.InvariantCulture);
                throw new FormatException(v.Name + ": integer expected");
            case 1:
                if (double.TryParse(raw.Trim().Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var dv) && double.IsFinite(dv))
                {
                    var s = dv.ToString("0.######", CultureInfo.InvariantCulture);
                    if (oldRaw.Contains('.') && !s.Contains('.')) s += ".0";
                    return s;
                }
                throw new FormatException(v.Name + ": number expected");
            default:
                return EscapeAttr(raw);
        }
    }

    public string Apply(IReadOnlyDictionary<string, string> changes)
    {
        var edits = new List<(int Start, int End, string Text)>();
        foreach (var (name, raw) in changes)
        {
            var v = Find(name) ?? throw new FormatException("No " + name + " in globals.xml");
            var oldRaw = Text[v.ValueStart..v.ValueEnd];
            var next = FormatValue(v, raw, oldRaw);
            if (next != oldRaw)
                edits.Add((v.ValueStart, v.ValueEnd, next));
        }
        if (edits.Count == 0) return Text;
        var sb = new StringBuilder(Text);
        foreach (var e in edits.OrderByDescending(e => e.Start))
        {
            sb.Remove(e.Start, e.End - e.Start);
            sb.Insert(e.Start, e.Text);
        }
        return sb.ToString();
    }

    public void Write(string text)
    {
        XDocument.Parse(text); // must remain valid XML
        var tmp = Path + ".warden-tmp";
        File.WriteAllText(tmp, text, _enc);
        File.Move(tmp, Path, true);
        Load();
    }
}
