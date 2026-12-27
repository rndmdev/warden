using Warden.Core.Bridge;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Roster;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Hosting;

/// <summary>
/// Everything that runs for one server: supervisor, jobs, stats sampling, players and the periodic mod update check.
/// The panel only reads from here and posts commands.
/// </summary>
public sealed class ServerHost : IAsyncDisposable
{
    public ServerContext Ctx { get; }
    public Supervisor Supervisor { get; }
    public JobRunner Jobs { get; }
    public Stats Stats { get; }
    public Workshop Workshop { get; }
    public PlayersService Roster { get; }
    public BridgeService Bridge { get; }
    public PlayerInspectorService Inspector { get; }
    public BaseScannerService Bases { get; }
    public AntiCheatService AntiCheat { get; }
    public SelfUpdater Updater { get; }

    private readonly string _appVersion;
    private readonly ProcessMetrics _metrics = new();
    private readonly CancellationTokenSource _cts = new();
    private Task? _loop;
    private DateTime _lastModCheck = DateTime.MinValue;
    private DateTime _sizesAt = DateTime.MinValue;
    private object? _sizes;
    private DateTime _versionsAt = DateTime.MinValue;
    private object? _versions;

    public ProcessMetrics.Sample? Metrics { get; private set; }
    public List<PlayerInfo> Online { get; private set; } = new();
    public List<PlayerEvent> PlayerEvents { get; private set; } = new();

    /// <summary>Raised for things worth a tray balloon: (key, level).</summary>
    public event Action<string, LogLevel>? Notice;

    public ServerHost(ConfigStore store, string id, Workshop? workshop = null, string appVersion = "0.0.0")
    {
        _appVersion = appVersion;
        Ctx = new ServerContext(store, id);
        Supervisor = new Supervisor(Ctx);
        Jobs = new JobRunner(Ctx.StateDir, Ctx.Log);
        Stats = new Stats(Ctx.StateDir);
        Roster = new PlayersService(Ctx, Supervisor);
        Bridge = new BridgeService(Ctx);
        AntiCheat = new AntiCheatService(Ctx, Roster, Bridge);
        Inspector = new PlayerInspectorService(Ctx, Roster, Bridge, AntiCheat.Store);
        Bases = new BaseScannerService(Ctx, Roster, Bridge);
        Updater = new SelfUpdater(Ctx.StateDir, appVersion, Ctx.Log);
        Workshop = workshop ?? new Workshop();
        Supervisor.Crashed += () => Notice?.Invoke("crashed", LogLevel.Warn);
        var last = ModManager.LastCheck(Ctx);
        if (last != null) _lastModCheck = last.Checked;
    }

    public void Begin()
    {
        Supervisor.Begin();
        RemountWorkDrive();
        _loop = Task.Run(() => LoopAsync(_cts.Token));
    }

    /// <summary>The work drive was mounted from Warden before: subst drives are gone after a reboot, so mount it again.</summary>
    private void RemountWorkDrive()
    {
        try
        {
            if (!OperatingSystem.IsWindows() || !Ctx.Profile.Dev.KeepWorkDrive) return;
            var tools = SteamLocator.DayZToolsDir(Ctx);
            if (tools is null) return;
            var s = Dev.WorkDrive.Read(tools);
            if (s.WorkDir is null || !Directory.Exists(s.WorkDir) || Dev.WorkDrive.MountedTo(s.Letter) != null) return;
            Jobs.Start("workdrive", "workdrive", j => Dev.WorkDrive.MountAsync(j, Ctx, s.WorkDir, s.Letter));
        }
        catch (Exception ex) { Ctx.Log.Warn("Work drive not mounted: " + ex.Message); }
    }

    public bool ServerRunning => Supervisor.Process != null;

