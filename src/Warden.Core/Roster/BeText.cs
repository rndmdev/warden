using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Warden.Core.Roster;

/// <summary>A player from the BattlEye "players" list.</summary>
public sealed record OnlinePlayer(int Num, string Name, string Guid, bool Verified, string Ip, int Ping, bool Lobby);

/// <summary>A ban: BattlEye GUID or IP, when it ends (null = never) and why.</summary>
public sealed record BanEntry(string Target, DateTime? Until, string Reason, bool IsIp, int Index = -1)
{
    public bool Expired(DateTime now) => Until != null && Until < now;
}

/// <summary>Parsing of BattlEye RCon text and the BattlEye GUID of a Steam64 id.</summary>
public static partial class BeText
{
    // 0   10.0.0.5:2304   15   0123456789abcdef0123456789abcdef(OK) Name (Lobby)
    [GeneratedRegex(@"^\s*(\d+)\s+([0-9a-fA-F\.:\[\]]+):(\d+)\s+(-?\d+)\s+(?:([0-9a-fA-F]{32})(?:\((OK|\?)\))?|-)\s+(.*?)\s*$")]
    private static partial Regex PlayerRx();
    [GeneratedRegex(@"\s+\(Lobby\)$")] private static partial Regex LobbyRx();

    public static List<OnlinePlayer> ParsePlayers(string text)
    {
        var list = new List<OnlinePlayer>();
        foreach (var raw in text.Split('\n'))
        {
            var m = PlayerRx().Match(raw.TrimEnd('\r'));
            if (!m.Success) continue;
            var name = m.Groups[7].Value;
            var lobby = LobbyRx().IsMatch(name);
            if (lobby) name = LobbyRx().Replace(name, "");
            list.Add(new OnlinePlayer(int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), name.Trim(),
                m.Groups[5].Success ? m.Groups[5].Value.ToLowerInvariant() : "", m.Groups[6].Value == "OK",
                m.Groups[2].Value, int.TryParse(m.Groups[4].Value, out var ping) ? ping : -1, lobby));
        }
        return list;
    }

    // GUID Bans:  0  0123..ef  perm  Cheating      IP Bans:  1  1.2.3.4  120  reason
    [GeneratedRegex(@"^\s*(\d+)\s+([0-9a-fA-F]{32}|\d{1,3}(?:\.\d{1,3}){3})\s+(perm|-?\d+|expired)\s*(.*?)\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex RconBanRx();

    public static List<BanEntry> ParseRconBans(string text, DateTime now)
    {
        var list = new List<BanEntry>();
        foreach (var raw in text.Split('\n'))
        {
            var m = RconBanRx().Match(raw.TrimEnd('\r'));
            if (!m.Success) continue;
            var left = m.Groups[3].Value.ToLowerInvariant();
            DateTime? until = left == "perm" ? null : left == "expired" ? now.AddSeconds(-1) : now.AddMinutes(int.Parse(left, CultureInfo.InvariantCulture));
            var target = m.Groups[2].Value;
            list.Add(new BanEntry(target.Contains('.') ? target : target.ToLowerInvariant(), until, m.Groups[4].Value, target.Contains('.'),
                int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture)));
        }
        return list;
    }

    /// <summary>BattlEye GUID = md5("BE" + Steam64 as 8 little-endian bytes).</summary>
    public static string GuidFromSteam64(string steam64)
    {
        if (!IsSteam64(steam64)) throw new FormatException("Not a Steam64 id: " + steam64);
        var id = ulong.Parse(steam64, CultureInfo.InvariantCulture);
        var buf = new byte[10];
        buf[0] = (byte)'B'; buf[1] = (byte)'E';
        for (var i = 0; i < 8; i++) buf[2 + i] = (byte)(id >> (8 * i));
        return Convert.ToHexString(MD5.HashData(buf)).ToLowerInvariant();
    }

    [GeneratedRegex(@"^7656\d{13}$")] private static partial Regex Steam64Rx();
    [GeneratedRegex(@"^[0-9a-fA-F]{32}$")] private static partial Regex GuidRx();
    public static bool IsSteam64(string? s) => s != null && Steam64Rx().IsMatch(s);
    public static bool IsGuid(string? s) => s != null && GuidRx().IsMatch(s);

    /// <summary>Text that is safe to pass as the last RCon argument (one line, no control characters).</summary>
    public static string Clean(string? s, int max = 200)
    {
        var sb = new StringBuilder();
        foreach (var ch in (s ?? "").Trim()) if (!char.IsControl(ch)) sb.Append(ch);
        var r = sb.ToString();
        return r.Length > max ? r[..max] : r;
    }
}
