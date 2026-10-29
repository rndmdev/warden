using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Warden.Core.Roster;

/// <summary>
/// battleye/bans.txt: "GUID|IP  expiry  reason" per line, expiry -1 = permanent, otherwise a unix time.
/// Used while the server is stopped; while it runs BattlEye owns the file and Warden goes through RCon.
/// Lines Warden does not understand are kept as they are.
/// </summary>
public static partial class BanFile
{
    [GeneratedRegex(@"^\s*([0-9a-fA-F]{32}|\d{1,3}(?:\.\d{1,3}){3})\s+(-?\d+)\s*(.*?)\s*$")]
    private static partial Regex LineRx();

    public static List<BanEntry> Read(string path)
    {
        var list = new List<BanEntry>();
        if (!File.Exists(path)) return list;
        foreach (var raw in File.ReadAllLines(path))
        {
            var m = LineRx().Match(raw);
            if (!m.Success) continue;
            var t = m.Groups[1].Value; var ip = t.Contains('.');
            list.Add(new BanEntry(ip ? t : t.ToLowerInvariant(), Until(m.Groups[2].Value), m.Groups[3].Value, ip));
        }
        return list;
    }

    private static DateTime? Until(string v)
    {
        var n = long.Parse(v, CultureInfo.InvariantCulture);
        if (n <= 0) return null;
        return DateTimeOffset.FromUnixTimeSeconds(n).LocalDateTime;
    }

    public static string Line(string target, DateTime? until, string reason)
    {
        var exp = until == null ? "-1" : new DateTimeOffset(until.Value).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        return (target + " " + exp + " " + BeText.Clean(reason)).TrimEnd();
    }

    /// <summary>Adds (or replaces) a ban for the target.</summary>
    public static void Add(string path, string target, DateTime? until, string reason) =>
        Edit(path, target, Line(target, until, reason));

    /// <summary>Removes every line for the target; false if there was none.</summary>
    public static bool Remove(string path, string target) => Edit(path, target, null);

    private static bool Edit(string path, string target, string? newLine)
    {
        var lines = File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>();
        const string nl = "\r\n";
        var found = false;
        var kept = new List<string>();
        foreach (var l in lines)
        {
            var m = LineRx().Match(l);
            if (m.Success && string.Equals(m.Groups[1].Value, target, StringComparison.OrdinalIgnoreCase)) { found = true; continue; }
            kept.Add(l);
        }
        while (kept.Count > 0 && kept[^1].Trim().Length == 0) kept.RemoveAt(kept.Count - 1);
        if (newLine != null) kept.Add(newLine);
        if (!found && newLine == null) return false;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        Write(path, string.Join(nl, kept) + (kept.Count > 0 ? nl : ""));
        return found;
    }

    internal static void Write(string path, string text)
    {
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, text, new UTF8Encoding(false));
        File.Move(tmp, path, true);
    }
}

/// <summary>whitelist.txt in the server folder: one Steam64 id per line, "//" starts a comment (Warden puts the name there).</summary>
public static partial class WhiteList
{
    public sealed record Entry(string Id, string Comment);

    [GeneratedRegex(@"^\s*(\d{17})\s*(?://\s*(.*?))?\s*$")] private static partial Regex LineRx();

    public static string PathOf(string serverDir) => Path.Combine(serverDir, "whitelist.txt");

    public static List<Entry> Read(string path)
    {
        var list = new List<Entry>();
        if (!File.Exists(path)) return list;
        foreach (var raw in File.ReadAllLines(path))
        {
            var m = LineRx().Match(raw);
            if (m.Success && list.All(e => e.Id != m.Groups[1].Value)) list.Add(new Entry(m.Groups[1].Value, m.Groups[2].Value));
        }
        return list;
    }

    public static bool Contains(string path, string id) => Read(path).Any(e => e.Id == id);

    /// <summary>Adds or removes an id; other lines (comments, other ids) stay. Returns true if the file changed.</summary>
    public static bool Set(string path, string id, string? name, bool on)
    {
        if (!BeText.IsSteam64(id)) throw new FormatException("Not a Steam64 id: " + id);
        var lines = File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>();
        var has = lines.Any(l => LineRx().Match(l) is { Success: true } m && m.Groups[1].Value == id);
        if (has == on) return false;
        if (on)
        {
            while (lines.Count > 0 && lines[^1].Trim().Length == 0) lines.RemoveAt(lines.Count - 1);
            var c = BeText.Clean(name, 60).Replace("//", "/");
            lines.Add(c.Length > 0 ? $"{id} // {c}" : id);
        }
        else lines = lines.Where(l => !(LineRx().Match(l) is { Success: true } m && m.Groups[1].Value == id)).ToList();
        BanFile.Write(path, string.Join("\r\n", lines) + (lines.Count > 0 ? "\r\n" : ""));
        return true;
    }
}
