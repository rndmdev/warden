using System.Diagnostics;
using Warden.Core.Config;
using Warden.Core.DayZ;
using Warden.Core.Jobs;
using Warden.Core.Server;

namespace Warden.Core.Dev;

/// <summary>
/// Running mods for development: Workbench with the project mods, the "full cycle" (build, restart, client) and a
/// script debugging session with DayZDiag_x64 (server + client, no BattlEye, file patching, its own world storage).
/// </summary>
public static class DevRun
{
    /// <summary>
    /// -mod list for Workbench / DayZDiag: Workshop mods first (dependencies such as CF), then the project mods.
    /// Projects come from the work drive (P:\Name) when they are there, so Workbench sees the same paths as the debugger.
    /// </summary>
    public static List<string> SourceMods(ServerContext ctx)
    {
        var list = ctx.Profile.Mods.Where(m => m.Enabled && m.Kind == ModKind.Workshop).Select(m => ctx.ModDir(m.Name)).Where(Directory.Exists).ToList();
        var tools = SteamLocator.DayZToolsDir(ctx);
        var s = tools != null ? WorkDrive.Read(tools) : null;
        var drive = s != null && WorkDrive.MountedTo(s.Letter) != null ? s.Letter + ":\\" : null;
        foreach (var m in ctx.Profile.Mods.Where(m => m.Enabled && m.Kind == ModKind.Project && !string.IsNullOrEmpty(m.Source)))
            list.Add(drive != null && s!.WorkDir != null && DevSetup.OnDrive(s.WorkDir, m) ? drive + m.Name.TrimStart('@') : m.Source!);
        return list;
    }

