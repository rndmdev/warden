using System.Globalization;
using System.Text.RegularExpressions;
using Warden.Core.DayZ;

namespace Warden.Core.Server;

/// <summary>One line of the dashboard console: server output or a Warden event.</summary>
public sealed record ConsoleLine(DateTime Time, string Src, string Level, string Text);

/// <summary>
/// The dashboard console: the server console output (cfg logFile, the same text as the DayZ console window) or,
/// when there is none yet, the RPT without its noise - merged with Warden's own events by time.
/// </summary>
public static partial class ConsoleFeed
{
    public static string? ConsoleLogPath(ServerContext ctx)
    {
        var p = Path.Combine(ctx.ProfilesPath, ServerCfg.ConsoleLogFile(ctx.Profile.Settings));
        return File.Exists(p) ? p : null;
    }

    public static string? NewestRpt(ServerContext ctx)
    {
        if (!Directory.Exists(ctx.ProfilesPath)) return null;
        return new DirectoryInfo(ctx.ProfilesPath).GetFiles("*.RPT").OrderByDescending(f => f.LastWriteTimeUtc).FirstOrDefault()?.FullName;
    }

    [GeneratedRegex(@"^\s*(\d{1,2}):(\d{2}):(\d{2})(?:\.\d+)?\s*(.*)$")] private static partial Regex TimeRx();
    [GeneratedRegex(@"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \[([A-Z]+)\] (.*)$")] private static partial Regex WardenRx();

    /// <summary>RPT lines that say nothing to a server owner (model and config warnings, PBO loading, missing translations).</summary>
    [GeneratedRegex(@"^(\s*ENGINE\s+:\s+(PBO Load|Version:|Loaded|FileSystem)|Convex ""|Warning: No components|PerfWarning|Localization not present|Updating base class|Warning Message:|\s*ENTITY\s+\(W\): Unknown object class|!!! \[Inputs\]|\s*PHYSICS\s+:|\s*GUI\s+\(W\)|\s*ENGINE\s+:\s+CPU|Warning: .*\.p3d|.*selection faces are less|\s*WORLD\s+: Create entity type|\s*NETWORK\s+: server: Player dpid=|\s*NETWORK\s+: Server: SetClientState|\s*ENTITY\s+\(W\): Door |\s*ENTITY\s+: Load entity type|DamageSystem Warning|Fresnel |pcs: |\d+ dispatches|Proxy\w*: .*unknown animation source|Warn: Shape|Unrecognized CfgNonAIVehicles|Accessing static object outside|\s*PHYSICS\s+\(E\): LODShape|\[CE\]\[Storage\] ver:|(Primary|Secondary) Spawner:|\s*SCRIPT\s+: Module:|!!! \[CE\]\[LoadPrototype\]|Cannot create non-ai vehicle EditorLootPoint|.*No Shutdown message present|\s*NETWORK\s+: Network simulation|\s*$)", RegexOptions.IgnoreCase)]
    private static partial Regex NoiseRx();

    public static bool IsNoise(string text) => NoiseRx().IsMatch(text);

    [GeneratedRegex(@"(RConPassword\s+)\S+", RegexOptions.IgnoreCase)] private static partial Regex SecretRx();

    /// <summary>BattlEye prints the RCon password when it starts: never show it.</summary>
    public static string Mask(string s) => SecretRx().Replace(s, "$1********");

