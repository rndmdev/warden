using System.Diagnostics;
using System.Text;

namespace Warden.Core.Jobs;

public enum JobState { Running, WaitingInput, Done, Failed, Cancelled }

/// <summary>A long operation (SteamCMD update, build, ...) with its own log the panel can show live.</summary>
public sealed class Job
{
    private readonly object _lock = new();
    private readonly List<string> _lines = new();
    private Process? _proc;
    internal readonly CancellationTokenSource Cts = new();
    public CancellationToken CancellationToken => Cts.Token;
    /// <summary>Returned by a prompt detector to stop the process instead of asking the user.</summary>
    public const string AbortPrompt = "\u0000abort";

    public string Id { get; } = DateTime.Now.ToString("yyyyMMdd-HHmmss-") + Guid.NewGuid().ToString("N")[..4];
    public string Kind { get; init; } = "";
    public string Title { get; init; } = "";
    public JobState State { get; internal set; } = JobState.Running;
    public DateTime Started { get; } = DateTime.Now;
    public DateTime? Finished { get; internal set; }
    public string? Error { get; internal set; }
    /// <summary>What the job waits for, e.g. "steamguard".</summary>
    public string? InputPrompt { get; internal set; }
    public string LogPath { get; internal set; } = "";
    /// <summary>0-100 when the running step reports progress (SteamCMD downloads), else null.</summary>
    public double? Progress { get; set; }
    /// <summary>Short name of the current step, e.g. "steamcmd", "server", "mods".</summary>
    public string? Step { get; set; }
    /// <summary>"5 of 18" for jobs that go through a list (build, mods update); Total 0 = not counted.</summary>
    public int Index { get; set; }
    public int Total { get; set; }
    private readonly List<Steam.ModFailure> _failedMods = new();
    /// <summary>Mods a mods update could not bring in.</summary>
    public List<Steam.ModFailure> FailedMods { get { lock (_lock) return _failedMods.ToList(); } }
    public void AddFailedMod(Steam.ModFailure f) { lock (_lock) _failedMods.Add(f); }

    private static readonly System.Text.RegularExpressions.Regex ProgressRx =
        new(@"progress:\s*(\d+(?:\.\d+)?)", System.Text.RegularExpressions.RegexOptions.Compiled);

    public int LineCount { get { lock (_lock) return _lines.Count; } }
    public List<string> Lines(int from = 0) { lock (_lock) return _lines.Skip(Math.Max(0, from)).ToList(); }

    public void Log(string line)
    {
        line = line.TrimEnd('\r', '\n');
        var pm = ProgressRx.Match(line);
        if (pm.Success && double.TryParse(pm.Groups[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var pr)) Progress = Math.Clamp(pr, 0, 100);
        else if (line.Contains("fully installed") || line.Contains("Success. Downloaded item")) Progress = 100;
        lock (_lock)
        {
            _lines.Add(line);
            if (_lines.Count > 5000) _lines.RemoveRange(0, 1000);
        }
        try { File.AppendAllText(LogPath, line + Environment.NewLine); } catch { }
    }

    /// <summary>Sends a line to the running process (Steam Guard code etc.).</summary>
    public bool SendInput(string text)
    {
        var p = _proc;
        if (p is null || State != JobState.WaitingInput) return false;
        try
        {
            p.StandardInput.WriteLine(text);
            p.StandardInput.Flush();
            InputPrompt = null; State = JobState.Running;
            Log("> ******");
            return true;
        }
        catch { return false; }
    }

    public void Cancel()
    {
        Cts.Cancel();
        try { _proc?.Kill(true); } catch { }
    }

    /// <summary>
    /// Runs a process and streams its output into the job log. Output is read in raw chunks, so prompts that
    /// don't end with a newline (SteamCMD's "Steam Guard code:") are seen immediately.
    /// </summary>
    public async Task<int> RunProcessAsync(string exe, IEnumerable<string> args, string? workDir = null,
        Func<string, string?>? promptDetector = null, IEnumerable<string>? hideArgs = null)
    {
        var psi = new ProcessStartInfo(exe)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
            WorkingDirectory = workDir ?? Path.GetDirectoryName(exe) ?? Environment.CurrentDirectory,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        var argList = args.ToList();
        foreach (var a in argList) psi.ArgumentList.Add(a);
        var hidden = new HashSet<string>(hideArgs ?? Array.Empty<string>());
        Log("$ " + Path.GetFileName(exe) + " " + string.Join(' ', argList.Select(a => hidden.Contains(a) ? "***" : a.Contains(' ') ? $"\"{a}\"" : a)));

        using var p = Process.Start(psi) ?? throw new InvalidOperationException("Process did not start: " + exe);
        _proc = p;
        async Task Pump(StreamReader r)
        {
            var buf = new char[4096];
            var pending = new StringBuilder();
            int n;
            while ((n = await r.ReadAsync(buf, 0, buf.Length)) > 0)
            {
                pending.Append(buf, 0, n);
                var s = pending.ToString();
                int nl;
                while ((nl = s.IndexOfAny(new[] { '\n', '\r' })) >= 0)
                {
                    var line = s[..nl];
                    if (line.Length > 0) Log(line);
                    s = s[(nl + 1)..];
                }
                pending.Clear().Append(s);
                if (s.Length > 0 && promptDetector?.Invoke(s) is { } prompt)
                {
                    Log(s); pending.Clear();
                    if (prompt == AbortPrompt) { try { p.Kill(true); } catch { } continue; }
                    InputPrompt = prompt; State = JobState.WaitingInput;
                }
            }
            if (pending.Length > 0) Log(pending.ToString());
        }
        var t1 = Pump(p.StandardOutput);
        var t2 = Pump(p.StandardError);
        try { await p.WaitForExitAsync(Cts.Token); }
        catch (OperationCanceledException) { try { p.Kill(true); } catch { } throw; }
        await Task.WhenAll(t1, t2);
        _proc = null;
        if (State == JobState.WaitingInput) { State = JobState.Running; InputPrompt = null; }
        Log($"(exit code {p.ExitCode})");
        return p.ExitCode;
    }
}

/// <summary>Runs jobs one at a time per server and keeps the recent ones for the panel.</summary>
public sealed class JobRunner
{
    private readonly object _lock = new();
    private readonly List<Job> _jobs = new();
    private readonly string _dir;
    private readonly Server.WardenLog _log;

