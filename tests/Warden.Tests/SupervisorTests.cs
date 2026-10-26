using Warden.Core.Jobs;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Tests;

public class SupervisorTests
{
    private static async Task Until(Func<bool> cond, int ms = 15000)
    {
        var end = DateTime.Now.AddMilliseconds(ms);
        while (!cond()) { if (DateTime.Now > end) throw new TimeoutException(); await Task.Delay(100); }
    }

    [Fact]
    public async Task Start_crash_restart_and_stop()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv(p => { p.CrashRestartDelaySec = 0; p.StopTimeoutSec = 6; p.Backups.OnStart = false; });
        env.FakeServer();
        await using var sup = new Supervisor(env.Ctx);
        sup.Begin();
        sup.RequestStart();
        await Until(() => sup.Process != null && sup.State == ServerState.Running);
        var first = sup.Process!.Id;

        sup.Process.Kill();   // crash
        await Until(() => sup.Process != null && sup.Process.Id != first);
        Assert.Contains("exited unexpectedly", File.ReadAllText(env.Ctx.Log.Path));

        sup.RequestStop();
        await Until(() => sup.State == ServerState.Stopped && sup.Process == null);
        Assert.Contains("Server stopped cleanly", File.ReadAllText(env.Ctx.Log.Path));
    }

    [Fact]
    public async Task Gives_up_after_quick_crashes()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv(p => { p.CrashRestartDelaySec = 0; p.MaxQuickCrashes = 2; p.Backups.OnStart = false; });
        env.FakeServer("exit 1");
        await using var sup = new Supervisor(env.Ctx);
        sup.Begin();
        sup.RequestStart();
        await Until(() => sup.State == ServerState.CrashLoop);
        Assert.False(sup.Desired);
    }

    [Fact]
    public async Task Reattaches_to_a_running_server()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv(p => p.Backups.OnStart = false);
        env.FakeServer();
        int pid;
        await using (var a = new Supervisor(env.Ctx))
        {
            a.Begin(); a.RequestStart();
            await Until(() => a.Process != null);
            pid = a.Process!.Id;
        }   // Warden "closes": the server keeps running
        await using var b = new Supervisor(env.Ctx);
        b.Begin();
        Assert.Equal(pid, b.Process?.Id);
        b.RequestKill();
        await Until(() => b.Process == null);
    }
}

public class JobTests
{
    [Fact]
    public async Task Job_asks_for_input_and_continues()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv();
        var script = Path.Combine(env.Root, "steamcmd.sh");
        File.WriteAllText(script, "#!/bin/bash\necho start\nprintf 'Steam Guard code:'\nread c\necho got-$c\n");
        File.SetUnixFileMode(script, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        var runner = new JobRunner(env.Ctx.StateDir, env.Ctx.Log);
        var job = runner.Start("updateServer", "test", async j => { var c = await j.RunProcessAsync(script, Array.Empty<string>(), promptDetector: SteamCmd.DetectPrompt); if (c != 0) throw new Exception("exit " + c); });
        var end = DateTime.Now.AddSeconds(10);
        while (job.State != JobState.WaitingInput) { Assert.True(DateTime.Now < end); await Task.Delay(50); }
        Assert.Equal("steamguard", job.InputPrompt);
        Assert.Throws<WardenException>(() => runner.Start("other", "busy", _ => Task.CompletedTask));
        Assert.True(job.SendInput("XYZ12"));
        while (job.State == JobState.Running || job.State == JobState.WaitingInput) { Assert.True(DateTime.Now < end); await Task.Delay(50); }
        Assert.Equal(JobState.Done, job.State);
        Assert.Contains("got-XYZ12", job.Lines());
        Assert.DoesNotContain(job.Lines(), l => l.Contains("XYZ12") && l.StartsWith(">"));
    }
}
