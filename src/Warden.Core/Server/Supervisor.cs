using System.Diagnostics;
using System.Threading.Channels;
using Warden.Core.Rcon;

namespace Warden.Core.Server;

public enum ServerState { Stopped, Starting, Running, Stopping, Restarting, CrashLoop }

/// <summary>
/// Keeps the DayZ server alive: start/stop/restart on request, restart after crashes,
/// scheduled restarts with in-game warnings and a kick, timed backups.
/// All process changes happen on one loop, so requests never race each other.
/// If Warden itself exits, the server keeps running and is re-attached on the next start.
/// </summary>
public sealed class Supervisor : IAsyncDisposable
{
    private enum Cmd { Start, Stop, Restart, Kill, Replan }

    private readonly ServerContext _ctx;
    private readonly Channel<Cmd> _cmds = Channel.CreateUnbounded<Cmd>();
    private readonly CancellationTokenSource _cts = new();
    private Task? _loop;

    private Process? _proc;
    private DateTime _started;
    private RestartPlan? _plan;
    private bool _desired;
    private DateTime _nextStartAt = DateTime.MinValue;
    private int _quickCrashes;
    private bool _backupOnNextStart;
    private DateTime _lastTimedBackup = DateTime.Now;
    private bool _rconWarned;

    public ServerState State { get; private set; } = ServerState.Stopped;
    public Process? Process => _proc;
    public DateTime? NextRestart => _proc != null ? _plan?.Next : null;
    public bool Desired => _desired;
    public DateTime? Started => _proc != null ? _started : null;
    public string? RunningMode { get; private set; }

    /// <summary>Raised when the server dies unexpectedly.</summary>
    public event Action? Crashed;

    public Supervisor(ServerContext ctx) { _ctx = ctx; }

    public void Begin()
    {
        var p = ServerProcess.FindRunning(_ctx);
        if (p != null)
        {
            _proc = p; _desired = true; State = ServerState.Running;
            var rm = Path.Combine(_ctx.StateDir, "running-mode.txt");
            RunningMode = File.Exists(rm) ? File.ReadAllText(rm).Trim() : _ctx.Profile.Mode;
            try { _started = p.StartTime; } catch { _started = DateTime.Now; }
            _plan = new RestartPlan(_ctx.Profile.Restart, _started, DateTime.Now);
            _ctx.Log.Info($"Attached to the running server (pid {p.Id}).");
        }
        _loop = Task.Run(() => LoopAsync(_cts.Token));
    }

    public void RequestStart() { _backupOnNextStart = _ctx.Profile.Backups.OnStart; _quickCrashes = 0; _cmds.Writer.TryWrite(Cmd.Start); }
    public void RequestStop() => _cmds.Writer.TryWrite(Cmd.Stop);
    public void RequestRestart() { _ctx.Log.Info("Restart requested."); _cmds.Writer.TryWrite(Cmd.Restart); }
    public void RequestKill() => _cmds.Writer.TryWrite(Cmd.Kill);
    /// <summary>Restart settings changed: rebuild the plan for the running server.</summary>
    public void ScheduleChanged() => _cmds.Writer.TryWrite(Cmd.Replan);

