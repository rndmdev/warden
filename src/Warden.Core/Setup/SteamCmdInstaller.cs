using System.Diagnostics;
using System.Formats.Tar;
using System.IO.Compression;
using Warden.Core.Jobs;
using Warden.Core.Server;

namespace Warden.Core.Setup;

/// <summary>Downloads SteamCMD from Valve when it is missing, and helps with the Steam login.</summary>
public static class SteamCmdInstaller
{
    public static string ExeName => OperatingSystem.IsWindows() ? "steamcmd.exe" : "steamcmd.sh";

    public static string DefaultUrl => OperatingSystem.IsWindows()
        ? "https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip"
        : "https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz";

    /// <summary>The exe inside a folder, or the path itself when it already points to the exe.</summary>
    public static string ExePath(string dirOrExe) =>
        dirOrExe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || dirOrExe.EndsWith(".sh", StringComparison.OrdinalIgnoreCase)
            ? dirOrExe : Path.Combine(dirOrExe, ExeName);

    public static bool Installed(string dirOrExe) => !string.IsNullOrWhiteSpace(dirOrExe) && File.Exists(ExePath(dirOrExe));

    /// <summary>Makes sure SteamCMD exists in the folder; downloads and unpacks it if not. Returns the exe path.</summary>
    public static async Task<string> EnsureAsync(Job job, string dirOrExe, HttpClient? http = null)
    {
        var exe = ExePath(dirOrExe);
        if (File.Exists(exe)) { job.Log("SteamCMD: " + exe); return exe; }
        var dir = Path.GetDirectoryName(exe)!;
        Directory.CreateDirectory(dir);
        var url = Environment.GetEnvironmentVariable("WARDEN_STEAMCMD_URL") ?? DefaultUrl;
        job.Step = "steamcmd";
        job.Log("Downloading SteamCMD from " + url);
        using var client = http ?? new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
        var tmp = Path.Combine(dir, "steamcmd-download.tmp");
        using (var res = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, job.CancellationToken))
        {
            res.EnsureSuccessStatusCode();
            await using var fs = File.Create(tmp);
            await res.Content.CopyToAsync(fs, job.CancellationToken);
        }
        job.Log($"Downloaded {new FileInfo(tmp).Length / 1024} KB, unpacking...");
        if (url.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) ZipFile.ExtractToDirectory(tmp, dir, true);
        else
        {
            await using var gz = new GZipStream(File.OpenRead(tmp), CompressionMode.Decompress);
            await TarFile.ExtractToDirectoryAsync(gz, dir, true, job.CancellationToken);
        }
        File.Delete(tmp);
        if (!File.Exists(exe)) throw new WardenException("steamcmdMissing", "SteamCMD archive did not contain " + ExeName);
        if (!OperatingSystem.IsWindows())
            File.SetUnixFileMode(exe, File.GetUnixFileMode(exe) | UnixFileMode.UserExecute | UnixFileMode.GroupExecute);
        job.Log("SteamCMD installed: " + exe);
        // first start: SteamCMD updates itself and restarts; do it now, hidden, so later runs (and the login window) are clean
        job.Log("SteamCMD first start (self-update, ~40 MB)...");
        var code = await job.RunProcessAsync(exe, new[] { "+quit" }, promptDetector: _ => null);
        if (code != 0 && code != 7) job.Log($"SteamCMD self-update exit code {code} (continuing).");
        return exe;
    }

    /// <summary>
    /// True when SteamCMD can log in without asking anything (credentials cached by an earlier login).
    /// Runs "+login user +quit" and stops it as soon as it asks for a password or a code.
    /// </summary>
    public static async Task<bool> LoginCachedAsync(Job job, string exe, string user)
    {
        var prompted = false;
        await job.RunProcessAsync(exe, new[] { "+login", user, "+quit" }, promptDetector: tail =>
        {
            if (Steam.SteamCmd.DetectPrompt(tail) is null) return null;
            prompted = true;
            return Job.AbortPrompt;   // do not wait for input here: the login is not cached
        });
        if (prompted) return false;
        var text = string.Join('\n', job.Lines(Math.Max(0, job.LineCount - 60)));
        return text.Contains("Logged in OK") || (text.Contains("Waiting for user info...OK") && !text.Contains("FAILED"));
    }

    /// <summary>
    /// Opens SteamCMD in its own console window so the user can type the password and the Steam Guard code
    /// directly (the reliable way on Windows). The login is cached for later jobs.
    /// </summary>
    public static Process OpenLoginConsole(string exe, string user)
    {
        // a console program started from a windowless app gets its own console window
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = false, WorkingDirectory = Path.GetDirectoryName(exe)! };
        foreach (var a in new[] { "+login", user, "+quit" }) psi.ArgumentList.Add(a);
        return Process.Start(psi) ?? throw new WardenException("steamcmdMissing", "Could not start SteamCMD.");
    }

    /// <summary>Waits until no SteamCMD from this folder is running (it may restart itself after an update).</summary>
    public static async Task WaitAllExitedAsync(string exe, CancellationToken ct)
    {
        var name = Path.GetFileNameWithoutExtension(exe);
        while (true)
        {
            var alive = Process.GetProcessesByName(name).Any(p =>
            {
                try { return string.Equals(p.MainModule?.FileName, exe, StringComparison.OrdinalIgnoreCase); } catch { return false; }
            });
            if (!alive) return;
            await Task.Delay(1000, ct);
        }
    }
}
