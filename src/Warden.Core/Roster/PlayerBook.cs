using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Warden.Core.Roster;

public sealed class PlayerSession
{
    public DateTime Start { get; set; }
    /// <summary>null while the player is online.</summary>
    public DateTime? End { get; set; }
}

/// <summary>Everything Warden remembers about one player (keyed by the BattlEye GUID).</summary>
public sealed class PlayerRecord
{
    public string Guid { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Names { get; set; } = new();
    public string? Steam64 { get; set; }
    /// <summary>DayZ player id (44 characters, from the logs).</summary>
    public string? Uid { get; set; }
    public string? Ip { get; set; }
    public DateTime FirstSeen { get; set; }
    public DateTime LastSeen { get; set; }
    public int Sessions { get; set; }
    /// <summary>Play time of finished sessions, seconds.</summary>
    public long PlaySec { get; set; }
    public string? Note { get; set; }
    public List<PlayerSession> Recent { get; set; } = new();

    [JsonIgnore] public PlayerSession? Open => Recent.Count > 0 && Recent[^1].End == null ? Recent[^1] : null;
    public long TotalSec(DateTime now) => PlaySec + (Open is { } o ? (long)Math.Max(0, (now - o.Start).TotalSeconds) : 0);
}

/// <summary>
/// The player history of one server (state dir/players.json): who played, when, for how long,
/// under which names, with their Steam64 / DayZ ids picked up from the logs.
/// Fed by <see cref="Track"/> with the BattlEye players list every few seconds.
/// </summary>
public sealed partial class PlayerBook
{
    private const int MaxRecent = 30;
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    private readonly string _path;
    private readonly object _lock = new();
    private readonly Dictionary<string, PlayerRecord> _by = new(StringComparer.OrdinalIgnoreCase);
    private bool _dirty;

    public PlayerBook(string stateDir)
    {
        _path = Path.Combine(stateDir, "players.json");
        try
        {
            if (File.Exists(_path))
                foreach (var r in JsonSerializer.Deserialize<List<PlayerRecord>>(File.ReadAllText(_path), Json) ?? new())
                    if (BeText.IsGuid(r.Guid)) _by[r.Guid] = r;
        }
        catch { }
        // sessions still open from the last run: they go on if the player is still there at the first look, otherwise end when last seen
        foreach (var r in _by.Values) if (r.Open != null) _resumed.Add(r.Guid);
    }

    private readonly HashSet<string> _resumed = new(StringComparer.OrdinalIgnoreCase);
    private static readonly TimeSpan ResumeGap = TimeSpan.FromMinutes(5);

    public List<PlayerRecord> All() { lock (_lock) return _by.Values.Select(Copy).ToList(); }
    public PlayerRecord? Get(string guid) { lock (_lock) return _by.TryGetValue(guid, out var r) ? Copy(r) : null; }
    public PlayerRecord? BySteam(string steam64) { lock (_lock) return _by.Values.Where(r => r.Steam64 == steam64).Select(Copy).FirstOrDefault(); }

    private static PlayerRecord Copy(PlayerRecord r) => new()
    {
        Guid = r.Guid, Name = r.Name, Names = r.Names.ToList(), Steam64 = r.Steam64, Uid = r.Uid, Ip = r.Ip, FirstSeen = r.FirstSeen, LastSeen = r.LastSeen,
        Sessions = r.Sessions, PlaySec = r.PlaySec, Note = r.Note, Recent = r.Recent.Select(s => new PlayerSession { Start = s.Start, End = s.End }).ToList(),
    };

    /// <summary>
    /// One look at the server. online = the BattlEye list (null = could not ask: keep sessions as they are);
    /// serverUp = false closes every open session.
    /// </summary>
    public void Track(IReadOnlyList<OnlinePlayer>? online, bool serverUp, DateTime now)
    {
        lock (_lock)
        {
            if (!serverUp) { foreach (var r in _by.Values) if (CloseOpen(r, r.LastSeen)) _dirty = true; _resumed.Clear(); return; }
            if (online is null) return;
            var here = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var p in online)
            {
                if (!BeText.IsGuid(p.Guid)) continue;   // GUID not known yet (just connecting)
                here.Add(p.Guid);
                if (!_by.TryGetValue(p.Guid, out var r)) _by[p.Guid] = r = new PlayerRecord { Guid = p.Guid, FirstSeen = now };
                if (r.FirstSeen == default) r.FirstSeen = now;   // added by Steam64 before they ever joined
                Rename(r, p.Name);
                if (!string.IsNullOrEmpty(p.Ip)) r.Ip = p.Ip;
                if (_resumed.Contains(r.Guid) && now - r.LastSeen > ResumeGap) CloseOpen(r, r.LastSeen);   // was away while Warden was off
                r.LastSeen = now;
                if (r.Open == null)
                {
                    r.Sessions++;
                    r.Recent.Add(new PlayerSession { Start = now });
                    if (r.Recent.Count > MaxRecent) r.Recent.RemoveRange(0, r.Recent.Count - MaxRecent);
                }
                _dirty = true;
            }
            // a player who left was last seen at the previous look
            foreach (var r in _by.Values) if (!here.Contains(r.Guid) && CloseOpen(r, r.LastSeen)) _dirty = true;
            _resumed.Clear();
        }
    }

