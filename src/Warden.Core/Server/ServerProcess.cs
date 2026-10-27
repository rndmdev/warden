using System.Diagnostics;

namespace Warden.Core.Server;

/// <summary>Finding, starting, stopping and measuring the DayZ server process.</summary>
public static class ServerProcess
{
    private static string PidFile(ServerContext ctx) => Path.Combine(ctx.StateDir, "server.pid");

    public static Process? FindRunning(ServerContext ctx)
    {
        var name = Path.GetFileNameWithoutExtension(ctx.Profile.Executable);
        try
        {
            if (File.Exists(PidFile(ctx)) && int.TryParse(File.ReadAllText(PidFile(ctx)).Trim(), out var pid))
            {
                var p = TryGet(pid);
                if (p != null && !p.HasExited && SameName(p, name)) return p;
            }
        }
        catch { }
        foreach (var p in Process.GetProcessesByName(name))
        {
            try { if (string.Equals(Path.GetFullPath(p.MainModule?.FileName ?? ""), Path.GetFullPath(ctx.ExePath), StringComparison.OrdinalIgnoreCase)) return p; }
            catch { }
        }
        return null;
    }

    private static Process? TryGet(int pid) { try { return Process.GetProcessById(pid); } catch { return null; } }
    private static bool SameName(Process p, string name) { try { return string.Equals(p.ProcessName, name, StringComparison.OrdinalIgnoreCase); } catch { return false; } }

    public static Process Start(ServerContext ctx, List<string> args)
    {
        if (!File.Exists(ctx.ExePath)) throw new FileNotFoundException("Server executable not found", ctx.ExePath);
        var psi = new ProcessStartInfo(ctx.ExePath, ServerFiles.JoinArgs(args))
        {
            WorkingDirectory = ctx.ServerDir,
            UseShellExecute = false,
        };
        var p = Process.Start(psi) ?? throw new InvalidOperationException("Process.Start returned null");
        File.WriteAllText(PidFile(ctx), p.Id.ToString());
        File.WriteAllText(Path.Combine(ctx.StateDir, "running-mode.txt"), ctx.Profile.Mode);
        ServerWindow.ApplyAfterStart(p.Id, ctx.Profile.ConsoleWindow, ctx.Log);
        return p;
    }

    public static void ForgetPid(ServerContext ctx) { try { File.Delete(PidFile(ctx)); } catch { } }

    /// <summary>Asks the server to close (saves the world), kills it after the timeout.</summary>
    public static async Task<bool> StopGracefulAsync(ServerContext ctx, Process p, TimeSpan timeout)
    {
        bool asked = false;
        try
        {
            if (OperatingSystem.IsWindows())
            {
                // a hidden console window is not the "main window": show it minimized, then ask it to close
                ServerWindow.PrepareClose(p.Id);
                p.Refresh();
                asked = p.CloseMainWindow() || ServerWindow.PostClose(p.Id);
            }
            else
            {
                using var k = Process.Start(new ProcessStartInfo("kill", $"-INT {p.Id}") { UseShellExecute = false });
                k?.WaitForExit(2000);
                asked = true;
            }
        }
        catch { }
        if (!asked) ctx.Log.Warn("Could not ask the server window to close.");
        if (asked && !OperatingSystem.IsWindows())
        {
            // SIGINT first; if it is ignored (e.g. started from a non-interactive shell), SIGTERM at half time
            using var half = new CancellationTokenSource(timeout / 2);
            try { await p.WaitForExitAsync(half.Token); ctx.Log.Ok("Server stopped cleanly."); return true; }
            catch (OperationCanceledException) { }
            try { using var k = Process.Start(new ProcessStartInfo("kill", $"-TERM {p.Id}") { UseShellExecute = false }); k?.WaitForExit(2000); } catch { }
            timeout /= 2;
        }
        using var cts = new CancellationTokenSource(timeout);
        try { if (asked) { await p.WaitForExitAsync(cts.Token); ctx.Log.Ok("Server stopped cleanly."); return true; } }
        catch (OperationCanceledException) { }
        ctx.Log.Warn("Server did not exit in time - killing it.");
        try { p.Kill(); p.WaitForExit(10000); } catch { }
        return false;
    }
}

/// <summary>CPU/RAM/uptime of the server process.</summary>
public sealed class ProcessMetrics
{
    private int _pid;
    private DateTime _at;
    private TimeSpan _cpu;

    public sealed record Sample(int Pid, long RamMB, double? Cpu, int? UptimeSec, int? Threads);

    public Sample? Read(Process? p)
    {
        if (p is null) { _pid = 0; return null; }
        try
        {
            p.Refresh();
            if (p.HasExited) { _pid = 0; return null; }
            double? cpu = null;
            var now = DateTime.UtcNow;
            TimeSpan total;
            try { total = p.TotalProcessorTime; } catch { total = TimeSpan.Zero; }
            if (_pid == p.Id)
            {
                var dt = (now - _at).TotalMilliseconds;
                if (dt > 0) cpu = Math.Round((total - _cpu).TotalMilliseconds / dt / Environment.ProcessorCount * 100, 1);
            }
            _pid = p.Id; _at = now; _cpu = total;
            int? up = null; try { up = (int)(DateTime.Now - p.StartTime).TotalSeconds; } catch { }
            int? th = null; try { th = p.Threads.Count; } catch { }
            return new Sample(p.Id, p.WorkingSet64 / (1024 * 1024), cpu, up, th);
        }
        catch { return null; }
    }
}
