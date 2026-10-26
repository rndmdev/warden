using Warden.Core.Config;

namespace Warden.Core.Server;

/// <summary>Scheduled restart: next time, warnings sent so far, kick done.</summary>
public sealed class RestartPlan
{
    public DateTime? Next { get; }
    public RestartConfig Config { get; }
    private readonly HashSet<int> _sent = new();
    public bool Kicked { get; private set; }

    public RestartPlan(RestartConfig cfg, DateTime started, DateTime now)
    {
        Config = cfg;
        Next = NextTime(cfg, started, now);
    }

    public static DateTime? NextTime(RestartConfig cfg, DateTime started, DateTime now)
    {
        var cands = new List<DateTime>();
        if (cfg.EveryHours > 0) cands.Add(started.AddHours(cfg.EveryHours));
        foreach (var t in cfg.Times)
        {
            if (!TimeSpan.TryParse(t, out var ts) || ts.TotalHours >= 24 || ts < TimeSpan.Zero) continue;
            var c = now.Date + ts;
            while (c <= now.AddMinutes(1) || (c - started).TotalMinutes < 10) c = c.AddDays(1);
            cands.Add(c);
        }
        return cands.Count == 0 ? null : cands.Min();
    }

    public enum Action { None, Warn, Kick, Restart }

    /// <summary>What to do now. Warnings that were missed by more than 90 s are skipped silently.</summary>
    public (Action Action, int Minutes) Step(DateTime now)
    {
        if (Next is null) return (Action.None, 0);
        var left = (Next.Value - now).TotalSeconds;
        if (left <= 0) return (Action.Restart, 0);
        foreach (var m in Config.WarnMinutes.Distinct().OrderByDescending(x => x))
        {
            if (_sent.Contains(m) || m <= Config.KickMinutes || left > m * 60) continue;
            _sent.Add(m);
            if (left < m * 60 - 90) continue;
            return (Action.Warn, m);
        }
        if (Config.KickMinutes > 0 && !Kicked && left <= Config.KickMinutes * 60)
        {
            Kicked = true;
            return (Action.Kick, Config.KickMinutes);
        }
        return (Action.None, 0);
    }
}
