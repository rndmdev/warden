using System.Globalization;
using System.Text.Json;

namespace Warden.Core.Server;

public sealed record StatSample(long T, double? Cpu, double? Ram, int? Players);

/// <summary>24 h of samples in memory, appended to daily jsonl files so history survives restarts.</summary>
public sealed class Stats
{
    private readonly object _lock = new();
    private readonly List<StatSample> _samples = new();
    private readonly List<StatSample> _pending = new();
    private readonly string _dir;
    private DateTime _lastFlush = DateTime.Now;

    public Stats(string stateDir)
    {
        _dir = Path.Combine(stateDir, "stats");
        Directory.CreateDirectory(_dir);
        Load();
    }

    private void Load()
    {
        var cut = DateTimeOffset.Now.AddHours(-24).ToUnixTimeMilliseconds();
        foreach (var d in new[] { DateTime.Today.AddDays(-1), DateTime.Today })
        {
            var f = Path.Combine(_dir, d.ToString("yyyy-MM-dd") + ".jsonl");
            if (!File.Exists(f)) continue;
            foreach (var line in File.ReadLines(f))
            {
                try
                {
                    var e = JsonDocument.Parse(line).RootElement;
                    var t = e.GetProperty("t").GetInt64();
                    if (t < cut) continue;
                    _samples.Add(new StatSample(t, Num(e, "c"), Num(e, "r"), e.TryGetProperty("p", out var p) && p.ValueKind == JsonValueKind.Number ? p.GetInt32() : null));
                }
                catch { }
            }
        }
        foreach (var f in new DirectoryInfo(_dir).GetFiles("*.jsonl").Where(f => f.LastWriteTime < DateTime.Now.AddDays(-14))) try { f.Delete(); } catch { }
    }

    private static double? Num(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    public void Add(StatSample s)
    {
        lock (_lock)
        {
            _samples.Add(s); _pending.Add(s);
            if (_samples.Count > 17280) _samples.RemoveRange(0, _samples.Count - 17280);
            if ((DateTime.Now - _lastFlush).TotalSeconds >= 60) Flush();
        }
    }

    public void Flush()
    {
        lock (_lock)
        {
            if (_pending.Count == 0) return;
            try
            {
                var f = Path.Combine(_dir, DateTime.Today.ToString("yyyy-MM-dd") + ".jsonl");
                File.AppendAllLines(f, _pending.Select(s => JsonSerializer.Serialize(new { t = s.T, c = s.Cpu, r = s.Ram, p = s.Players })));
                _pending.Clear();
            }
            catch { }
            _lastFlush = DateTime.Now;
        }
    }

    public List<StatSample> Last(int n) { lock (_lock) return _samples.TakeLast(n).ToList(); }

    /// <summary>Points for 1h/6h/24h, bucket-averaged down to at most 360 points (players: max).</summary>
    public (long From, long To, List<StatSample> Points) Series(string? range)
    {
        var hours = range switch { "6h" => 6, "24h" => 24, _ => 1 };
        var to = DateTimeOffset.Now.ToUnixTimeMilliseconds();
        var from = to - hours * 3600_000L;
        List<StatSample> pts;
        lock (_lock) pts = _samples.Where(s => s.T >= from).ToList();
        if (pts.Count <= 360) return (from, to, pts);
        var bucket = (to - from) / 360.0;
        var outp = pts.GroupBy(s => (long)((s.T - from) / bucket)).Select(g =>
        {
            var c = g.Where(x => x.Cpu != null).Select(x => x.Cpu!.Value).ToList();
            var r = g.Where(x => x.Ram != null).Select(x => x.Ram!.Value).ToList();
            var p = g.Where(x => x.Players != null).Select(x => x.Players!.Value).ToList();
            return new StatSample(g.First().T, c.Count > 0 ? Math.Round(c.Average(), 1) : null, r.Count > 0 ? Math.Round(r.Average()) : null, p.Count > 0 ? p.Max() : null);
        }).ToList();
        return (from, to, outp);
    }
}