    /// <summary>Workbench from DayZ Tools with the mods loaded (-mod), so the Script Editor shows their scripts.</summary>
    public static Process Workbench(ServerContext ctx)
    {
        var tools = SteamLocator.DayZToolsDir(ctx) ?? throw new WardenException("dayzToolsMissing");
        var exe = Path.Combine(tools, "Bin", "Workbench", "WorkbenchApp.exe");
        if (!File.Exists(exe)) throw new WardenException("dayzToolsMissing", "Not found: " + exe);
        if (OperatingSystem.IsWindows() && !DevSetup.SteamRunning()) throw new WardenException("steamNotRunning");
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)! };
        var mods = SourceMods(ctx);
        if (mods.Count > 0) psi.ArgumentList.Add("-mod=" + string.Join(';', mods));
        ctx.Log.Info("Workbench: " + exe + (mods.Count > 0 ? " -mod=" + string.Join(';', mods) : ""));
        return Process.Start(psi)!;
    }

    // ------------------------------------------------------------ full cycle

    /// <summary>Build the project mods, (re)start the server, wait until the mission is loaded, start the client.</summary>
    public static async Task FullCycleAsync(Job job, ServerContext ctx, Supervisor sup)
    {
        job.Step = "build";
        await DevTools.BuildAsync(job, ctx);
        job.Step = "server";
        var since = DateTime.Now;
        if (sup.Process != null) { job.Log("Restarting the server..."); sup.RequestRestart(); }
        else { job.Log("Starting the server..."); sup.RequestStart(); }

        var deadline = DateTime.Now.AddMinutes(4);
        int? pid = null;
        while (DateTime.Now < deadline && !job.CancellationToken.IsCancellationRequested)
        {
            await Task.Delay(2000, job.CancellationToken);
            var p = sup.Process;
            if (sup.State == ServerState.CrashLoop) throw new WardenException("cycleCrashed", "The server crashes on start - see the server console.");
            if (p == null) continue;
            DateTime started; try { started = p.StartTime; } catch { started = DateTime.Now; }
            if (started < since.AddSeconds(-5)) continue;   // still the old process
            pid ??= p.Id;
            if (MissionLoaded(ctx, since)) { job.Log("The mission is loaded."); break; }
        }
        if (pid is null) throw new WardenException("cycleNoServer", "The server didn't start in 4 minutes.");
        job.Step = "client";
        DevTools.LaunchClient(ctx);
        job.Log("Client started.");
    }

    /// <summary>The server logs "Mission read" once the world is up (in the console log or the RPT).</summary>
    public static bool MissionLoaded(ServerContext ctx, DateTime since)
    {
        foreach (var f in new[] { ConsoleFeed.ConsoleLogPath(ctx), ConsoleFeed.NewestRpt(ctx) })
        {
            if (f is null || File.GetLastWriteTime(f) < since) continue;
            try { if (Logs.Tail(f, 256 * 1024).Contains("Mission read", StringComparison.OrdinalIgnoreCase)) return true; } catch { }
        }
        return false;
    }

    // ------------------------------------------------------------ script debugging with DayZDiag

    private static Process? _diagServer, _diagClient;
    private static bool Alive(Process? p) { try { return p != null && !p.HasExited; } catch { return false; } }
    public static (bool Server, bool Client) DiagState() => (Alive(_diagServer), Alive(_diagClient));

    public static string DiagProfiles(ServerContext ctx) => Path.Combine(ctx.ServerDir, "profiles_diag");
    public const int DiagInstance = 99;

    /// <summary>
    /// The server cfg for the debug server: the dev variant (no BattlEye, file patching) with signature checks off and
    /// its own instanceId, so the debug world (storage_99) never touches the real server's persistence.
    /// </summary>
    public static string WriteDiagConfig(ServerContext ctx)
    {
        var baseText = File.ReadAllText(ServerFiles.WriteConfig(ctx));
        var text = ServerCfg.MakeDiag(baseText, DiagInstance);
        var name = Path.GetFileNameWithoutExtension(ctx.Profile.ConfigFile) + ".diag.cfg";
        File.WriteAllText(Path.Combine(ctx.ServerDir, name), "// AUTO-GENERATED debug variant (DayZDiag: no BattlEye, no signature checks, file patching, storage_" + DiagInstance + ")\r\n" + text);
        return name;
    }

    public static async Task StartDiagAsync(Job job, ServerContext ctx, Supervisor sup, bool withClient)
    {
        if (sup.Process != null || sup.Desired) throw new WardenException("stopFirst");
        var game = SteamLocator.ClientDir(ctx) ?? throw new WardenException("clientMissing");
        var diag = Path.Combine(game, "DayZDiag_x64.exe");
        if (!File.Exists(diag)) throw new WardenException("diagMissing", "Not found: " + diag);
        StopDiag(ctx);

        // file patching: the game folder must show the mod sources under their prefix
        DevTools.Link(ctx, job.Log, false);
        var cfg = WriteDiagConfig(ctx);
        var profiles = DiagProfiles(ctx);
        Directory.CreateDirectory(profiles);
        var mods = ctx.Profile.Mods.Where(m => m.Enabled && m.Kind != ModKind.ServerOnly && !(m.Kind == ModKind.Project && m.ServerOnly))
            .Where(m => m.Kind != ModKind.Project || ServerFiles.ProjectModBuilt(ctx, m))
            .Select(m => ctx.ModDir(m.Name)).ToList();
        foreach (var m in ctx.Profile.Mods.Where(m => m.Enabled && m.Kind == ModKind.Project && !ServerFiles.ProjectModBuilt(ctx, m)))
            job.Log($"WARNING: {m.Name} is not built - build it first, the debugger needs the packed mod too.");
        var serverMods = ctx.Profile.Mods.Where(m => m.Enabled && (m.Kind == ModKind.ServerOnly || (m.Kind == ModKind.Project && m.ServerOnly && ServerFiles.ProjectModBuilt(ctx, m))))
            .Select(m => ctx.ModDir(m.Name)).ToList();

        var sa = new List<string>
        {
            "-server", "-config=" + Path.Combine(ctx.ServerDir, cfg), "-port=" + ctx.Profile.Port, "-profiles=" + profiles,
            "-mission=" + ctx.MissionDir, "-filePatching", "-dologs", "-adminlog", "-freezecheck",
        };
        if (mods.Count > 0) sa.Add("-mod=" + string.Join(';', mods));
        if (serverMods.Count > 0) sa.Add("-serverMod=" + string.Join(';', serverMods));
        var psi = new ProcessStartInfo(diag) { UseShellExecute = false, WorkingDirectory = game };
        foreach (var a in sa) psi.ArgumentList.Add(a);
        job.Log("Debug server: DayZDiag_x64.exe " + ServerFiles.JoinArgs(sa));
        _diagServer = Process.Start(psi);
        ctx.Log.Info("Debug server started (DayZDiag, storage_" + DiagInstance + ").");
        if (!withClient) return;

        // the client can only join once the server mission is up
        job.Log("Waiting for the debug server to load the mission...");
        var since = DateTime.Now.AddSeconds(-5);
        var deadline = DateTime.Now.AddMinutes(3);
        while (DateTime.Now < deadline && Alive(_diagServer) && !job.CancellationToken.IsCancellationRequested)
        {
            await Task.Delay(2000, job.CancellationToken);
            if (DiagMissionLoaded(profiles, since)) break;
        }
        if (!Alive(_diagServer)) throw new WardenException("diagCrashed", "The debug server closed - see its RPT in profiles_diag.");

        var ca = new List<string>
        {
            "-connect=127.0.0.1", "-port=" + ctx.Profile.Port, "-name=" + ctx.Profile.Dev.ClientName, "-filePatching",
            "-nosplash", "-noPause", "-noBenchmark", "-doLogs",
        };
        if (mods.Count > 0) ca.Add("-mod=" + string.Join(';', mods));
        var cpsi = new ProcessStartInfo(diag) { UseShellExecute = false, WorkingDirectory = game };
        foreach (var a in ca) cpsi.ArgumentList.Add(a);
        job.Log("Debug client: DayZDiag_x64.exe " + ServerFiles.JoinArgs(ca));
        _diagClient = Process.Start(cpsi);
        ctx.Log.Info("Debug client started.");
    }

    private static bool DiagMissionLoaded(string profiles, DateTime since)
    {
        try
        {
            foreach (var f in new DirectoryInfo(profiles).GetFiles("*.RPT").Where(f => f.LastWriteTime >= since))
                if (Logs.Tail(f.FullName, 256 * 1024).Contains("Mission read", StringComparison.OrdinalIgnoreCase)) return true;
        }
        catch { }
        return false;
    }

    public static void StopDiag(ServerContext ctx)
    {
        foreach (var p in new[] { _diagClient, _diagServer })
            if (Alive(p)) try { p!.Kill(); p.WaitForExit(5000); } catch { }
        if (_diagServer != null || _diagClient != null) ctx.Log.Info("Debug session stopped.");
        _diagServer = _diagClient = null;
    }
}
