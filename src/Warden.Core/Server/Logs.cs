using System.Text;
using System.Text.RegularExpressions;

namespace Warden.Core.Server;

public sealed record LogFileInfo(string Id, string Type, string Name, long Size, DateTime Modified, string Path);

/// <summary>Server / admin-tools / manager log files: listing, tail reading, cleanup.</summary>
public static class Logs
{
    private static string? ClientLogsDir(string? overrideDir = null)
    {
        if (!string.IsNullOrWhiteSpace(overrideDir)) return overrideDir;
        return OperatingSystem.IsWindows() ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DayZ") : null;
    }

    public static List<LogFileInfo> List(ServerContext ctx, string? clientLogsDir = null)
    {
        var list = new List<LogFileInfo>();
        void Add(string type, string dir, string pattern)
        {
            if (!Directory.Exists(dir)) return;
            foreach (var f in new DirectoryInfo(dir).GetFiles(pattern))
                list.Add(new LogFileInfo($"{type}:{f.Name}", type, f.Name, f.Length, f.LastWriteTime, f.FullName));
        }
        var prof = ctx.ProfilesPath;
        Add("script", prof, "script_*.log");
        Add("console", prof, Path.GetFileNameWithoutExtension(DayZ.ServerCfg.ConsoleLogFile(ctx.Profile.Settings)) + "*" + Path.GetExtension(DayZ.ServerCfg.ConsoleLogFile(ctx.Profile.Settings)));
        Add("rpt", prof, "*.RPT");
        Add("adm", prof, "*.ADM");
        Add("crash", prof, "crash_*.log");
        Add("crash", ctx.ServerDir, "error_*.log");
        Add("crash", prof, "*.mdmp");
        Add("vpp", Path.Combine(prof, "VPPAdminTools", "Logging"), "*.txt");
        // modding: the DayZDiag debug server and the game client on this PC
        var diag = Path.Combine(ctx.ServerDir, "profiles_diag");
        Add("diag", diag, "script_*.log"); Add("diag", diag, "*.RPT");
        if (ClientLogsDir(clientLogsDir) is { } client)
        {
            Add("client", client, "script_*.log"); Add("client", client, "*.RPT");
        }
        if (File.Exists(ctx.Log.Path))
        {
            var f = new FileInfo(ctx.Log.Path);
            list.Add(new LogFileInfo("manager:warden.log", "manager", f.Name, f.Length, f.LastWriteTime, f.FullName));
        }
        return list.OrderByDescending(l => l.Modified).ToList();
    }

    /// <summary>Reads the end of a file even while the server keeps it open.</summary>
    public static string Tail(string path, int maxBytes = 256 * 1024)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var len = fs.Length;
        var start = Math.Max(0, len - maxBytes);
        fs.Seek(start, SeekOrigin.Begin);
        var buf = new byte[len - start];
        var read = 0;
        while (read < buf.Length) { var n = fs.Read(buf, read, buf.Length - read); if (n <= 0) break; read += n; }
        var text = Encoding.UTF8.GetString(buf, 0, read);
        if (start > 0) { var nl = text.IndexOf('\n'); if (nl >= 0) text = text[(nl + 1)..]; }
        return text;
    }

    /// <summary>scope "all" or "old" (keeps the current session / newest per type). Files in use are skipped.</summary>
    public static (int Removed, int Skipped, long Bytes) Clean(ServerContext ctx, string scope, DateTime? serverStarted, bool includeServer = true, bool includeClient = false, string? clientLogsDir = null)
    {
        var files = List(ctx, clientLogsDir)
            .Where(f => f.Type != "manager" && ((includeClient && f.Type == "client") || (includeServer && f.Type != "client")))
            .ToList();
        var keep = new HashSet<string>();
        if (scope == "old")
        {
            foreach (var g in files.GroupBy(f => (f.Type, Ext: Path.GetExtension(f.Name).ToLowerInvariant())))
            {
                var sorted = g.OrderByDescending(f => f.Modified).ToList();
                if (sorted.Count > 0) keep.Add(sorted[0].Path);
                if (g.Key.Type != "client" && serverStarted != null)
                    foreach (var f in sorted.Where(f => f.Modified >= serverStarted.Value.AddMinutes(-1))) keep.Add(f.Path);
            }
        }
        int removed = 0, skipped = 0; long bytes = 0;
        foreach (var f in files.Where(f => !keep.Contains(f.Path)))
        {
            try { File.Delete(f.Path); removed++; bytes += f.Size; } catch { skipped++; }
        }
        var target = (includeServer, includeClient) switch
        {
            (true, true) => "server+client",
            (false, true) => "client",
            _ => "server",
        };
        ctx.Log.Ok($"Logs cleaned ({scope}, {target}): removed {removed} file(s), {bytes / 1048576.0:0.0} MB; skipped {skipped} in use.");
        return (removed, skipped, bytes);
    }
}

