using System.Text;
using System.Text.Json;

namespace Warden.Core.Roster;

public sealed class BanHistoryEntry
{
    public string Id { get; set; } = "";
    public string Action { get; set; } = "ban";
    public string Target { get; set; } = "";
    public string? Steam64 { get; set; }
    public string? PlayerName { get; set; }
    public int Minutes { get; set; }
    public DateTime? UntilUtc { get; set; }
    public string Reason { get; set; } = "";
    public string Note { get; set; } = "";
    public string? AlertId { get; set; }
    public DateTime CreatedAtUtc { get; set; }
    public bool Active { get; set; }
    public DateTime? UnbannedAtUtc { get; set; }
    public string? UnbanReason { get; set; }
}

/// <summary>
/// Permanent append-only history of bans, unbans and admin notes (<c>ban_history.jsonl</c>).
/// Never rotated or purged.
/// </summary>
public sealed class BanHistoryStore
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private sealed class JournalEvent
    {
        public string Kind { get; set; } = "";
        public string Id { get; set; } = "";
        public string Target { get; set; } = "";
        public string? Steam64 { get; set; }
        public string? PlayerName { get; set; }
        public int Minutes { get; set; }
        public DateTime? UntilUtc { get; set; }
        public string Reason { get; set; } = "";
        public string Note { get; set; } = "";
        public string? AlertId { get; set; }
        public DateTime AtUtc { get; set; }
    }

    private readonly string _path;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();
    private readonly List<BanHistoryEntry> _entries = new();

    public BanHistoryStore(string stateDir, Func<DateTime>? utcNow = null)
    {
        _path = Path.Combine(stateDir, "ban_history.jsonl");
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        Load();
    }

    public string FilePath => _path;

    private void Load()
    {
        if (!File.Exists(_path)) return;
        try
        {
            foreach (var raw in File.ReadLines(_path, Encoding.UTF8))
            {
                if (string.IsNullOrWhiteSpace(raw)) continue;
                try
                {
                    var ev = JsonSerializer.Deserialize<JournalEvent>(raw, Json);
                    if (ev != null) Apply(ev);
                }
                catch { }
            }
        }
        catch { }
    }

    private void Apply(JournalEvent ev)
    {
        switch (ev.Kind)
        {
            case "ban":
                _entries.Add(new BanHistoryEntry
                {
                    Id = ev.Id,
                    Action = "ban",
                    Target = ev.Target,
                    Steam64 = ev.Steam64,
                    PlayerName = ev.PlayerName,
                    Minutes = ev.Minutes,
                    UntilUtc = ev.UntilUtc,
                    Reason = ev.Reason,
                    Note = ev.Note,
                    AlertId = ev.AlertId,
                    CreatedAtUtc = ev.AtUtc,
                    Active = true,
                });
                break;

            case "unban":
                var active = _entries.LastOrDefault(x =>
                    x.Active && string.Equals(x.Target, ev.Target, StringComparison.OrdinalIgnoreCase));
                if (active != null)
                {
                    active.Active = false;
                    active.UnbannedAtUtc = ev.AtUtc;
                    active.UnbanReason = string.IsNullOrWhiteSpace(ev.Reason) ? null : ev.Reason;
                }
                else
                {
                    _entries.Add(new BanHistoryEntry
                    {
                        Id = ev.Id,
                        Action = "unban",
                        Target = ev.Target,
                        Steam64 = ev.Steam64,
                        PlayerName = ev.PlayerName,
                        Reason = ev.Reason,
                        Note = ev.Note,
                        CreatedAtUtc = ev.AtUtc,
                        Active = false,
                        UnbannedAtUtc = ev.AtUtc,
                        UnbanReason = string.IsNullOrWhiteSpace(ev.Reason) ? null : ev.Reason,
                    });
                }
                break;

            case "note_update":
                var item = _entries.FirstOrDefault(x => string.Equals(x.Id, ev.Id, StringComparison.OrdinalIgnoreCase));
                if (item != null) item.Note = ev.Note ?? "";
                break;
        }
    }

    private void Append(JournalEvent ev)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
        var line = JsonSerializer.Serialize(ev, Json) + "\n";
        File.AppendAllText(_path, line, new UTF8Encoding(false));
    }

    public BanHistoryEntry RecordBan(
        string target,
        string? steam64,
        string? playerName,
        int minutes,
        DateTime? untilUtc,
        string? reason,
        string? note = null,
        string? alertId = null)
    {
        var ev = new JournalEvent
        {
            Kind = "ban",
            Id = Guid.NewGuid().ToString("N")[..12],
            Target = (target ?? "").Trim(),
            Steam64 = string.IsNullOrWhiteSpace(steam64) ? null : steam64.Trim(),
            PlayerName = string.IsNullOrWhiteSpace(playerName) ? null : playerName.Trim(),
            Minutes = Math.Max(0, minutes),
            UntilUtc = untilUtc,
            Reason = (reason ?? "").Trim(),
            Note = (note ?? "").Trim(),
            AlertId = string.IsNullOrWhiteSpace(alertId) ? null : alertId.Trim(),
            AtUtc = _utcNow(),
        };
        lock (_lock)
        {
            Apply(ev);
            Append(ev);
            return Clone(_entries[^1]);
        }
    }

    public bool RecordUnban(string target, string? reason = null, string? steam64 = null, string? playerName = null)
    {
        var ev = new JournalEvent
        {
            Kind = "unban",
            Id = Guid.NewGuid().ToString("N")[..12],
            Target = (target ?? "").Trim(),
            Steam64 = string.IsNullOrWhiteSpace(steam64) ? null : steam64.Trim(),
            PlayerName = string.IsNullOrWhiteSpace(playerName) ? null : playerName.Trim(),
            Reason = (reason ?? "").Trim(),
            AtUtc = _utcNow(),
        };
        lock (_lock)
        {
            Apply(ev);
            Append(ev);
            return true;
        }
    }

    public bool UpdateNote(string entryId, string? note)
    {
        if (string.IsNullOrWhiteSpace(entryId)) return false;
        lock (_lock)
        {
            var item = _entries.FirstOrDefault(x => string.Equals(x.Id, entryId.Trim(), StringComparison.OrdinalIgnoreCase));
            if (item is null) return false;
            var ev = new JournalEvent
            {
                Kind = "note_update",
                Id = item.Id,
                Note = (note ?? "").Trim(),
                AtUtc = _utcNow(),
            };
            Apply(ev);
            Append(ev);
            return true;
        }
    }

    public List<BanHistoryEntry> All()
    {
        lock (_lock)
        {
            return _entries.Select(Clone).Reverse().ToList();
        }
    }

    public List<BanHistoryEntry> ForTarget(string? guid, string? steam64)
    {
        lock (_lock)
        {
            return _entries
                .Where(e =>
                    (!string.IsNullOrWhiteSpace(guid) && string.Equals(e.Target, guid, StringComparison.OrdinalIgnoreCase)) ||
                    (!string.IsNullOrWhiteSpace(steam64) && string.Equals(e.Steam64, steam64, StringComparison.OrdinalIgnoreCase)))
                .Select(Clone)
                .Reverse()
                .ToList();
        }
    }

    private static BanHistoryEntry Clone(BanHistoryEntry e) => new()
    {
        Id = e.Id,
        Action = e.Action,
        Target = e.Target,
        Steam64 = e.Steam64,
        PlayerName = e.PlayerName,
        Minutes = e.Minutes,
        UntilUtc = e.UntilUtc,
        Reason = e.Reason,
        Note = e.Note,
        AlertId = e.AlertId,
        CreatedAtUtc = e.CreatedAtUtc,
        Active = e.Active,
        UnbannedAtUtc = e.UnbannedAtUtc,
        UnbanReason = e.UnbanReason,
    };
}