    private async Task LoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Roster.PollAsync(); } catch (Exception ex) { Ctx.Log.Warn("Players: " + ex.Message); }
            try { Sample(); } catch (Exception ex) { Ctx.Log.Error("Sampler: " + ex.Message); }
            try { await AutoModCheckAsync(ct); } catch (Exception ex) { Ctx.Log.Warn("Mod update check failed: " + ex.Message); _lastModCheck = DateTime.Now; }
            if (_appVersion != "0.0.0")
                try { await Updater.CheckAsync(ct, force: false); } catch { }
            try { await Task.Delay(5000, ct); } catch (OperationCanceledException) { }
        }
        Stats.Flush();
        Roster.Book.Flush();
    }

    public void Sample()
    {
        Metrics = _metrics.Read(Supervisor.Process);
        if (Metrics != null)
        {
            var since = DateTime.Now.AddSeconds(-(Metrics.UptimeSec ?? 0) - 120);
            try { (Online, PlayerEvents) = Players.Read(Ctx, since); } catch { }
            // BattlEye knows exactly who is on; the ADM log is the fallback (dev mode, RCon not up yet)
            if (Roster.RconState == "ok")
                Online = Roster.Online.Select(p => new PlayerInfo(p.Name, p.Guid,
                    (BeText.IsGuid(p.Guid) ? Roster.Book.Get(p.Guid)?.Open?.Start : null)?.ToString("HH:mm:ss") ?? "")).ToList();
        }
        else { Online = new(); PlayerEvents = new(); }
        Stats.Add(new StatSample(DateTimeOffset.Now.ToUnixTimeMilliseconds(), Metrics?.Cpu, Metrics?.RamMB, Metrics != null ? Online.Count : null));
    }

    private async Task AutoModCheckAsync(CancellationToken ct)
    {
        var hrs = Ctx.Profile.ModsCheckHours;
        if (hrs <= 0 || (DateTime.Now - _lastModCheck).TotalHours < hrs) return;
        if (!Ctx.Profile.Mods.Any(m => m.Kind != ModKind.Project && !string.IsNullOrEmpty(m.WorkshopId))) { _lastModCheck = DateTime.Now; return; }
        _lastModCheck = DateTime.Now;
        var before = ModManager.LastCheck(Ctx)?.Updates.Select(u => u.Id).ToHashSet() ?? new();
        var res = await ModManager.CheckAsync(Ctx, Workshop, ct);
        if (res.Updates.Any(u => !before.Contains(u.Id))) Notice?.Invoke("modUpdates", LogLevel.Warn);
    }

    public object Sizes()
    {
        if (_sizes != null && (DateTime.Now - _sizesAt).TotalSeconds < 60) return _sizes;
        long Dir(string d) { try { return Directory.Exists(d) ? new DirectoryInfo(d).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) : 0; } catch { return 0; } }
        long storage = 0;
        if (Directory.Exists(Ctx.MissionDir)) foreach (var d in Directory.GetDirectories(Ctx.MissionDir, "storage_*")) storage += Dir(d);
        long? free = null;
        try { free = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(string.IsNullOrEmpty(Ctx.ServerDir) ? "." : Ctx.ServerDir))!).AvailableFreeSpace; } catch { }
        _sizes = new { storage, logs = Logs.List(Ctx).Sum(f => f.Size), backups = Dir(Ctx.BackupDir), diskFree = free };
        _sizesAt = DateTime.Now;
        return _sizes;
    }

    public void InvalidateSizes() => _sizes = null;

    /// <summary>Free space on the server's drive (bytes), cheap enough for the status poll.</summary>
    public long? DiskFree()
    {
        try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(string.IsNullOrEmpty(Ctx.ServerDir) ? "." : Ctx.ServerDir))!).AvailableFreeSpace; }
        catch { return null; }
    }

    public object? Versions()
    {
        if (_versions != null && (DateTime.Now - _versionsAt).TotalSeconds < 30) return _versions;
        try { _versions = Server.Versions.Info(Ctx); } catch { }
        _versionsAt = DateTime.Now;
        return _versions;
    }

    public void InvalidateVersions() => _versions = null;

    private (DateTime At, int? Value) _vanilla = (DateTime.MinValue, null);
    /// <summary>Vanilla changes not in the own mission (null = the server runs the vanilla mission). Cached for a minute.</summary>
    public int? VanillaChanges()
    {
        if ((DateTime.Now - _vanilla.At).TotalSeconds < 60) return _vanilla.Value;
        int? v;
        try { v = Loot.Missions.VanillaChanges(Ctx)?.Count; } catch { v = 0; }
        _vanilla = (DateTime.Now, v);
        return v;
    }
    public void InvalidateVanilla() { _vanilla = (DateTime.MinValue, null); _vanillaMore = (DateTime.MinValue, null); }

    private (DateTime At, Dictionary<string, int>? Value) _vanillaMore = (DateTime.MinValue, null);
    /// <summary>Vanilla changes for events, item contents and presets (null = vanilla mission). Cached for a minute.</summary>
    public Dictionary<string, int>? VanillaMore()
    {
        if ((DateTime.Now - _vanillaMore.At).TotalSeconds < 60) return _vanillaMore.Value;
        Dictionary<string, int>? v = null;
        if (!Loot.Missions.IsVanilla(Ctx.Template))
        {
            v = new();
            foreach (var k in Loot.VanillaMerge.Kinds)
                try { v[k] = Loot.VanillaMerge.Changes(Ctx, k)?.Count ?? 0; } catch { v[k] = 0; }
        }
        _vanillaMore = (DateTime.Now, v);
        return v;
    }

    private (DateTime At, int Value) _crashes = (DateTime.MinValue, 0);
    public int CrashesToday()
    {
        if ((DateTime.Now - _crashes.At).TotalSeconds < 30) return _crashes.Value;
        int v; try { v = ManagerEvents.Read(Ctx).Crashes; } catch { v = 0; }
        _crashes = (DateTime.Now, v);
        return v;
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        if (_loop != null) { try { await _loop; } catch { } }
        await Supervisor.DisposeAsync();
        await Roster.Chat.DisposeAsync();
        Stats.Flush();
    }
}
