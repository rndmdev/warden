using System.Text.Json;
using Warden.Core.Config;
using Warden.Core.Server;
using Warden.Core.Setup;
using Warden.Core.Steam;

namespace Warden;

/// <summary>Setup wizard endpoints and the folder picker.</summary>
public static class SetupApi
{
    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/setup/state", () =>
        {
            var ctx = st.Ctx; var p = ctx.Profile;
            var baseDir = Installer.DefaultBase();
            var free = (long?)null;
            try { free = new DriveInfo(Path.GetPathRoot(baseDir)!).AvailableFreeSpace; } catch { }
            return Results.Json(new
            {
                configured = !string.IsNullOrWhiteSpace(p.ServerDir) && File.Exists(ctx.ExePath),
                serverDir = p.ServerDir,
                running = st.Host.ServerRunning,
                steamCmd = p.Steam.SteamCmdPath,
                steamCmdFound = SteamCmdInstaller.Installed(p.Steam.SteamCmdPath),
                steamUser = p.Steam.User,
                windows = OperatingSystem.IsWindows(),
                defaults = new
                {
                    serverDir = Path.Combine(baseDir, "DayZServer"),
                    steamCmdDir = !string.IsNullOrWhiteSpace(p.Steam.SteamCmdPath) ? Path.GetDirectoryName(p.Steam.SteamCmdPath) : Path.Combine(baseDir, "SteamCMD"),
                    port = 2302,
                },
                diskFree = free,
                maps = Installer.Maps.Select(m => new { template = m.Template, name = m.Name }),
            }, Api.Json);
        });

        // ---------------------------------------------------- folder picker
        api.MapGet("/fs/list", (string? path) =>
        {
            if (string.IsNullOrWhiteSpace(path))
            {
                var roots = OperatingSystem.IsWindows()
                    ? DriveInfo.GetDrives().Where(d => d.IsReady && d.DriveType is DriveType.Fixed or DriveType.Removable or DriveType.Network).Select(d => d.RootDirectory.FullName)
                    : new[] { "/", Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) };
                return Results.Json(new { path = "", parent = (string?)null, dirs = roots.Select(r => new { name = r, path = r, server = false }) }, Api.Json);
            }
            var full = Path.GetFullPath(path);
            if (!Directory.Exists(full)) throw new WardenException("folderMissing", full);
            var dirs = new List<object>();
            try
            {
                foreach (var d in new DirectoryInfo(full).EnumerateDirectories().OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase))
                {
                    if (d.Attributes.HasFlag(FileAttributes.Hidden) || d.Attributes.HasFlag(FileAttributes.System) || d.Name.StartsWith('.') || d.Name.StartsWith('$')) continue;
                    bool server = false;
                    try { server = ServerInspector.ExeNames.Any(n => File.Exists(Path.Combine(d.FullName, n))); } catch { }
                    dirs.Add(new { name = d.Name, path = d.FullName, server });
                    if (dirs.Count >= 500) break;
                }
            }
            catch (UnauthorizedAccessException) { throw new WardenException("folderDenied", full); }
            var parent = Directory.GetParent(full)?.FullName;
            return Results.Json(new
            {
                path = full,
                parent = parent ?? "",
                server = ServerInspector.ExeNames.Any(n => File.Exists(Path.Combine(full, n))),
                dirs,
            }, Api.Json);
        });

        api.MapPost("/fs/mkdir", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var parent = b.TryGetProperty("path", out var pp) ? pp.GetString() ?? "" : "";
            var name = (b.TryGetProperty("name", out var nn) ? nn.GetString() ?? "" : "").Trim();
            if (name.Length == 0 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name is "." or "..") throw new WardenException("badFolder");
            var full = Path.Combine(Path.GetFullPath(parent), name);
            Directory.CreateDirectory(full);
            return Results.Json(new { path = full });
        });

        // ---------------------------------------------------- existing server
        api.MapPost("/setup/inspect", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var r = ServerInspector.Inspect(b.GetProperty("path").GetString() ?? "");
            return Results.Json(r, Api.Json);
        });

        api.MapPost("/setup/existing", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            if (st.Host.ServerRunning) throw new WardenException("stopFirst");
            var r = ServerInspector.Inspect(b.GetProperty("path").GetString() ?? "");
            if (!r.ExeFound) throw new WardenException("noServerExe");
            var cfg = b.TryGetProperty("config", out var cf) && cf.ValueKind == JsonValueKind.String ? cf.GetString() : r.Config;
            var chosen = b.TryGetProperty("mods", out var ms) && ms.ValueKind == JsonValueKind.Array
                ? ms.EnumerateArray().Select(x => x.GetString() ?? "").ToHashSet(StringComparer.OrdinalIgnoreCase) : null;
            var mods = r.Mods.Select(m => chosen == null ? m : m with { Enabled = chosen.Contains(m.Folder) }).ToList();
            var steamCmd = b.TryGetProperty("steamCmd", out var sc) ? sc.GetString() : null;
            var user = b.TryGetProperty("steamUser", out var su) ? su.GetString() : null;
            st.Ctx.Update(p =>
            {
                ServerInspector.ApplyTo(p, r, cfg, mods);
                if (!string.IsNullOrWhiteSpace(steamCmd)) p.Steam.SteamCmdPath = SteamCmdInstaller.ExePath(steamCmd.Trim());
                if (!string.IsNullOrWhiteSpace(user)) p.Steam.User = user.Trim();
            });
            ServerFiles.WriteConfig(st.Ctx);
            st.Ctx.Log.Ok($"Existing server connected: {r.Path} (cfg {cfg ?? "-"}, {mods.Count} mod(s)).");
            st.Host.InvalidateVersions();
            return Results.Json(new { msgKey = "setupDone" });
        });

        // ---------------------------------------------------- new server
        api.MapPost("/setup/install", async (HttpContext c) =>
        {
            if (st.Host.ServerRunning) throw new WardenException("stopFirst");
            var req = JsonSerializer.Deserialize<NewServerRequest>(await new StreamReader(c.Request.Body).ReadToEndAsync(), Api.Json)
                      ?? throw new WardenException("badValue");
            req = req with { Mods = req.Mods ?? new() };
            Installer.Validate(req);
            st.Ctx.Update(p => Installer.ApplyTo(p, req));
            var job = st.Host.Jobs.Start("install", "Install server", j => Installer.RunAsync(j, st.Host));
            return Results.Json(new { msgKey = "jobStarted", job = job.Id });
        });

        // re-run the install job with the saved choices (after a failed login etc.)
        api.MapPost("/setup/retry", () =>
        {
            if (st.Host.ServerRunning) throw new WardenException("stopFirst");
            var job = st.Host.Jobs.Start("install", "Install server", j => Installer.RunAsync(j, st.Host));
            return Results.Json(new { msgKey = "jobStarted", job = job.Id });
        });

        // ---------------------------------------------------- steam login
        api.MapPost("/setup/steam-login", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var dir = b.TryGetProperty("steamCmd", out var sc) ? sc.GetString() ?? "" : st.Ctx.Profile.Steam.SteamCmdPath;
            var user = (b.TryGetProperty("steamUser", out var su) ? su.GetString() ?? "" : st.Ctx.Profile.Steam.User).Trim();
            if (user.Length == 0 || user == "anonymous") throw new WardenException("steamUserNeeded");
            var console = b.TryGetProperty("console", out var co) && co.ValueKind == JsonValueKind.True;
            var job = st.Host.Jobs.Start("steamLogin", "Steam login", async j =>
            {
                var exe = await SteamCmdInstaller.EnsureAsync(j, dir);
                st.Ctx.Update(p => { p.Steam.SteamCmdPath = exe; p.Steam.User = user; });
                if (console)
                {
                    j.Log("A SteamCMD window has opened: type your Steam password and the Steam Guard code there. It closes by itself when done.");
                    using var proc = SteamCmdInstaller.OpenLoginConsole(exe, user);
                    await proc.WaitForExitAsync(j.CancellationToken);
                    await SteamCmdInstaller.WaitAllExitedAsync(exe, j.CancellationToken);
                    j.Log("SteamCMD window closed. Checking the login...");
                }
                else
                {
                    // asks for the password / Steam Guard code right in the job window
                    await SteamCmd.RunAsync(j, st.Ctx, new List<string> { "+login", user, "+quit" });
                }
                if (!await SteamCmdInstaller.LoginCachedAsync(j, exe, user)) throw new WardenException("steamLoginFailed", "Steam login is not saved yet.");
                j.Log("[OK] Steam login works: " + user);
            });
            return Results.Json(new { msgKey = "jobStarted", job = job.Id });
        });
    }
}
