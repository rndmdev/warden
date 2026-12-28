using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Server;

namespace Warden.Core.Steam;

/// <summary>SteamCMD operations: server install/update, workshop downloads, build id checks.</summary>
public static class SteamCmd
{
    public static string Exe(ServerContext ctx)
    {
        var p = ctx.Profile.Steam.SteamCmdPath;
        if (string.IsNullOrWhiteSpace(p)) throw new WardenException("steamcmdMissing", "SteamCMD path is not set.");
        if (Directory.Exists(p)) p = Path.Combine(p, OperatingSystem.IsWindows() ? "steamcmd.exe" : "steamcmd.sh");
        if (!File.Exists(p)) throw new WardenException("steamcmdMissing", "SteamCMD not found: " + p);
        return p;
    }

    /// <summary>Recognises SteamCMD prompts that wait for the user.</summary>
    public static string? DetectPrompt(string tail)
    {
        var t = tail.TrimEnd();
        if (Regex.IsMatch(t, @"(Steam Guard code|Two-factor code|two factor code)[^:\n]*:\s*$", RegexOptions.IgnoreCase)) return "steamguard";
        if (Regex.IsMatch(t, @"password:\s*$", RegexOptions.IgnoreCase)) return "password";
        return null;
    }

    private static List<string> Login(ServerContext ctx)
    {
        var u = ctx.Profile.Steam.User;
        return string.IsNullOrWhiteSpace(u) || u == "anonymous" ? new() { "+login", "anonymous" } : new() { "+login", u };
    }

    public static async Task RunAsync(Job job, ServerContext ctx, List<string> args)
    {
        var code = await job.RunProcessAsync(Exe(ctx), args, promptDetector: DetectPrompt);
        // steamcmd returns 7 after a self-update even when everything went fine
        if (code != 0 && code != 7) throw new WardenException("steamcmdFailed", $"SteamCMD failed with exit code {code}.");
        var all = string.Join('\n', job.Lines(Math.Max(0, job.LineCount - 200)));
        if (Regex.IsMatch(all, @"ERROR \(|FAILED login|Invalid Password|Login Failure", RegexOptions.IgnoreCase) && !all.Contains("Success!"))
            throw new WardenException("steamcmdFailed", "SteamCMD reported an error, see the job log.");
    }

    public static async Task UpdateServerAsync(Job job, ServerContext ctx, bool validate)
    {
        Directory.CreateDirectory(ctx.ServerDir);
        var a = new List<string> { "+force_install_dir", ctx.ServerDir };
        a.AddRange(Login(ctx));
        a.AddRange(new[] { "+app_update", ctx.Profile.Steam.ServerAppId });
        if (validate)
        {
            job.Log($"validate may overwrite stock files (serverDZ.cfg, mpmissions). Warden's config is {ctx.Profile.ConfigFile}, so it is safe.");
            a.Add("validate");
        }
        a.Add("+quit");
        await RunAsync(job, ctx, a);
        ctx.Log.Ok("Server update finished.");
    }

    public static Task UpdateModsAsync(Job job, ServerContext ctx, Workshop workshop, IEnumerable<string>? onlyIds = null) =>
        new ModUpdater(ctx, workshop, SteamLocator.Libraries(), (j, m) => DownloadModAsync(j, ctx, m.WorkshopId!)).RunAsync(job, onlyIds);

    /// <summary>Downloads one workshop item; returns why it failed, or null.</summary>
    private static async Task<string?> DownloadModAsync(Job job, ServerContext ctx, string id)
    {
        var a = new List<string> { "+force_install_dir", ctx.WorkshopDir };
        a.AddRange(Login(ctx));
        a.AddRange(new[] { "+workshop_download_item", Workshop.DayZAppId, id, "validate", "+quit" });
        var from = job.LineCount;
        await job.RunProcessAsync(Exe(ctx), a, promptDetector: DetectPrompt);
        var output = string.Join('\n', job.Lines(Math.Max(0, Math.Min(from, job.LineCount - 200))));
        // no point in asking for the password again for every mod
        if (Regex.IsMatch(output, @"FAILED login|Invalid Password|Login Failure", RegexOptions.IgnoreCase) && !output.Contains("Success. Downloaded item " + id))
            throw new WardenException("steamLogin", "Steam login failed, see the job log.");
        return ModUpdater.DownloadResult(output, id);
    }

    /// <summary>Asks Steam for the latest public build id of the server app (no download).</summary>
    public static async Task CheckServerUpdateAsync(Job job, ServerContext ctx)
    {
        var a = Login(ctx);
        a.AddRange(new[] { "+app_info_update", "1", "+app_info_print", ctx.Profile.Steam.ServerAppId, "+quit" });
        await RunAsync(job, ctx, a);
        var text = string.Join('\n', job.Lines());
        var m = Regex.Match(text, "\"branches\"\\s*\\{\\s*\"public\"\\s*\\{[^}]*?\"buildid\"\\s*\"(\\d+)\"");
        if (!m.Success) throw new WardenException("buildIdUnknown", "Could not read the build id from SteamCMD output.");
        var latest = m.Groups[1].Value;
        var installed = Versions.AcfValue(Path.Combine(ctx.ServerDir, "steamapps", $"appmanifest_{ctx.Profile.Steam.ServerAppId}.acf"), "buildid");
        var upd = installed != null && installed != latest;
        File.WriteAllText(Path.Combine(ctx.StateDir, "update-check.json"),
            JsonSerializer.Serialize(new { build = latest, @checked = DateTime.Now.ToString("s"), updateAvailable = upd }));
        if (upd) ctx.Log.Warn($"Server update available: build {latest} (installed {installed}).");
        else ctx.Log.Ok($"Server is up to date (build {installed ?? latest}).");
    }
}
