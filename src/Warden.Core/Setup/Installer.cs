using Warden.Core.Config;
using Warden.Core.DayZ;
using Warden.Core.Hosting;
using Warden.Core.Jobs;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Setup;

public sealed record WizardMod(string Id, string Name, bool ServerOnly);

public sealed record NewServerRequest(
    string ServerDir,
    string SteamCmdDir,
    string SteamUser,
    string Hostname,
    int MaxPlayers,
    string Map,
    string Password,
    string PasswordAdmin,
    int Port,
    List<WizardMod> Mods);

/// <summary>New server from scratch: SteamCMD, DayZ server, settings, mods, health check.</summary>
public static class Installer
{
    public static readonly (string Template, string Name)[] Maps =
    {
        ("dayzOffline.chernarusplus", "Chernarus"),
        ("dayzOffline.enoch", "Livonia"),
        ("dayzOffline.sakhal", "Sakhal"),
    };

    public static void Validate(NewServerRequest r)
    {
        if (string.IsNullOrWhiteSpace(r.ServerDir) || !Path.IsPathRooted(r.ServerDir)) throw new WardenException("badFolder", "Server folder must be a full path.");
        if (string.IsNullOrWhiteSpace(r.SteamCmdDir) || !Path.IsPathRooted(r.SteamCmdDir)) throw new WardenException("badFolder", "SteamCMD folder must be a full path.");
        if (string.IsNullOrWhiteSpace(r.SteamUser) || r.SteamUser.Trim() == "anonymous") throw new WardenException("steamUserNeeded");
        if (string.IsNullOrWhiteSpace(r.Hostname)) throw new WardenException("hostnameNeeded");
        if (r.MaxPlayers < 1 || r.MaxPlayers > 127) throw new WardenException("badValue", "maxPlayers");
        if (r.Port < 1024 || r.Port > 65000) throw new WardenException("badPort");
        if (!Maps.Any(m => m.Template == r.Map)) throw new WardenException("badValue", "map");
        if (Directory.Exists(r.ServerDir) && File.Exists(Path.Combine(r.ServerDir, OperatingSystem.IsWindows() ? "DayZServer_x64.exe" : "DayZServer")))
            throw new WardenException("serverExists");
    }

    /// <summary>Writes the request into the profile (before the install job runs, so a retry keeps the choices).</summary>
    public static void ApplyTo(ServerProfile p, NewServerRequest r)
    {
        p.ServerDir = Path.GetFullPath(r.ServerDir);
        p.Executable = OperatingSystem.IsWindows() ? "DayZServer_x64.exe" : "DayZServer";
        p.ConfigFile = "serverWarden.cfg";
        p.ProfilesDir = "profiles";
        p.Port = r.Port;
        p.Mode = "normal";
        p.Steam.SteamCmdPath = SteamCmdInstaller.ExePath(Path.GetFullPath(r.SteamCmdDir));
        p.Steam.User = r.SteamUser.Trim();
        if (string.IsNullOrWhiteSpace(p.Steam.WorkshopDir)) p.Steam.WorkshopDir = "";
        p.Settings = new DayZSettings();
        p.Settings.Values["hostname"] = r.Hostname.Trim();
        p.Settings.Values["maxPlayers"] = r.MaxPlayers.ToString();
        p.Settings.Values["template"] = r.Map;
        p.Settings.Values["password"] = r.Password ?? "";
        p.Settings.Values["passwordAdmin"] = r.PasswordAdmin ?? "";
        p.Name = r.Hostname.Trim();
        foreach (var m in r.Mods)
        {
            if (p.Mods.Any(x => x.WorkshopId == m.Id)) continue;
            var name = "@" + new string(m.Name.TrimStart('@').Where(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-').ToArray());
            if (name.Length < 2) name = "@Mod" + m.Id;
            p.Mods.Add(new ModEntry { Name = name, WorkshopId = m.Id, Kind = m.ServerOnly ? ModKind.ServerOnly : ModKind.Workshop });
        }
    }

    /// <summary>The install job. Every step can be re-run safely (SteamCMD only downloads what is missing).</summary>
    public static async Task RunAsync(Job job, ServerHost host)
    {
        var ctx = host.Ctx;
        job.Step = "steamcmd";
        var exe = await SteamCmdInstaller.EnsureAsync(job, ctx.Profile.Steam.SteamCmdPath);
        ctx.Update(p => p.Steam.SteamCmdPath = exe);

        job.Step = "server"; job.Progress = 0;
        job.Log("Installing the DayZ server (about 3 GB, the first time takes a while)...");
        await SteamCmd.UpdateServerAsync(job, ctx, validate: true);
        if (!File.Exists(ctx.ExePath)) throw new WardenException("installFailed", "The server exe was not found after the install: " + ctx.ExePath);
        if (!Directory.Exists(ctx.MissionDir))
        {
            var have = Directory.Exists(ctx.MissionsDir) ? string.Join(", ", Directory.GetDirectories(ctx.MissionsDir).Select(Path.GetFileName)) : "none";
            job.Log($"WARNING: mission {ctx.Template} is not in mpmissions (found: {have}).");
        }

        // own mission: SteamCMD updates overwrite the vanilla mission folder, a copy is safe
        if (Loot.Missions.IsVanilla(ctx.Template) && Directory.Exists(ctx.MissionDir))
        {
            job.Step = "mission"; job.Progress = null;
            var name = MissionName(ctx.Profile.Name);
            var existing = Path.Combine(ctx.MissionsDir, $"{name}.{Loot.Missions.World(ctx.Template)}");
            if (Directory.Exists(existing)) { ctx.Update(p => p.Settings.Values["template"] = Path.GetFileName(existing)); job.Log("Own mission already there: " + existing); }
            else Loot.Missions.CreateCustom(ctx, name, false, job.Log);
        }

        if (ctx.Profile.Mods.Any(m => m.Kind != ModKind.Project && m.WorkshopId != null))
        {
            job.Step = "mods"; job.Progress = null;
            await SteamCmd.UpdateModsAsync(job, ctx, host.Workshop);
        }

        job.Step = "config"; job.Progress = null;
        ServerFiles.WriteConfig(ctx);
        job.Log("Config written: " + ctx.ConfigPath);
        host.InvalidateVersions();

        job.Step = "check";
        var (fails, warns) = Doctor.Run(ctx, host.ServerRunning, job.Log);
        job.Step = "done"; job.Progress = 100;
        ctx.Log.Ok($"Setup finished ({fails} problem(s), {warns} warning(s)).");
    }

    /// <summary>Folder-safe mission name from the server name ("My Server!" -> "myserver"), "server" if nothing is left.</summary>
    public static string MissionName(string hostname)
    {
        var n = new string(hostname.ToLowerInvariant().Where(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '_' or '-').ToArray());
        return n.Length == 0 ? "server" : n.Length > 24 ? n[..24] : n;
    }

    public static string DefaultBase() => AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
}
