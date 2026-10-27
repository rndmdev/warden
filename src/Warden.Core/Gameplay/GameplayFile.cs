using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Warden.Core.Gameplay;

/// <summary>
/// cfggameplay.json edited value by value: every scalar and array has its place in the text, and saving
/// replaces only the changed ones. Comments, indents and key order stay as they are.
/// </summary>
public sealed class GameplayFile
{
    /// <summary>A leaf: a scalar or an array, with its place in the text.</summary>
    public sealed record Leaf(string Path, int Start, int End, string Kind, string Literal);

    public string Path { get; }
    public string Text { get; private set; } = "";
    public string Version { get; private set; } = "";
    public List<string> Errors { get; } = new();
    public List<Leaf> Leaves { get; } = new();
    public JsonNode? Root { get; private set; }
    private Encoding _enc = new UTF8Encoding(false);

    public GameplayFile(string path) { Path = path; Load(); }

    private void Load()
    {
        var bytes = File.ReadAllBytes(Path);
        Version = Convert.ToHexString(SHA1.HashData(bytes))[..16];
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        _enc = new UTF8Encoding(bom);
        Text = Encoding.UTF8.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
        Leaves.Clear(); Errors.Clear(); Root = null;
        try
        {
            Root = JsonNode.Parse(Text, null, Opts);
            _p = 0; Ws(); Value("");
        }
        catch (Exception ex) { Errors.Add(ex.Message); Leaves.Clear(); }
    }

    private static readonly JsonDocumentOptions Opts = new() { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };

    // ---------------------------------------------------------------- scanner (the text is already known to be valid)

    private int _p;

    private void Ws()
    {
        while (_p < Text.Length)
        {
            var c = Text[_p];
            if (char.IsWhiteSpace(c)) { _p++; continue; }
            if (c == '/' && _p + 1 < Text.Length && Text[_p + 1] == '/') { while (_p < Text.Length && Text[_p] != '\n') _p++; continue; }
            if (c == '/' && _p + 1 < Text.Length && Text[_p + 1] == '*') { var e = Text.IndexOf("*/", _p + 2, StringComparison.Ordinal); _p = e < 0 ? Text.Length : e + 2; continue; }
            break;
        }
    }

    private void Value(string path)
    {
        var c = Text[_p];
        if (c == '{')
        {
            _p++; Ws();
            while (Text[_p] != '}')
            {
                var key = Str();
                Ws(); _p++; Ws(); // ':'
                Value(path.Length == 0 ? key : path + "." + key);
                Ws();
                if (Text[_p] == ',') { _p++; Ws(); }
            }
            _p++;
            return;
        }
        var start = _p;
        string kind;
        if (c == '[') { Skip(); kind = "array"; }
        else if (c == '"') { Str(); kind = "string"; }
        else if (Text.AsSpan(_p).StartsWith("true") || Text.AsSpan(_p).StartsWith("false")) { _p += Text[_p] == 't' ? 4 : 5; kind = "bool"; }
        else if (Text.AsSpan(_p).StartsWith("null")) { _p += 4; kind = "null"; }
        else { while (_p < Text.Length && "+-0123456789.eE".Contains(Text[_p])) _p++; kind = "number"; }
        Leaves.Add(new Leaf(path, start, _p, kind, Text[start.._p]));
    }

    private void Skip()
    {
        // an array (any content): to its matching ']'
        var depth = 0;
        for (; _p < Text.Length; _p++)
        {
            var c = Text[_p];
            if (c == '"') { Str(); _p--; continue; }
            if (c == '/' && _p + 1 < Text.Length && (Text[_p + 1] == '/' || Text[_p + 1] == '*')) { Ws(); _p--; continue; }
            if (c is '[' or '{') depth++;
            else if (c is ']' or '}') { depth--; if (depth == 0) { _p++; return; } }
        }
    }

    private string Str()
    {
        var sb = new StringBuilder();
        _p++; // opening quote
        while (Text[_p] != '"')
        {
            if (Text[_p] == '\\') { sb.Append(Text[_p]).Append(Text[_p + 1]); _p += 2; continue; }
            sb.Append(Text[_p++]);
        }
        _p++;
        return JsonSerializer.Deserialize<string>("\"" + sb + "\"") ?? "";
    }

    // ---------------------------------------------------------------- saving

