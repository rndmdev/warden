using System.Globalization;
using System.Text;

namespace Warden.Core.GameData;

/// <summary>Reader for unbinarized (text) DayZ config.cpp files, producing the same CfgClass tree as RapConfig.</summary>
public static class TextConfig
{
    private const int MaxDepth = 64;

    public static CfgClass Parse(byte[] data) => Parse(Encoding.UTF8.GetString(data));

    public static CfgClass Parse(string text)
    {
        if (text.Length > 0 && text[0] == '\uFEFF') text = text[1..];
        var cleaned = StripCommentsAndPreprocessor(text);
        var p = new Parser(cleaned);
        var root = new CfgClass { Name = "" };
        p.ParseBody(root, false, 0);
        return root;
    }

    private static string StripCommentsAndPreprocessor(string src)
    {
        var sb = new StringBuilder(src.Length);
        var n = src.Length;
        var i = 0;
        var atLineStart = true;

        while (i < n)
        {
            var ch = src[i];

            if (atLineStart)
            {
                var j = i;
                while (j < n && (src[j] == ' ' || src[j] == '\t')) j++;
                if (j < n && src[j] == '#')
                {
                    i = j;
                    while (i < n)
                    {
                        if (src[i] == '\\' && i + 1 < n)
                        {
                            if (src[i + 1] == '\n') { sb.Append('\n'); i += 2; continue; }
                            if (src[i + 1] == '\r' && i + 2 < n && src[i + 2] == '\n') { sb.Append('\n'); i += 3; continue; }
                        }
                        if (src[i] == '\n') { sb.Append('\n'); i++; break; }
                        i++;
                    }
                    atLineStart = true;
                    continue;
                }
            }

            if (ch == '"')
            {
                sb.Append(ch);
                i++;
                while (i < n)
                {
                    var sc = src[i];
                    sb.Append(sc);
                    if (sc == '\\' && i + 1 < n)
                    {
                        sb.Append(src[i + 1]);
                        i += 2;
                        continue;
                    }
                    if (sc == '"')
                    {
                        if (i + 1 < n && src[i + 1] == '"')
                        {
                            sb.Append('"');
                            i += 2;
                            continue;
                        }
                        i++;
                        break;
                    }
                    i++;
                }
                atLineStart = false;
                continue;
            }

            if (ch == '/' && i + 1 < n && src[i + 1] == '/')
            {
                i += 2;
                while (i < n && src[i] != '\n') i++;
                continue;
            }

            if (ch == '/' && i + 1 < n && src[i + 1] == '*')
            {
                i += 2;
                while (i + 1 < n && !(src[i] == '*' && src[i + 1] == '/'))
                {
                    if (src[i] == '\n') sb.Append('\n');
                    i++;
                }
                i = Math.Min(n, i + 2);
                continue;
            }

            sb.Append(ch);
            if (ch == '\n') atLineStart = true;
            else if (ch != ' ' && ch != '\t' && ch != '\r') atLineStart = false;
            i++;
        }

        return sb.ToString();
    }

    private sealed class Parser
    {
        private readonly string _s;
        private readonly int _len;
        private int _i;

        public Parser(string s)
        {
            _s = s;
            _len = s.Length;
        }