    private async Task LoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                while (_cmds.Reader.TryRead(out var cmd)) await HandleAsync(cmd);
                await TickAsync();
            }
            catch (Exception ex) { _ctx.Log.Error("Supervisor: " + ex.Message); }
            try
            {
                using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
                wait.CancelAfter(1000);
                await _cmds.Reader.WaitToReadAsync(wait.Token);
            }
            catch (OperationCanceledException) { }
        }
    }

    private async Task HandleAsync(Cmd cmd)
    {
        switch (cmd)
        {
            case Cmd.Start:
                _desired = true; _nextStartAt = DateTime.MinValue;
                if (State == ServerState.CrashLoop) State = ServerState.Stopped;
                break;
            case Cmd.Stop:
                _desired = false;
                if (_proc != null) await StopProcessAsync(ServerState.Stopping);
                State = ServerState.Stopped;
                _ctx.Log.Ok("Stopped.");
                break;
            case Cmd.Restart:
                if (_proc != null) await StopProcessAsync(ServerState.Restarting);
                _desired = true; _nextStartAt = DateTime.MinValue; _quickCrashes = 0;
                break;
            case Cmd.Replan:
                if (_proc != null)
                {
                    _plan = new RestartPlan(_ctx.Profile.Restart, _started, DateTime.Now);
                    _ctx.Log.Info(_plan.Next != null ? $"Next scheduled restart: {_plan.Next:yyyy-MM-dd HH:mm}" : "No scheduled restarts.");
                }
                break;
            case Cmd.Kill:
                _desired = false;
                if (_proc != null)
                {
                    try { _proc.Kill(); _proc.WaitForExit(5000); } catch { }
                    _ctx.Log.Warn("Server process killed.");
                    Forget();
                }
                State = ServerState.Stopped;
                break;
        }
    }

    private async Task TickAsync()
    {
        if (_proc != null)
        {
            bool exited; try { exited = _proc.HasExited; } catch { exited = true; }
            if (exited) OnUnexpectedExit();
        }

        if (_desired && _proc == null && State != ServerState.CrashLoop && DateTime.Now >= _nextStartAt)
            StartProcess();

        if (_proc != null && State == ServerState.Running)
        {
            if (_plan != null)
            {
                var (action, minutes) = _plan.Step(DateTime.Now);
                switch (action)
                {
                    case RestartPlan.Action.Warn:
                        await TryRconAsync(() => SayAsync(_plan.Config.Message.Replace("{m}", minutes.ToString())));
                        break;
                    case RestartPlan.Action.Kick:
                        await TryRconAsync(async () => { await SayAsync(_plan.Config.KickMessage); await Task.Delay(3000); await KickAllAsync(_plan.Config.KickMessage); });
                        break;
                    case RestartPlan.Action.Restart:
                        _ctx.Log.Info($"Scheduled restart ({_plan.Next:HH:mm}).");
                        await StopProcessAsync(ServerState.Restarting);
                        _nextStartAt = DateTime.MinValue;
                        return;
                }
            }
            var every = _ctx.Profile.Backups.EveryHours;
            if (every > 0 && (DateTime.Now - _lastTimedBackup).TotalHours >= every)
            {
                _lastTimedBackup = DateTime.Now;
                try { Backups.Create(_ctx, "auto-timer", serverRunning: true); } catch (Exception ex) { _ctx.Log.Warn("Auto backup failed: " + ex.Message); }
            }
        }
    }

    private void StartProcess()
    {
        State = ServerState.Starting;
        try
        {
            if (_backupOnNextStart)
            {
                _backupOnNextStart = false;
                try { Backups.Create(_ctx, "auto-start"); } catch (Exception ex) { _ctx.Log.Warn("Auto backup failed: " + ex.Message); }
            }
            try { RconSetup.WriteBeConfig(_ctx.BattlEyeDir, _ctx.Profile.Restart.RconPort, RconSetup.Password(_ctx.StateDir)); }
            catch (Exception ex) { _ctx.Log.Warn("BattlEye RCon config not written: " + ex.Message); }
            var args = ServerFiles.BuildArgs(_ctx);
            _ctx.Log.Info("Mode: " + _ctx.Profile.Mode);
            _ctx.Log.Info($"Launch: {_ctx.Profile.Executable} {ServerFiles.JoinArgs(args)}");
            _proc = ServerProcess.Start(_ctx, args);
            RunningMode = _ctx.Profile.Mode;
            _started = DateTime.Now;
            _lastTimedBackup = DateTime.Now;
            _rconWarned = false;
            State = ServerState.Running;
            _ctx.Log.Ok($"Server started (pid {_proc.Id}).");
            _plan = new RestartPlan(_ctx.Profile.Restart, _started, DateTime.Now);
            if (_plan.Next != null)
            {
                _ctx.Log.Info($"Next scheduled restart: {_plan.Next:yyyy-MM-dd HH:mm}");
                if (_ctx.Profile.Mode == "dev") _ctx.Log.Warn("Dev mode: BattlEye is off, so in-game restart warnings and the kick are skipped.");
            }
        }
        catch (Exception ex)
        {
            _ctx.Log.Error("Server start failed: " + ex.Message);
            _desired = false;
            State = ServerState.Stopped;
            Forget();
        }
    }

    private void OnUnexpectedExit()
    {
        int? code = null; try { code = _proc!.ExitCode; } catch { }
        var uptime = (DateTime.Now - _started).TotalSeconds;
        Forget();
        if (!_desired) { State = ServerState.Stopped; return; }
        _ctx.Log.Warn($"Server exited unexpectedly (code {code}) after {uptime:0} s.");
        try { Crashed?.Invoke(); } catch { }
        _quickCrashes = uptime < 90 ? _quickCrashes + 1 : 0;
        if (_quickCrashes >= Math.Max(1, _ctx.Profile.MaxQuickCrashes))
        {
            _ctx.Log.Error($"Server crashed {_quickCrashes} times in a row right after start - giving up. Check the script and RPT logs.");
            _desired = false;
            State = ServerState.CrashLoop;
            return;
        }
        var delay = Math.Max(0, _ctx.Profile.CrashRestartDelaySec);
        _ctx.Log.Info($"Restarting in {delay} s...");
        _nextStartAt = DateTime.Now.AddSeconds(delay);
        State = ServerState.Restarting;
    }

    private async Task StopProcessAsync(ServerState during)
    {
        if (_proc is null) return;
        State = during;
        _ctx.Log.Info($"Stopping server (pid {_proc.Id}), waiting up to {_ctx.Profile.StopTimeoutSec} s for a clean shutdown...");
        await ServerProcess.StopGracefulAsync(_ctx, _proc, TimeSpan.FromSeconds(Math.Max(5, _ctx.Profile.StopTimeoutSec)));
        Forget();
        State = during == ServerState.Restarting ? ServerState.Restarting : ServerState.Stopped;
    }

    private void Forget()
    {
        _proc = null; _plan = null;
        ServerProcess.ForgetPid(_ctx);
    }

    // ---------------------------------------------------------------- RCon helpers

    public BattlEyeRcon Rcon() => new("127.0.0.1", _ctx.Profile.Restart.RconPort, RconSetup.Password(_ctx.StateDir));

    public async Task SayAsync(string text)
    {
        await Rcon().RunAsync(new[] { "say -1 " + text });
        _ctx.Log.Info("In-game message: " + text);
    }

    public async Task<int> KickAllAsync(string reason)
    {
        var rc = Rcon();
        var res = await rc.RunAsync(new[] { "#lock", "players" });
        var players = BattlEyeRcon.ParsePlayers(res[1]);
        if (players.Count > 0) await rc.RunAsync(players.Select(p => $"kick {p.Id} {reason}"));
        _ctx.Log.Info($"Server locked, kicked {players.Count} player(s) before restart.");
        return players.Count;
    }

    private async Task TryRconAsync(Func<Task> action)
    {
        if (_ctx.Profile.Mode == "dev") return;
        try { await action(); }
        catch (Exception ex)
        {
            if (!_rconWarned) { _rconWarned = true; _ctx.Log.Warn("RCon: " + ex.Message); }
        }
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        if (_loop != null) { try { await _loop; } catch { } }
        _cts.Dispose();
    }
}