    /// <summary>Lines of a server text log with dates: times go back from the file's last write, a jump forward means the previous day.</summary>
    public static List<ConsoleLine> ParseServer(string text, DateTime fileTime, bool dropNoise)
    {
        var raw = text.Replace("\uFEFF", "").Replace("\r\n", "\n").Split('\n');
        var parsed = new List<(TimeSpan? T, string Text)>();
        foreach (var l in raw)
        {
            if (l.Trim().Length == 0) continue;
            var m = TimeRx().Match(l);
            if (m.Success && int.Parse(m.Groups[1].Value) < 24)
                parsed.Add((new TimeSpan(int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value), int.Parse(m.Groups[3].Value)), m.Groups[4].Value.TrimEnd()));
            else parsed.Add((null, l.TrimEnd()));
        }
        // dates from the end backwards
        var day = fileTime.Date;
        TimeSpan? next = null;
        var times = new DateTime[parsed.Count];
        for (var i = parsed.Count - 1; i >= 0; i--)
        {
            var t = parsed[i].T;
            if (t != null)
            {
                if (next != null && t.Value > next.Value + TimeSpan.FromMinutes(5)) day = day.AddDays(-1);
                if (next == null && day + t.Value > fileTime.AddMinutes(5)) day = day.AddDays(-1);
                next = t;
            }
            times[i] = day + (next ?? fileTime.TimeOfDay);
        }
        // lines without a time belong to the line before them
        var outp = new List<ConsoleLine>();
        DateTime? last = null;
        for (var i = 0; i < parsed.Count; i++)
        {
            var (t, s) = parsed[i];
            var time = t != null ? times[i] : last ?? times[i];
            last = time;
            if (dropNoise && IsNoise(s)) continue;
            outp.Add(new ConsoleLine(time, "srv", Level(s), Mask(s)));
        }
        return outp;
    }

    [GeneratedRegex(@"\((E)\)|\berror\b|exception|\bcrash|\bfailed\b|cannot|can't|null pointer", RegexOptions.IgnoreCase)] private static partial Regex ErrRx();
    [GeneratedRegex(@"\((W)\)|\bwarn(ing)?\b", RegexOptions.IgnoreCase)] private static partial Regex WarnRx();
    [GeneratedRegex(@"\b(connected|Game started|Mission read|Roles assigned|successfully|BattlEye Server: Initialized|Player .* is connected)\b", RegexOptions.IgnoreCase)] private static partial Regex OkRx();

    public static string Level(string s) => ErrRx().IsMatch(s) ? "error" : WarnRx().IsMatch(s) ? "warn" : OkRx().IsMatch(s) ? "ok" : "info";

    public static List<ConsoleLine> ParseWarden(string text)
    {
        var outp = new List<ConsoleLine>();
        foreach (var l in text.Replace("\r\n", "\n").Split('\n'))
        {
            var m = WardenRx().Match(l);
            if (!m.Success) continue;
            if (!DateTime.TryParseExact(m.Groups[1].Value, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t)) continue;
            outp.Add(new ConsoleLine(t, "warden", m.Groups[2].Value.ToLowerInvariant(), m.Groups[3].Value));
        }
        return outp;
    }

    /// <summary>The last <paramref name="n"/> lines: server output and Warden events, oldest first.</summary>
    public static (string Source, string? File, List<ConsoleLine> Lines) Read(ServerContext ctx, int n)
    {
        n = Math.Clamp(n, 20, 2000);
        string source = "none";
        string? file = ConsoleLogPath(ctx);
        var lines = new List<ConsoleLine>();
        try
        {
            if (file != null)
            {
                source = "console";
                lines.AddRange(ParseServer(Logs.Tail(file, 192 * 1024), File.GetLastWriteTime(file), false));
            }
            else if ((file = NewestRpt(ctx)) != null)
            {
                source = "rpt";
                lines.AddRange(ParseServer(Logs.Tail(file, 512 * 1024), File.GetLastWriteTime(file), true));
            }
        }
        catch (IOException) { }
        if (lines.Count > n) lines = lines.GetRange(lines.Count - n, n);
        try
        {
            if (File.Exists(ctx.Log.Path))
            {
                var w = ParseWarden(Logs.Tail(ctx.Log.Path, 96 * 1024));
                // only Warden events from the time the shown server lines cover (or the last ones when there are none)
                var from = lines.Count > 0 ? lines[0].Time.AddMinutes(-1) : DateTime.MinValue;
                lines.AddRange(w.Where(x => x.Time >= from));
            }
        }
        catch (IOException) { }
        var merged = lines.Select((l, i) => (l, i)).OrderBy(x => x.l.Time).ThenBy(x => x.i).Select(x => x.l).ToList();
        if (merged.Count > n) merged = merged.GetRange(merged.Count - n, n);
        return (source, file, merged);
    }
}