    public JobRunner(string stateDir, Server.WardenLog log)
    {
        _dir = Path.Combine(stateDir, "jobs");
        Directory.CreateDirectory(_dir);
        _log = log;
        foreach (var f in new DirectoryInfo(_dir).GetFiles("*.log").OrderByDescending(f => f.LastWriteTime).Skip(50)) try { f.Delete(); } catch { }
    }

    public Job? Current { get { lock (_lock) return _jobs.FirstOrDefault(j => j.State is JobState.Running or JobState.WaitingInput); } }
    public List<Job> Recent { get { lock (_lock) return _jobs.AsEnumerable().Reverse().Take(30).ToList(); } }
    public Job? Find(string id) { lock (_lock) return _jobs.FirstOrDefault(j => j.Id == id); }

    public Job Start(string kind, string title, Func<Job, Task> work)
    {
        Job job;
        lock (_lock)
        {
            if (Current != null) throw new Server.WardenException("jobBusy");
            job = new Job { Kind = kind, Title = title };
            job.LogPath = Path.Combine(_dir, $"{job.Id}-{kind}.log");
            _jobs.Add(job);
            if (_jobs.Count > 60) _jobs.RemoveRange(0, _jobs.Count - 60);
        }
        _log.Info($"Job started: {title}");
        _ = Task.Run(async () =>
        {
            try
            {
                await work(job);
                job.State = JobState.Done;
                _log.Ok($"Job finished: {title}");
            }
            catch (OperationCanceledException)
            {
                job.State = JobState.Cancelled; job.Log("Cancelled.");
                _log.Warn($"Job cancelled: {title}");
            }
            catch (Exception ex)
            {
                job.State = JobState.Failed; job.Error = ex is Server.WardenException we ? we.Key : ex.Message;
                job.Log("ERROR: " + ex.Message);
                _log.Error($"Job failed: {title}: {ex.Message}");
            }
            finally { job.Finished = DateTime.Now; job.InputPrompt = null; }
        });
        return job;
    }

    /// <summary>Old job logs from disk (survive restarts of Warden).</summary>
    public List<(string Name, DateTime Time, long Size)> History() =>
        new DirectoryInfo(_dir).GetFiles("*.log").OrderByDescending(f => f.LastWriteTime).Take(30).Select(f => (f.Name, f.LastWriteTime, f.Length)).ToList();

    public string HistoryPath(string name)
    {
        var p = Path.GetFullPath(Path.Combine(_dir, Path.GetFileName(name)));
        if (!File.Exists(p)) throw new Server.WardenException("notFound");
        return p;
    }
}
