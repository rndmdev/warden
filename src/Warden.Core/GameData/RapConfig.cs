using System.Text;

namespace Warden.Core.GameData;

/// <summary>A config class: values (string, float, int, or List&lt;object&gt; for arrays), sub-classes and the class it inherits from.</summary>
public sealed class CfgClass
{
    public string Name { get; set; } = "";
    public string? Parent { get; set; }
    public CfgClass? Owner { get; set; }
    public Dictionary<string, object> Values { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, CfgClass> Classes { get; } = new(StringComparer.OrdinalIgnoreCase);

    public CfgClass? Sub(string name) => Classes.TryGetValue(name, out var c) ? c : null;

    /// <summary>Merges another definition of the same class into this one (a later addon wins).</summary>
    public void Merge(CfgClass other, bool full)
    {
        if (full && other.Parent != null) Parent = other.Parent;
        if (other.Full) Full = true;
        foreach (var (k, v) in other.Values) Values[k] = v;
        foreach (var (k, c) in other.Classes)
        {
            if (Classes.TryGetValue(k, out var mine)) mine.Merge(c, c.Full);
            else { c.Owner = this; Classes[k] = c; }
        }
    }

    /// <summary>False for "class X;" declarations.</summary>
    public bool Full { get; set; } = true;
}

/// <summary>Reader for rapified (binarized) config.bin files.</summary>
public static class RapConfig
{
    public static bool IsRap(byte[] b) => b.Length > 16 && b[0] == 0 && b[1] == (byte)'r' && b[2] == (byte)'a' && b[3] == (byte)'P';

    public static CfgClass Parse(byte[] b)
    {
        if (!IsRap(b)) throw new InvalidDataException("Not a rapified config");
        var root = new CfgClass { Name = "" };
        ReadBody(b, 16, root, 0);
        return root;
    }

    private static void ReadBody(byte[] b, int pos, CfgClass cls, int depth)
    {
        if (depth > 64) throw new InvalidDataException("Config too deep");
        var p = pos;
        var parent = Asciiz(b, ref p);
        if (parent.Length > 0) cls.Parent = parent;
        var count = CompressedInt(b, ref p);
        for (var i = 0; i < count; i++)
        {
            var type = b[p++];
            switch (type)
            {
                case 0:
                {
                    var name = Asciiz(b, ref p);
                    var off = BitConverter.ToInt32(b, p); p += 4;
                    var c = new CfgClass { Name = name, Owner = cls };
                    ReadBody(b, off, c, depth + 1);
                    if (cls.Classes.TryGetValue(name, out var existing)) existing.Merge(c, true); else cls.Classes[name] = c;
                    break;
                }
                case 1:
                {
                    var sub = b[p++];
                    var name = Asciiz(b, ref p);
                    cls.Values[name] = Scalar(b, ref p, sub);
                    break;
                }
                case 2:
                {
                    var name = Asciiz(b, ref p);
                    cls.Values[name] = Array(b, ref p, depth);
                    break;
                }
                case 3:
                {
                    var name = Asciiz(b, ref p);
                    if (!cls.Classes.ContainsKey(name)) cls.Classes[name] = new CfgClass { Name = name, Owner = cls, Full = false };
                    break;
                }
                case 4: Asciiz(b, ref p); break; // delete class
                case 5:
                {
                    p += 4; // flags: 1 = append (+=)
                    var name = Asciiz(b, ref p);
                    var arr = Array(b, ref p, depth);
                    if (cls.Values.TryGetValue(name, out var old) && old is List<object> ol) { var n = new List<object>(ol); n.AddRange(arr); cls.Values[name] = n; }
                    else cls.Values[name] = arr;
                    break;
                }
                default: throw new InvalidDataException($"Unknown config entry type {type} at {p - 1}");
            }
        }
    }

    private static object Scalar(byte[] b, ref int p, byte sub)
    {
        switch (sub)
        {
            case 0: case 4: return Asciiz(b, ref p);
            case 1: { var f = BitConverter.ToSingle(b, p); p += 4; return f; }
            case 2: { var v = BitConverter.ToInt32(b, p); p += 4; return v; }
            case 6: { var v = BitConverter.ToInt64(b, p); p += 8; return v; }
            default: throw new InvalidDataException($"Unknown value type {sub} at {p}");
        }
    }

    private static List<object> Array(byte[] b, ref int p, int depth)
    {
        if (depth > 64) throw new InvalidDataException("Array too deep");
        var n = CompressedInt(b, ref p);
        var list = new List<object>(Math.Min(n, 4096));
        for (var i = 0; i < n; i++)
        {
            var t = b[p++];
            list.Add(t == 3 ? Array(b, ref p, depth + 1) : Scalar(b, ref p, t switch { 0 => 0, 1 => 1, 2 => 2, 4 => 4, 6 => 6, _ => throw new InvalidDataException($"Unknown array element {t}") }));
        }
        return list;
    }

    private static int CompressedInt(byte[] b, ref int p)
    {
        int v = 0, shift = 0;
        while (true)
        {
            var x = b[p++];
            v |= (x & 0x7F) << shift;
            if ((x & 0x80) == 0) return v;
            shift += 7;
            if (shift > 28) throw new InvalidDataException("Bad compressed int");
        }
    }

    private static string Asciiz(byte[] b, ref int p)
    {
        var e = System.Array.IndexOf(b, (byte)0, p);
        if (e < 0) throw new InvalidDataException("Unterminated string");
        var s = Encoding.UTF8.GetString(b, p, e - p);
        p = e + 1;
        return s;
    }
}
