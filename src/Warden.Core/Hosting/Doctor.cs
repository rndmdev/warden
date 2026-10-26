using System.Net;
using System.Net.Sockets;
using Warden.Core.Config;
using Warden.Core.Dev;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Hosting;

/// <summary>Health check: paths, tools, mods, keys, ports. Writes [OK]/[WARN]/[FAIL] lines.</summary>
public static class Doctor
{
    public static (int Fails, int Warns) Run(ServerContext ctx, bool serverRunning, Action<string> log)
    {
        int fails = 0, warns = 0;
        void Ok(string m) => log("[OK]   " + m);
        void Warn(string m) { warns++; log("[WARN] " + m); }
        void Fail(string m) { fails++; log("[FAIL] " + m); }
        var p = ctx.Profile;

        if (!Directory.Exists(ctx.ServerDir)) Fail("Server folder not found: " + ctx.ServerDir);
        else if (!File.Exists(ctx.ExePath)) Fail("Server exe not found: " + ctx.ExePath);
        else Ok("Server: " + ctx.ExePath);

        if (Directory.Exists(ctx.MissionDir)) Ok("Mission: " + ctx.Template);
        else Fail($"Mission folder not found: {ctx.MissionDir} (template = {ctx.Template})");

        try { SteamCmd.Exe(ctx); Ok("SteamCMD: " + p.Steam.SteamCmdPath); }
        catch (WardenException ex) { Warn(ex.Message + " - server and mod updates are unavailable."); }
        if (string.IsNullOrWhiteSpace(p.Steam.User) || p.Steam.User == "anonymous")
        {
            if (p.Mods.Any(m => m.Kind != ModKind.Project)) Warn("Steam login is anonymous: SteamCMD cannot download Workshop mods without an account that owns DayZ.");
        }
        else Ok("Steam login: " + p.Steam.User);

        foreach (var m in p.Mods.Where(m => m.Enabled))
        {
            if (m.Kind == ModKind.Project)
            {
                if (string.IsNullOrEmpty(m.Source) || !File.Exists(Path.Combine(m.Source, "config.cpp"))) Fail($"{m.Name}: config.cpp not found in {m.Source}");
                else if (!ServerFiles.ProjectModBuilt(ctx, m)) Warn($"{m.Name}: not built yet (skipped on start).");
                else Ok($"{m.Name}: built");
                continue;
            }
            var dir = ctx.ModDir(m.Name);
            if (!Directory.Exists(Path.Combine(dir, "addons"))) { Fail($"{m.Name}: not installed ({dir}). Run 'Update mods'."); continue; }
            var keys = ModManager.Keys(dir).Select(Path.GetFileName).ToList();
            var missing = keys.Where(k => !File.Exists(Path.Combine(ctx.KeysDir, k!))).ToList();
            if (missing.Count > 0) Warn($"{m.Name}: key(s) not in server keys: {string.Join(", ", missing)}");
            else if (keys.Count == 0) Warn($"{m.Name}: no .bikey in the mod - clients will be kicked with verifySignatures=2.");
            else Ok($"{m.Name}: installed, keys present");
        }

        if (p.Mods.Any(m => m.Kind == ModKind.Project && m.Enabled))
        {
            if (SteamLocator.DayZToolsDir(ctx) is { } tools) Ok("DayZ Tools: " + tools); else Warn("DayZ Tools not found - project mods cannot be built.");
            if (File.Exists(DevTools.PrivateKey(ctx))) Ok("Signing key: " + DevTools.PrivateKey(ctx)); else Warn("No signing key yet - it is created on the first build.");
        }

        var eff = DayZ.ServerCfg.Effective(p.Settings);
        if (string.IsNullOrEmpty(eff.GetValueOrDefault("passwordAdmin"))) Warn("Admin password is empty.");
        if (p.Mode == "dev") Warn("Dev mode is on: BattlEye and signature checks are off; restart warnings via RCon do not work.");

        if (!serverRunning)
        {
            foreach (var port in new[] { p.Port, p.Port + 1, p.Restart.RconPort })
            {
                try { using var u = new UdpClient(new IPEndPoint(IPAddress.Any, port)); Ok($"UDP port {port} is free"); }
                catch (SocketException) { Warn($"UDP port {port} is busy - another server running?"); }
            }
        }

        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(ctx.ServerDir));
            var free = new DriveInfo(root!).AvailableFreeSpace;
            if (free < 5L * 1024 * 1024 * 1024) Warn($"Low disk space: {free / 1073741824.0:0.0} GB free"); else Ok($"Disk: {free / 1073741824.0:0.0} GB free");
        }
        catch { }

        log(fails == 0 && warns == 0 ? "All good." : $"{fails} problem(s), {warns} warning(s).");
        return (fails, warns);
    }
}
