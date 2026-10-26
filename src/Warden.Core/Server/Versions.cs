using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Warden.Core.Server;

/// <summary>Server / client versions, Steam build ids and the last update check.</summary>
public static class Versions
{
    public static string? AcfValue(string path, string key)
    {
        if (!File.Exists(path)) return null;
        var m = Regex.Match(File.ReadAllText(path), "\"" + Regex.Escape(key) + "\"\\s+\"([^\"]*)\"");
        return m.Success ? m.Groups[1].Value : null;
    }

    public static string? ExeVersion(string exe)
    {
        if (!File.Exists(exe)) return null;
        try
        {
            var vi = FileVersionInfo.GetVersionInfo(exe);
            var v = string.IsNullOrWhiteSpace(vi.ProductVersion) ? vi.FileVersion : vi.ProductVersion;
            return string.IsNullOrWhiteSpace(v) ? null : v.Replace(',', '.').Replace(" ", "");
        }
        catch { return null; }
    }

    public static object Info(ServerContext ctx)
    {
        var acf = Path.Combine(ctx.ServerDir, "steamapps", $"appmanifest_{ctx.Profile.Steam.ServerAppId}.acf");
        var updated = AcfValue(acf, "LastUpdated");
        object? client = null;
        var cdir = SteamLocator.ClientDir(ctx);
        if (cdir != null)
        {
            var cacf = Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(cdir)!)!, "appmanifest_221100.acf");
            client = new { version = ExeVersion(Path.Combine(cdir, "DayZ_x64.exe")), build = AcfValue(cacf, "buildid") };
        }
        object? latest = null;
        var uc = Path.Combine(ctx.StateDir, "update-check.json");
        if (File.Exists(uc)) try { latest = JsonDocument.Parse(File.ReadAllText(uc)).RootElement.Clone(); } catch { }
        return new
        {
            server = new
            {
                version = ExeVersion(ctx.ExePath),
                build = AcfValue(acf, "buildid"),
                updated = long.TryParse(updated, out var u) ? DateTimeOffset.FromUnixTimeSeconds(u).LocalDateTime : (DateTime?)null,
            },
            client,
            latest,
        };
    }
}

/// <summary>Finds Steam libraries, DayZ Tools and the DayZ client.</summary>
public static class SteamLocator
{
    public static List<string> Libraries()
    {
        var libs = new List<string>();
        string? steam = null;
        if (OperatingSystem.IsWindows())
        {
            foreach (var key in new[] { @"HKEY_CURRENT_USER\Software\Valve\Steam", @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Valve\Steam" })
            {
                try
                {
                    steam = (Microsoft.Win32.Registry.GetValue(key, "SteamPath", null) ?? Microsoft.Win32.Registry.GetValue(key, "InstallPath", null)) as string;
                    if (steam != null) break;
                }
                catch { }
            }
        }
        else
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            foreach (var c in new[] { Path.Combine(home, ".steam", "steam"), Path.Combine(home, ".local", "share", "Steam") })
                if (Directory.Exists(c)) { steam = c; break; }
        }
        if (steam is null) return libs;
        steam = steam.Replace('/', Path.DirectorySeparatorChar);
        libs.Add(steam);
        var vdf = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
        if (File.Exists(vdf))
            foreach (Match m in Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\""))
                libs.Add(m.Groups[1].Value.Replace(@"\\", @"\"));
        return libs.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    public static string? App(string folder) =>
        Libraries().Select(l => Path.Combine(l, "steamapps", "common", folder)).FirstOrDefault(Directory.Exists);

    public static string? ClientDir(ServerContext ctx) =>
        !string.IsNullOrWhiteSpace(ctx.Profile.Dev.ClientDir) && Directory.Exists(ctx.Profile.Dev.ClientDir) ? ctx.Profile.Dev.ClientDir : App("DayZ");

    public static string? DayZToolsDir(ServerContext ctx) =>
        !string.IsNullOrWhiteSpace(ctx.Profile.Dev.DayZToolsDir) && Directory.Exists(ctx.Profile.Dev.DayZToolsDir) ? ctx.Profile.Dev.DayZToolsDir : App("DayZ Tools");
}
