using System.Text;

namespace Warden.Core.GameData;

/// <summary>Read-only access to a PBO archive: the entry list and single entries, read on demand.</summary>
public sealed class Pbo
{
    public sealed record Entry(string Name, uint Method, uint OriginalSize, uint DataSize, long Offset);

    public string Path { get; }
    public Dictionary<string, string> Props { get; } = new(StringComparer.OrdinalIgnoreCase);
    public List<Entry> Entries { get; } = new();
    public string Prefix => Props.TryGetValue("prefix", out var p) ? p : System.IO.Path.GetFileNameWithoutExtension(Path);

    private const uint Vers = 0x56657273, Cprs = 0x43707273;

    public Pbo(string path)
    {
        Path = path;
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 16);
        using var br = new BinaryReader(fs, Encoding.Latin1);
        var first = true;
        var list = new List<(string Name, uint Method, uint Orig, uint Size)>();
        while (true)
        {
            var name = Asciiz(br);
            var method = br.ReadUInt32(); var orig = br.ReadUInt32(); br.ReadUInt32(); br.ReadUInt32(); var size = br.ReadUInt32();
            if (first && name.Length == 0 && method == Vers)
            {
                while (true) { var k = Asciiz(br); if (k.Length == 0) break; Props[k] = Asciiz(br); }
                first = false; continue;
            }
            first = false;
            if (name.Length == 0) break;
            list.Add((name, method, orig, size));
            if (list.Count > 200_000) throw new InvalidDataException("Too many entries in " + path);
        }
        var off = fs.Position;
        foreach (var (n, m, o, s) in list) { Entries.Add(new Entry(n.Replace('/', '\\'), m, o, s, off)); off += s; }
        if (off > fs.Length) throw new InvalidDataException("Truncated PBO " + path);
    }

    private static string Asciiz(BinaryReader br)
    {
        var sb = new StringBuilder();
        for (var i = 0; i < 4096; i++) { var b = br.ReadByte(); if (b == 0) return sb.ToString(); sb.Append((char)b); }
        throw new InvalidDataException("Bad PBO header");
    }

    public byte[] Read(Entry e)
    {
        using var fs = new FileStream(Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        fs.Position = e.Offset;
        var data = new byte[e.DataSize];
        fs.ReadExactly(data);
        if (e.Method == Cprs || (e.OriginalSize != 0 && e.OriginalSize != e.DataSize)) return Lzss(data, (int)e.OriginalSize);
        return data;
    }

    /// <summary>Bohemia's LZSS (4 KB window), used by compressed PBO entries.</summary>
    public static byte[] Lzss(byte[] src, int outLen)
    {
        var dst = new byte[outLen];
        int s = 0, d = 0;
        while (d < outLen && s < src.Length)
        {
            var flags = src[s++];
            for (var bit = 0; bit < 8 && d < outLen && s < src.Length; bit++)
            {
                if ((flags & (1 << bit)) != 0) { dst[d++] = src[s++]; continue; }
                if (s + 1 >= src.Length) break;
                int rpos = src[s] | ((src[s + 1] & 0xF0) << 4), rlen = (src[s + 1] & 0x0F) + 3;
                s += 2;
                var from = d - rpos;
                for (var i = 0; i < rlen && d < outLen; i++) { var p = from + i; dst[d++] = p >= 0 ? dst[p] : (byte)0x20; }
            }
        }
        return dst;
    }
}
