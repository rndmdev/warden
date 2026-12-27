using System.Text;
using System.Text.Json;

namespace Warden.Core.Roster;

public sealed class AntiCheatAlert
{
    public string Id { get; set; } = "";
    public DateTime TimestampUtc { get; set; }
    public string Severity { get; set; } = "low";    // low | med | high | critical
    public string Category { get; set; } = "dupe";   // dupe | movement | combat | container
    public string Rule { get; set; } = "";
    public string Steam64 { get; set; } = "";
    public string Guid { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string Summary { get; set; } = "";
    public Dictionary<string, string> Evidence { get; set; } = new();
    public string Status { get; set; } = "open";     // open | reviewed | dismissed | actioned
    public string AdminNote { get; set; } = "";
}

/// <summary>
/// Passive anti-cheat / anti-dupe alert store: daily rolling JSONL (<c>audit/alerts_YYYY-MM-DD.jsonl</c>, 30-day retention)
/// plus persistent review states (<c>audit/alerts_state.json</c>). Never auto-bans or auto-kicks.
/// </summary>
public sealed class AntiCheatStore
{
    private const string Prefix = "alerts_";
    private const string Suffix = ".jsonl";
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static readonly HashSet<string> ValidStatuses = new(StringComparer.OrdinalIgnoreCase) { "open", "reviewed", "dismissed", "actioned" };

    private sealed class AlertStateRecord
    {
        public string Status { get; set; } = "open";
        public string AdminNote { get; set; } = "";
        public DateTime UpdatedAtUtc { get; set; }
    }

    private readonly string _dir;
    private readonly string _statePath;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();
    private readonly Dictionary<string, AlertStateRecord> _states = new(StringComparer.OrdinalIgnoreCase);
    private DateOnly _lastPruneDate;

    public AntiCheatStore(string stateDir, Func<DateTime>? utcNow = null)
    {
        _dir = Path.Combine(stateDir, "audit");
        _statePath = Path.Combine(_dir, "alerts_state.json");
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        LoadStates();
        PruneOlderThan(30);
    }

    public string AuditDir => _dir;

    private void LoadStates()
    {
        if (!File.Exists(_statePath)) return;
        try
        {
            var dict = JsonSerializer.Deserialize<Dictionary<string, AlertStateRecord>>(File.ReadAllText(_statePath), Json);
            if (dict != null)
            {
                foreach (var kv in dict) _states[kv.Key] = kv.Value;
            }
        }
        catch { }
    }

    private void SaveStates()
    {
        try
        {
            Directory.CreateDirectory(_dir);
            var tmp = _statePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(_states, Json) + "\n", new UTF8Encoding(false));
            File.Move(tmp, _statePath, overwrite: true);
        }
        catch { }
    }

    public AntiCheatAlert Add(AntiCheatAlert alert)
    {
        var now = _utcNow();
        alert.Id = string.IsNullOrWhiteSpace(alert.Id) ? Guid.NewGuid().ToString("N")[..12] : alert.Id;
        alert.TimestampUtc = alert.TimestampUtc == default ? now : alert.TimestampUtc;
        alert.Status = "open";
        alert.Evidence ??= new();

        var day = DateOnly.FromDateTime(alert.TimestampUtc);
        lock (_lock)
        {
            if (day != _lastPruneDate)
            {
                PruneOlderThan(30);
                _lastPruneDate = day;
            }
            Directory.CreateDirectory(_dir);
            var file = Path.Combine(_dir, $"{Prefix}{day:yyyy-MM-dd}{Suffix}");
            File.AppendAllText(file, JsonSerializer.Serialize(alert, Json) + "\n", new UTF8Encoding(false));
        }
        return alert;
    }

    public bool SetStatus(string id, string status, string? adminNote = null)
    {
        if (string.IsNullOrWhiteSpace(id)) return false;
        status = (status ?? "").Trim().ToLowerInvariant();
        if (!ValidStatuses.Contains(status)) return false;

        lock (_lock)
        {
            id = id.Trim();
            if (!_states.TryGetValue(id, out var st))
            {
                st = new AlertStateRecord();
                _states[id] = st;
            }
            st.Status = status;
            if (adminNote != null) st.AdminNote = adminNote.Trim();
            st.UpdatedAtUtc = _utcNow();
            SaveStates();
            return true;
        }
    }