        public void ParseBody(CfgClass cls, bool stopAtBrace, int depth)
        {
            if (depth > MaxDepth) return;
            while (true)
            {
                SkipWs();
                if (_i >= _len) break;
                var ch = _s[_i];
                if (ch == '}')
                {
                    if (stopAtBrace) _i++;
                    break;
                }
                if (ch == ';')
                {
                    _i++;
                    continue;
                }

                var ident = ReadIdent();
                if (ident.Length == 0)
                {
                    // Tolerate unexpected characters
                    _i++;
                    continue;
                }

                if (ident.Equals("class", StringComparison.OrdinalIgnoreCase))
                {
                    ParseClass(cls, depth);
                    continue;
                }
                if (ident.Equals("delete", StringComparison.OrdinalIgnoreCase))
                {
                    SkipWs();
                    ReadIdent();
                    SkipToCharOrBrace(';');
                    if (_i < _len && _s[_i] == ';') _i++;
                    continue;
                }

                SkipWs();
                if (_i < _len && _s[_i] == '[')
                {
                    // Array property: key[] = { ... }; or += / -=
                    _i++;
                    SkipWs();
                    if (_i < _len && _s[_i] == ']') _i++;
                    SkipWs();

                    var op = "=";
                    if (_i + 1 < _len && (_s[_i] == '+' || _s[_i] == '-') && _s[_i + 1] == '=')
                    {
                        op = _s.Substring(_i, 2);
                        _i += 2;
                    }
                    else if (_i < _len && _s[_i] == '=')
                    {
                        _i++;
                    }
                    else
                    {
                        SkipToCharOrBrace(';');
                        if (_i < _len && _s[_i] == ';') _i++;
                        continue;
                    }

                    SkipWs();
                    if (_i < _len && _s[_i] == '{')
                    {
                        var arr = ParseArray(depth + 1);
                        if (op == "+=" && cls.Values.TryGetValue(ident, out var old) && old is List<object> ol)
                        {
                            var merged = new List<object>(ol);
                            merged.AddRange(arr);
                            cls.Values[ident] = merged;
                        }
                        else if (op == "=")
                        {
                            cls.Values[ident] = arr;
                        }
                    }
                    SkipWs();
                    if (_i < _len && _s[_i] == ';') _i++;
                    continue;
                }

                if (_i < _len && _s[_i] == '=')
                {
                    _i++;
                    var val = ParseScalar();
                    if (val != null) cls.Values[ident] = val;
                    SkipWs();
                    if (_i < _len && _s[_i] == ';') _i++;
                    continue;
                }

                // Unknown statement; skip until ';' or '}'
                SkipToCharOrBrace(';');
                if (_i < _len && _s[_i] == ';') _i++;
            }
        }

        private void ParseClass(CfgClass owner, int depth)
        {
            SkipWs();
            var name = ReadIdent();
            if (name.Length == 0)
            {
                SkipToCharOrBrace(';');
                if (_i < _len && _s[_i] == ';') _i++;
                return;
            }

            string? parent = null;
            SkipWs();
            if (_i < _len && _s[_i] == ':')
            {
                _i++;
                SkipWs();
                var par = ReadIdent();
                if (par.Length > 0) parent = par;
                SkipWs();
            }

            if (_i < _len && _s[_i] == ';')
            {
                _i++;
                if (!owner.Classes.ContainsKey(name))
                    owner.Classes[name] = new CfgClass { Name = name, Owner = owner, Full = false };
                return;
            }

            if (_i < _len && _s[_i] == '{')
            {
                _i++;
                var c = new CfgClass { Name = name, Parent = parent, Owner = owner, Full = true };
                ParseBody(c, true, depth + 1);
                if (owner.Classes.TryGetValue(name, out var existing)) existing.Merge(c, true);
                else owner.Classes[name] = c;
                SkipWs();
                if (_i < _len && _s[_i] == ';') _i++;
                return;
            }

            SkipToCharOrBrace(';');
            if (_i < _len && _s[_i] == ';') _i++;
        }

