using System.Text;
using System.Text.Json;

namespace Warden.Core.Roster;

public sealed class BaseAuditEntry
{
    public string Id { get; set; } = "";
    public DateTime TimestampUtc { get; set; }
    public string Kind { get; set; } = "";
    public string Steam64 { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string ObjId { get; set; } = "";
    public string ObjType { get; set; } = "";
    public string ItemType { get; set; } = "";
    public int ItemQty { get; set; } = 1;
    public double X { get; set; }
    public double Z { get; set; }
    public string BaseId { get; set; } = "";
    public string BaseName { get; set; } = "";
}

/// <summary>Daily rolling JSONL audit log for base building and container cargo events (<c>audit/bases_YYYY-MM-DD.jsonl</c>, 30-day retention).</summary>
public sealed class BaseAuditStore
{
    private const string Prefix = "bases_";
    private const string Suffix = ".jsonl";
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private readonly string _dir;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();
    private DateOnly _lastPruneDate;

    public BaseAuditStore(string stateDir, Func<DateTime>? utcNow = null)
    {
        _dir = Path.Combine(stateDir, "audit");
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        PruneOlderThan(30);
    }

    public string AuditDir => _dir;

    public void AddRange(IEnumerable<BaseAuditEntry> entries)
    {
        var items = entries.ToList();
        if (items.Count == 0) return;

        var now = _utcNow();
        var today = DateOnly.FromDateTime(now);
        lock (_lock)
        {
            if (today != _lastPruneDate)
            {
                PruneOlderThan(30);
                _lastPruneDate = today;
            }
            Directory.CreateDirectory(_dir);
            foreach (var group in items.GroupBy(e => DateOnly.FromDateTime(e.TimestampUtc == default ? now : e.TimestampUtc)))
            {
                var file = Path.Combine(_dir, $"{Prefix}{group.Key:yyyy-MM-dd}{Suffix}");
                var sb = new StringBuilder();
                foreach (var e in group)
                {
                    if (string.IsNullOrWhiteSpace(e.Id)) e.Id = Guid.NewGuid().ToString("N")[..12];
                    if (e.TimestampUtc == default) e.TimestampUtc = now;
                    sb.Append(JsonSerializer.Serialize(e, Json)).Append('\n');
                }
                File.AppendAllText(file, sb.ToString(), new UTF8Encoding(false));
            }
        }
    }

    public List<BaseAuditEntry> Query(int limit = 200, string? baseId = null, string? steam64 = null, string? kind = null, string? q = null)
    {
        limit = Math.Clamp(limit, 1, 1000);
        var needle = string.IsNullOrWhiteSpace(q) ? null : q.Trim();
        var list = new List<BaseAuditEntry>();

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
                    BaseAuditEntry? e;
                    try { e = JsonSerializer.Deserialize<BaseAuditEntry>(lines[i], Json); }
                    catch { continue; }
                    if (e is null) continue;

                    if (!string.IsNullOrWhiteSpace(baseId) && !string.Equals(e.BaseId, baseId, StringComparison.OrdinalIgnoreCase)) continue;
                    if (!string.IsNullOrWhiteSpace(steam64) && !string.Equals(e.Steam64, steam64, StringComparison.OrdinalIgnoreCase)) continue;
                    if (!string.IsNullOrWhiteSpace(kind) && !string.Equals(e.Kind, kind, StringComparison.OrdinalIgnoreCase)) continue;
                    if (needle != null)
                    {
                        var hit = e.PlayerName.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || e.Steam64.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || e.ObjType.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || e.ItemType.Contains(needle, StringComparison.OrdinalIgnoreCase)
                                  || e.BaseName.Contains(needle, StringComparison.OrdinalIgnoreCase);
                        if (!hit) continue;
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