    private static void Rename(PlayerRecord r, string name)
    {
        if (string.IsNullOrWhiteSpace(name) || r.Name == name) return;
        r.Name = name;
        r.Names.Remove(name);
        r.Names.Insert(0, name);
        if (r.Names.Count > 10) r.Names.RemoveRange(10, r.Names.Count - 10);
    }

    private static bool CloseOpen(PlayerRecord r, DateTime end)
    {
        var o = r.Open;
        if (o == null) return false;
        if (end < o.Start) end = o.Start;
        o.End = end;
        r.PlaySec += (long)(end - o.Start).TotalSeconds;
        return true;
    }

    /// <summary>Ids found in the server logs: Steam64 (gives the GUID exactly) and the DayZ id (matched by name).</summary>
    public void Learn(LogIds ids)
    {
        lock (_lock)
        {
            foreach (var (name, steam) in ids.Steam)
            {
                string guid; try { guid = BeText.GuidFromSteam64(steam); } catch { continue; }
                if (!_by.TryGetValue(guid, out var r)) continue;
                if (r.Steam64 != steam) { r.Steam64 = steam; _dirty = true; }
            }
            foreach (var (name, uid) in ids.Uids)
            {
                var r = _by.Values.Where(x => x.Name == name).OrderByDescending(x => x.LastSeen).FirstOrDefault();
                if (r != null && r.Uid != uid && _by.Values.Count(x => x.Name == name) == 1) { r.Uid = uid; _dirty = true; }
            }
        }
    }

    /// <summary>Adds a player by Steam64 that Warden has not seen yet (to ban or whitelist them in advance).</summary>
    public PlayerRecord AddBySteam(string steam64, string? name)
    {
        var guid = BeText.GuidFromSteam64(steam64);
        lock (_lock)
        {
            if (!_by.TryGetValue(guid, out var r))
            {
                _by[guid] = r = new PlayerRecord { Guid = guid, Steam64 = steam64, Name = BeText.Clean(name, 60) };
                if (r.Name.Length > 0) r.Names.Add(r.Name);
                _dirty = true;
            }
            else if (r.Steam64 != steam64) { r.Steam64 = steam64; _dirty = true; }
            return Copy(r);
        }
    }

    public bool SetNote(string guid, string? note)
    {
        lock (_lock)
        {
            if (!_by.TryGetValue(guid, out var r)) return false;
            var n = BeText.Clean(note, 500);
            r.Note = n.Length > 0 ? n : null; _dirty = true; return true;
        }
    }

    public bool Forget(string guid)
    {
        lock (_lock) { if (!_by.Remove(guid)) return false; _dirty = true; return true; }
    }

    public void Flush()
    {
        string text;
        lock (_lock)
        {
            if (!_dirty) return;
            text = JsonSerializer.Serialize(_by.Values.OrderByDescending(r => r.LastSeen).ToList(), Json);
            _dirty = false;
        }
        try { BanFile.Write(_path, text); } catch { lock (_lock) _dirty = true; }
    }

    // ------------------------------------------------------------ logs

    public sealed record LogIds(List<(string Name, string Steam)> Steam, List<(string Name, string Uid)> Uids);

    [GeneratedRegex(@"Player ""(?<n>[^""]+)""\s*\((?:steamID|steamid)=(?<s>7656\d{13})", RegexOptions.IgnoreCase)] private static partial Regex SteamRx();
    [GeneratedRegex(@"Player ""?(?<n>[^""\(]+?)""?\s*\(id=(?<u>[A-Za-z0-9+/_\-]{40,}=*)")] private static partial Regex UidRx();

    public static LogIds ScanText(string text)
    {
        var steam = new List<(string, string)>(); var uids = new List<(string, string)>();
        foreach (Match m in SteamRx().Matches(text)) steam.Add((m.Groups["n"].Value, m.Groups["s"].Value));
        foreach (Match m in UidRx().Matches(text)) uids.Add((m.Groups["n"].Value.Trim(), m.Groups["u"].Value));
        return new LogIds(steam.Distinct().ToList(), uids.Distinct().ToList());
    }
}