        private List<object> ParseArray(int depth)
        {
            var list = new List<object>();
            if (_i >= _len || _s[_i] != '{') return list;
            _i++; // '{'
            if (depth > MaxDepth)
            {
                var lvl = 1;
                while (_i < _len && lvl > 0)
                {
                    if (_s[_i] == '{') lvl++;
                    else if (_s[_i] == '}') lvl--;
                    _i++;
                }
                return list;
            }

            while (true)
            {
                SkipWs();
                if (_i >= _len) break;
                if (_s[_i] == '}') { _i++; break; }
                if (_s[_i] == ',') { _i++; continue; }

                if (_s[_i] == '{')
                {
                    list.Add(ParseArray(depth + 1));
                }
                else if (_s[_i] == '"')
                {
                    list.Add(ReadStringLiterals());
                }
                else
                {
                    var start = _i;
                    while (_i < _len && _s[_i] != ',' && _s[_i] != '}') _i++;
                    var raw = _s.Substring(start, _i - start).Trim();
                    if (raw.Length > 0) list.Add(ParseNumberOrString(raw));
                }
            }
            return list;
        }

        private object? ParseScalar()
        {
            SkipWs();
            if (_i >= _len || _s[_i] == ';') return null;
            if (_s[_i] == '"')
            {
                var s = ReadStringLiterals();
                SkipWs();
                if (_i < _len && _s[_i] != ';')
                {
                    // Rare expression starting with string; preserve trailing text up to ';'
                    var extraStart = _i;
                    SkipToCharOrBrace(';');
                    var extra = _s.Substring(extraStart, _i - extraStart).Trim();
                    if (extra.Length > 0) s += extra;
                }
                return s;
            }

            var start = _i;
            SkipToCharOrBrace(';');
            var raw = _s.Substring(start, _i - start).Trim();
            if (raw.Length == 0) return null;
            return ParseNumberOrString(raw);
        }

        private string ReadStringLiterals()
        {
            var sb = new StringBuilder();
            while (true)
            {
                SkipWs();
                if (_i >= _len || _s[_i] != '"') break;
                _i++; // opening '"'
                while (_i < _len)
                {
                    var ch = _s[_i];
                    if (ch == '\\' && _i + 1 < _len)
                    {
                        var nxt = _s[_i + 1];
                        if (nxt == '"' || nxt == '\\') { sb.Append(nxt); _i += 2; continue; }
                        if (nxt == 'n') { sb.Append("\\n"); _i += 2; continue; }
                        if (nxt == 't') { sb.Append('\t'); _i += 2; continue; }
                        if (nxt == 'r') { _i += 2; continue; }
                    }
                    if (ch == '"')
                    {
                        if (_i + 1 < _len && _s[_i + 1] == '"')
                        {
                            sb.Append('"');
                            _i += 2;
                            continue;
                        }
                        _i++; // closing '"'
                        break;
                    }
                    sb.Append(ch);
                    _i++;
                }
            }
            return sb.ToString();
        }

        private static object ParseNumberOrString(string raw)
        {
            if (int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var iv))
                return iv;
            if (raw.EndsWith('f') || raw.EndsWith('F'))
            {
                var trimmed = raw[..^1];
                if (float.TryParse(trimmed, NumberStyles.Float, CultureInfo.InvariantCulture, out var fv))
                    return fv;
            }
            if (float.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var fv2))
                return fv2;
            return raw;
        }

        private string ReadIdent()
        {
            var start = _i;
            while (_i < _len && IsIdentChar(_s[_i])) _i++;
            return _i > start ? _s.Substring(start, _i - start) : "";
        }

        private static bool IsIdentChar(char c) =>
            (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';

        private void SkipWs()
        {
            while (_i < _len && char.IsWhiteSpace(_s[_i])) _i++;
        }

        private void SkipToCharOrBrace(char stop)
        {
            var inStr = false;
            while (_i < _len)
            {
                var ch = _s[_i];
                if (inStr)
                {
                    if (ch == '\\' && _i + 1 < _len) { _i += 2; continue; }
                    if (ch == '"')
                    {
                        if (_i + 1 < _len && _s[_i + 1] == '"') { _i += 2; continue; }
                        inStr = false;
                    }
                    _i++;
                    continue;
                }
                if (ch == '"') { inStr = true; _i++; continue; }
                if (ch == stop || ch == '}') break;
                _i++;
            }
        }
    }
}