    public List<AntiCheatAlert> Query(
        int limit = 200,
        string? status = null,
        string? severity = null,
        string? category = null,
        string? steam64 = null,
        string? q = null)
    {
        limit = Math.Clamp(limit, 1, 1000);
        var stFilter = string.IsNullOrWhiteSpace(status) || status.Equals("all", StringComparison.OrdinalIgnoreCase) ? null : status.Trim().ToLowerInvariant();
        var sevFilter = string.IsNullOrWhiteSpace(severity) || severity.Equals("all", StringComparison.OrdinalIgnoreCase) ? null : severity.Trim().ToLowerInvariant();
        var catFilter = string.IsNullOrWhiteSpace(category) || category.Equals("all", StringComparison.OrdinalIgnoreCase) ? null : category.Trim().ToLowerInvariant();
        var needle = string.IsNullOrWhiteSpace(q) ? null : q.Trim();

        var list = new List<AntiCheatAlert>();
        lock (_lock)
        {
            if (!Directory.Exists(_dir)) return list;
            var files = Directory.GetFiles(_dir, $"{Prefix}*{Suffix}")
                .OrderByDescending(Path.GetFileName, StringComparer.OrdinalIgnoreCase);

            foreach (var file in files)
            {
                string[] lines;
                try { lines = File.ReadAllLines(file, Encoding.UTF8); }
                catch { continue; }

                for (var i = lines.Length - 1; i >= 0; i--)
                {
                    if (string.IsNullOrWhiteSpace(lines[i])) continue;
                    AntiCheatAlert? a;
                    try { a = JsonSerializer.Deserialize<AntiCheatAlert>(lines[i], Json); }
                    catch { continue; }
                    if (a is null) continue;

                    if (_states.TryGetValue(a.Id, out var rec))
                    {
                        a.Status = rec.Status;
                        a.AdminNote = rec.AdminNote;
                    }

                    if (stFilter != null && !string.Equals(a.Status, stFilter, StringComparison.OrdinalIgnoreCase)) continue;
                    if (sevFilter != null && !string.Equals(a.Severity, sevFilter, StringComparison.OrdinalIgnoreCase)) continue;
                    if (catFilter != null && !string.Equals(a.Category, catFilter, StringComparison.OrdinalIgnoreCase)) continue;
                    if (!string.IsNullOrWhiteSpace(steam64) && !string.Equals(a.Steam64, steam64, StringComparison.OrdinalIgnoreCase)) continue;
                    if (needle != null)
                    {
                        var hit = a.PlayerName.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || a.Steam64.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || a.Rule.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || a.Summary.Contains(needle, StringComparison.OrdinalIgnoreCase);
                        if (!hit) continue;
                    }

                    list.Add(a);
                    if (list.Count >= limit) return list;
                }
            }
        }
        return list;
    }

    public int OpenCount() => Query(1000, status: "open").Count;

    public int OpenHighCount() => Query(1000, status: "open").Count(a => a.Severity is "high" or "critical");

    public int PruneOlderThan(int days = 30)
    {
        var cutoff = DateOnly.FromDateTime(_utcNow()).AddDays(-Math.Max(1, days));
        var deleted = 0;
        if (!Directory.Exists(_dir)) return 0;
        foreach (var file in Directory.GetFiles(_dir, $"{Prefix}*{Suffix}"))
        {
            var name = Path.GetFileNameWithoutExtension(file);
            if (!name.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase)) continue;
            var datePart = name[Prefix.Length..];
            if (DateOnly.TryParseExact(datePart, "yyyy-MM-dd", out var fileDate) && fileDate < cutoff)
            {
                try { File.Delete(file); deleted++; } catch { }
            }
        }
        return deleted;
    }
}
