using System.Text.RegularExpressions;

namespace Warden.Core.Server;

/// <summary>"What happened": the notable lines of Warden's own log (starts, crashes, restarts, backups, jobs, kicks...)
/// merged with players joining and leaving.</summary>
public static partial class ActivityFeed
{
    public sealed record Item(DateTime Time, string Kind, string Text);

    [GeneratedRegex(@"^(?<d>\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) \[(?<lv>\w+)\] (?<m>.*)$")] private static partial Regex LineRx();

    private static readonly (Regex Rx, string Kind)[] Rules =
    {
        (new Regex(@"^Server started", RegexOptions.Compiled), "start"),
        (new Regex(@"^Stopped\.$", RegexOptions.Compiled), "stop"),
        (new Regex(@"exited unexpectedly|crashed \d+ times", RegexOptions.Compiled), "crash"),
        (new Regex(@"^(Restart requested|Scheduled restart)", RegexOptions.Compiled), "restart"),
        (new Regex(@"^Backup created", RegexOptions.Compiled), "backup"),
        (new Regex(@"^Job (finished|failed|cancelled):", RegexOptions.Compiled), "job"),
        (new Regex(@"^(Kicked|Banned|Unbanned) ", RegexOptions.Compiled), "admin"),
        (new Regex(@"^(In-game message|Message to) ", RegexOptions.Compiled), "message"),
        (new Regex(@"^Mod updates available", RegexOptions.Compiled), "update"),
        (new Regex(@"^Server update finished", RegexOptions.Compiled), "update"),
    };

    public static List<Item> Read(ServerContext ctx, IEnumerable<Item>? extra = null, int max = 40)
    {
        var list = new List<Item>();
        if (File.Exists(ctx.Log.Path))
            foreach (var raw in Logs.Tail(ctx.Log.Path, 256 * 1024).Split('\n'))
            {
                var m = LineRx().Match(raw.TrimEnd('\r'));
                if (!m.Success || !DateTime.TryParse(m.Groups["d"].Value, out var at)) continue;
                var msg = m.Groups["m"].Value;
                foreach (var (rx, kind) in Rules)
                    if (rx.IsMatch(msg))
                    {
                        var k = kind == "job" && m.Groups["lv"].Value is "ERROR" or "WARN" ? "jobFailed" : kind;
                        list.Add(new Item(at, k, msg));
                        break;
                    }
            }
        if (extra != null) list.AddRange(extra);
        return list.OrderByDescending(i => i.Time).Take(max).ToList();
    }
}
