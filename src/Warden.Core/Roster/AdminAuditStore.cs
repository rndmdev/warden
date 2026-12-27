using System.Text;
using System.Text.Json;

namespace Warden.Core.Roster;

public sealed class AdminAuditEntry
{
    public string Id { get; set; } = "";
    public DateTime TimestampUtc { get; set; }
    public string Action { get; set; } = "";
    public string? TargetSteam64 { get; set; }
    public string? TargetGuid { get; set; }
    public string? TargetName { get; set; }
    public string Details { get; set; } = "";
    public bool Ok { get; set; } = true;
    public string? ResultMessage { get; set; }
}

/// <summary>Daily rolling JSONL log of admin actions on players (<c>audit/admin_YYYY-MM-DD.jsonl</c>, 30-day retention).</summary>
public sealed class AdminAuditStore
{
    private const string Prefix = "admin_";
    private const string Suffix = ".jsonl";
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private readonly string _dir;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();
    private DateOnly _lastPruneDate;

    public AdminAuditStore(string stateDir, Func<DateTime>? utcNow = null)
    {
        _dir = Path.Combine(stateDir, "audit");
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        PruneOlderThan(30);
    }

    public string AuditDir => _dir;

    public AdminAuditEntry Add(AdminAuditEntry entry)
    {
        entry.Id = string.IsNullOrWhiteSpace(entry.Id) ? Guid.NewGuid().ToString("N")[..12] : entry.Id;
        entry.TimestampUtc = entry.TimestampUtc == default ? _utcNow() : entry.TimestampUtc;
        var day = DateOnly.FromDateTime(entry.TimestampUtc);

        lock (_lock)
        {
            if (day != _lastPruneDate)
            {
                PruneOlderThan(30);
                _lastPruneDate = day;
            }
            Directory.CreateDirectory(_dir);
            var file = Path.Combine(_dir, $"{Prefix}{day:yyyy-MM-dd}{Suffix}");
            File.AppendAllText(file, JsonSerializer.Serialize(entry, Json) + "\n", new UTF8Encoding(false));
        }
        return entry;
    }

    public List<AdminAuditEntry> Recent(int limit = 100, string? steam64 = null, string? guid = null)
    {
        limit = Math.Clamp(limit, 1, 500);
        var list = new List<AdminAuditEntry>();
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
                    AdminAuditEntry? e;
                    try { e = JsonSerializer.Deserialize<AdminAuditEntry>(lines[i], Json); }
                    catch { continue; }
                    if (e is null) continue;

                    if (!string.IsNullOrWhiteSpace(steam64) || !string.IsNullOrWhiteSpace(guid))
                    {
                        var hitSteam = !string.IsNullOrWhiteSpace(steam64) && string.Equals(e.TargetSteam64, steam64, StringComparison.OrdinalIgnoreCase);
                        var hitGuid = !string.IsNullOrWhiteSpace(guid) && string.Equals(e.TargetGuid, guid, StringComparison.OrdinalIgnoreCase);
                        if (!hitSteam && !hitGuid) continue;
                    }

                    list.Add(e);
                    if (list.Count >= limit) return list;
                }
            }
        }
        return list;
    }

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