    public Leaf? Find(string path) => Leaves.FirstOrDefault(l => l.Path == path);

    /// <summary>The literal for a new value, in the style of the old one (1.0 stays a float, arrays keep one or many lines).</summary>
    public string Literal(Leaf old, JsonNode? v)
    {
        switch (old.Kind)
        {
            case "bool":
                if (v is JsonValue && v.GetValueKind() is JsonValueKind.True or JsonValueKind.False) return v.GetValueKind() == JsonValueKind.True ? "true" : "false";
                throw new FormatException(old.Path + ": true/false expected");
            case "number":
                if (Dbl(v) is double d) return Num(d, old.Literal.Contains('.') || old.Literal.Contains('e') || old.Literal.Contains('E'));
                throw new FormatException(old.Path + ": number expected");
            case "string":
                if (v is JsonValue && v.GetValueKind() == JsonValueKind.String && v.GetValue<string>() is string s) return JsonSerializer.Serialize(s, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
                throw new FormatException(old.Path + ": text expected");
            case "array":
                if (v is not JsonArray arr) throw new FormatException(old.Path + ": list expected");
                var oldArr = JsonNode.Parse(old.Literal, null, Opts) as JsonArray;
                var floats = old.Literal.Contains('.');
                var items = new List<string>();
                foreach (var x in arr)
                {
                    switch (x)
                    {
                        case JsonValue when Dbl(x) is double xd: items.Add(Num(xd, floats && oldArr?.All(o => o is JsonValue ov && ov.ToJsonString().Contains('.')) == true)); break;
                        case JsonValue when x.GetValueKind() == JsonValueKind.String && x.GetValue<string>() is string xs: items.Add(JsonSerializer.Serialize(xs, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })); break;
                        case JsonValue when x.GetValueKind() is JsonValueKind.True or JsonValueKind.False: items.Add(x.GetValueKind() == JsonValueKind.True ? "true" : "false"); break;
                        default: items.Add(x?.ToJsonString() ?? "null"); break;
                    }
                }
                if (!old.Literal.Contains('\n')) return "[" + string.Join(old.Literal.Contains(", ") || old.Literal.Count(ch => ch == ',') == 0 ? ", " : ",", items) + "]";
                // multi-line array: one item per line with the old indents
                var nl = old.Literal.Contains("\r\n") ? "\r\n" : "\n";
                var lines = old.Literal.Split('\n');
                var itemIndent = lines.Length > 1 ? new string(lines[1].TakeWhile(char.IsWhiteSpace).Where(ch => ch != '\r').ToArray()) : "  ";
                var closeIndent = new string(lines[^1].TakeWhile(char.IsWhiteSpace).ToArray());
                if (items.Count == 0) return "[]";
                return "[" + nl + string.Join("," + nl, items.Select(i => itemIndent + i)) + nl + closeIndent + "]";
            default:
                throw new FormatException(old.Path + ": cannot be changed");
        }
    }

    private static double? Dbl(JsonNode? v)
    {
        if (v is not JsonValue || v.GetValueKind() != JsonValueKind.Number) return null;
        return double.TryParse(v.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && double.IsFinite(d) ? d : null;
    }

    private static string Num(double d, bool asFloat)
    {
        var s = d.ToString("0.######", CultureInfo.InvariantCulture);
        if (asFloat && !s.Contains('.')) s += ".0";
        return s;
    }

    public string Apply(IReadOnlyDictionary<string, JsonNode?> changes)
    {
        var edits = new List<(int Start, int End, string Text)>();
        foreach (var (path, v) in changes)
        {
            var leaf = Find(path) ?? throw new FormatException("No " + path + " in cfggameplay.json");
            if (path == "version") throw new FormatException("version cannot be changed");
            edits.Add((leaf.Start, leaf.End, Literal(leaf, v)));
        }
        var sb = new StringBuilder(Text);
        foreach (var e in edits.OrderByDescending(e => e.Start)) { sb.Remove(e.Start, e.End - e.Start); sb.Insert(e.Start, e.Text); }
        return sb.ToString();
    }

    public void Write(string text)
    {
        JsonNode.Parse(text, null, Opts); // must still be valid JSON
        var tmp = Path + ".warden-tmp";
        File.WriteAllText(tmp, text, _enc);
        File.Move(tmp, Path, true);
        Load();
    }
}