public sealed record PlayerInfo(string Name, string Id, string Since);
public sealed record PlayerEvent(string Time, string Name, string Kind);

/// <summary>Online players and join/leave/death events from the newest ADM log.</summary>
public static partial class Players
{
    [GeneratedRegex(@"^(?<t>\d{1,2}:\d\d:\d\d)\s*\|\s*Player ""(?<n>[^""]+)""(?<rest>.*)$")]
    private static partial Regex LineRx();
    [GeneratedRegex(@"id=(?<id>[^\s\)]+)")]
    private static partial Regex IdRx();

    public static (List<PlayerInfo> Online, List<PlayerEvent> Events) Read(ServerContext ctx, DateTime? since)
    {
        var online = new Dictionary<string, PlayerInfo>();
        var events = new List<PlayerEvent>();
        var dir = ctx.ProfilesPath;
        if (!Directory.Exists(dir)) return (new(), new());
        var adm = new DirectoryInfo(dir).GetFiles("*.ADM").OrderByDescending(f => f.LastWriteTime).FirstOrDefault();
        if (adm is null || (since != null && adm.LastWriteTime < since)) return (new(), new());
        foreach (var raw in Logs.Tail(adm.FullName, 1024 * 1024).Split('\n'))
        {
            var m = LineRx().Match(raw.TrimEnd('\r'));
            if (!m.Success) continue;
            var (t, n, rest) = (m.Groups["t"].Value, m.Groups["n"].Value, m.Groups["rest"].Value);
            var idm = IdRx().Match(rest);
            if (rest.Contains("is connected")) { online[n] = new PlayerInfo(n, idm.Success ? idm.Groups["id"].Value : "", t); events.Add(new(t, n, "join")); }
            else if (rest.Contains("disconnected")) { online.Remove(n); events.Add(new(t, n, "leave")); }
            else if (Regex.IsMatch(rest, "killed|died|committed suicide|bled out")) events.Add(new(t, n, "death"));
        }
        return (online.Values.ToList(), events.TakeLast(30).ToList());
    }
}

/// <summary>Today's counters from the manager log.</summary>
public static partial class ManagerEvents
{
    [GeneratedRegex(@"^(?<d>\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) \[(?<lv>\w+)\] (?<m>.*)$")]
    private static partial Regex LineRx();

    public sealed record Counters(int Starts, int Crashes, int Restarts, int Backups, List<string> Last);

    public static Counters Read(ServerContext ctx)
    {
        if (!File.Exists(ctx.Log.Path)) return new(0, 0, 0, 0, new());
        var lines = Logs.Tail(ctx.Log.Path, 512 * 1024).Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0).ToList();
        int s = 0, c = 0, r = 0, b = 0;
        var today = DateTime.Today;
        foreach (var l in lines)
        {
            var m = LineRx().Match(l);
            if (!m.Success || !DateTime.TryParse(m.Groups["d"].Value, out var d) || d < today) continue;
            var msg = m.Groups["m"].Value;
            if (msg.StartsWith("Server started")) s++;
            else if (msg.Contains("exited unexpectedly")) c++;
            else if (msg.StartsWith("Restart requested") || msg.StartsWith("Scheduled restart")) r++;
            else if (msg.StartsWith("Backup created")) b++;
        }
        return new(s, c, r, b, lines.TakeLast(12).ToList());
    }
}
