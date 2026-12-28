using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.DayZ;
using Warden.Core.Dev;
using Warden.Core.Gameplay;
using Warden.Core.Hosting;
using Warden.Core.Jobs;
using Warden.Core.Roster;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden;

/// <summary>HTTP API used by the panel.</summary>
public static class Api
{
    private static readonly string[] JobKeys = { "updateServer", "updateMods", "checkUpdate", "checkModUpdates", "build", "keys", "link", "backup", "restore" };

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/status", () => Results.Json(Status(st), Json));
        api.MapGet("/stats", (string? range) =>
        {
            var h = st.Host;
            var (from, to, pts) = h.Stats.Series(range);
            var ev = ManagerEvents.Read(h.Ctx);
            return Results.Json(new
            {
                series = new { from, to, points = pts.Select(p => new { t = p.T, cpu = p.Cpu, ram = p.Ram, players = p.Players }) },
                events = new { starts = ev.Starts, crashes = ev.Crashes, restarts = ev.Restarts, backups = ev.Backups, last = ev.Last },
                players = h.PlayerEvents.Select(e => new { time = e.Time, name = e.Name, kind = e.Kind }),
                feed = ActivityFeed.Read(h.Ctx, h.Roster.Chat.Since(0).Where(l => l.Kind is "join" or "leave" or "kick" && l.Time > DateTime.Now.AddDays(-1))
                        .Select(l => new ActivityFeed.Item(l.Time, l.Kind, l.Name + (l.Text.Length > 0 ? ": " + l.Text : ""))))
                    .Select(i => new { time = i.Time, kind = i.Kind, text = i.Text }),
                sizes = h.Sizes(),
                cores = Environment.ProcessorCount,
                ramTotalMB = SystemInfo.TotalRamMB(),
            }, Json);
        });

        api.MapPost("/address", async (HttpContext c) =>
        {
            var a = (Str(await Body(c), "address") ?? "").Trim();
            if (a.Length > 120 || a.Any(char.IsWhiteSpace)) throw new WardenException("badValue");
            st.Ctx.Update(p => p.PublicAddress = a);
            return Results.Json(new { msgKey = "saved" });
        });
        api.MapPost("/action", async (HttpContext c) => Results.Json(Action(st, Str(await Body(c), "name") ?? ""), Json));
        api.MapPost("/mode", async (HttpContext c) => Results.Json(SetMode(st, Str(await Body(c), "mode") ?? ""), Json));
        api.MapPost("/lang", async (HttpContext c) =>
        {
            var l = Str(await Body(c), "lang");
            if (l is "uk" or "en") { st.Store.Update(x => x.Language = l); st.LanguageChanged?.Invoke(l); }
            return Results.Json(new { ok = true });
        });

        // ------------------------------------------------ settings
        api.MapGet("/settings", () => Results.Json(SettingsView(st), Json));
        api.MapPost("/settings", async (HttpContext c) =>
        {
            var b = await Body(c);
            if (b.TryGetProperty("values", out var vals) && vals.ValueKind == JsonValueKind.Object)
            {
                var changes = new Dictionary<string, string>();
                foreach (var p in vals.EnumerateObject())
                {
                    var f = ServerCfg.Field(p.Name) ?? throw new WardenException("badSetting", "Unknown setting: " + p.Name);
                    var raw = p.Value.ValueKind switch
                    {
                        JsonValueKind.String => p.Value.GetString(),
                        JsonValueKind.True => "1", JsonValueKind.False => "0",
                        _ => p.Value.GetRawText(),
                    };
                    try { changes[f.Key] = ServerCfg.Normalize(f, raw); }
                    catch (FormatException) { throw new WardenException("badValue", $"{f.Key}: {raw}"); }
                }
                if (changes.Count > 0)
                {
                    st.Ctx.Update(p => { foreach (var (k, v) in changes) p.Settings.Values[k] = v; });
                    ServerFiles.WriteConfig(st.Ctx);
                    st.Ctx.Log.Info("Server settings changed: " + string.Join(", ", changes.Keys));
                }
            }
            if (b.TryGetProperty("manager", out var mgr) && mgr.ValueKind == JsonValueKind.Object) SaveManager(st, mgr);
            return Results.Json(new { msgKey = "saved" });
        });
        api.MapPost("/settings/extra", async (HttpContext c) =>
        {
            var text = Str(await Body(c), "text") ?? "";
            st.Ctx.Update(p => p.Settings.Extra = text.Replace("\r\n", "\n").Trim('\n'));
            ServerFiles.WriteConfig(st.Ctx);
            return Results.Json(new { msgKey = "saved" });
        });
        api.MapPost("/settings/reset", () =>
        {
            st.Ctx.Update(p => ServerCfg.Reset(p.Settings));
            ServerFiles.WriteConfig(st.Ctx);
            st.Ctx.Log.Info("Server settings reset to defaults (name, passwords, description and shard id kept).");
            return Results.Json(new { msgKey = "resetDone" });
        });

        // ------------------------------------------------ mods
        api.MapGet("/mods", () => Results.Json(new { mods = ModsView(st), updates = UpdatesView(st) }, Json));
        api.MapGet("/mods/search", async (string? q, CancellationToken ct) =>
        {
            q = (q ?? "").Trim();
            if (q.Length < 2) throw new WardenException("searchShort");
            List<WorkshopItem> res;
            try { res = await st.Host.Workshop.SearchAsync(q, ct); }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { throw new WardenException("steamUnavailable", ex.Message); }
            var have = st.Ctx.Profile.Mods.Where(m => m.WorkshopId != null).Select(m => m.WorkshopId!).ToHashSet();
            return Results.Json(new
            {
                results = res.Select(r => new { id = r.Id, title = r.Title, size = r.Size, updated = r.Updated, subscriptions = r.Subscriptions, preview = r.Preview, folder = Workshop.FolderName(r.Title), added = have.Contains(r.Id) }),
            }, Json);
        });
        api.MapPost("/mods/add", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.Add(st.Ctx, Str(b, "id") ?? "", Str(b, "name") ?? "", Bool(b, "serverOnly"));
            return Results.Json(new { msgKey = "modAdded" });
        });
        api.MapPost("/mods/remove", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.Remove(st.Ctx, Str(b, "name") ?? Str(b, "id") ?? "", Bool(b, "deleteFiles"), st.Host.ServerRunning);
            return Results.Json(new { msgKey = "modRemoved" });
        });
        api.MapPost("/mods/toggle", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.SetEnabled(st.Ctx, Str(b, "name") ?? "", Bool(b, "enabled"));
            return Results.Json(new { msgKey = "modToggled" });
        });
        api.MapPost("/mods/project", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.AddProject(st.Ctx, Str(b, "name") ?? "", (Str(b, "source") ?? "").Trim(), Bool(b, "serverOnly"));
            DevSetup.LinkProjects(st.Ctx, st.Ctx.Log.Info);
            return Results.Json(new { msgKey = "devImported" });
        });
        api.MapPost("/mods/serveronly", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.SetServerOnly(st.Ctx, Str(b, "name") ?? "", Bool(b, "serverOnly"));
            return Results.Json(new { msgKey = "modToggled" });
        });
        api.MapPost("/mods/move", async (HttpContext c) =>
        {
            var b = await Body(c);
            ModManager.Move(st.Ctx, Str(b, "name") ?? "", b.TryGetProperty("delta", out var d) ? d.GetInt32() : 0);
            return Results.Json(new { ok = true });
        });

        // ------------------------------------------------ rcon
        api.MapPost("/rcon/say", async (HttpContext c) =>
        {
            var text = (Str(await Body(c), "text") ?? "").Trim();
            if (text.Length == 0) throw new WardenException("nothingSelected");
            if (!st.Host.ServerRunning) throw new WardenException("notRunning");
            if (st.Ctx.Profile.Mode == "dev") throw new WardenException("rconDev");
            try { await st.Host.Supervisor.SayAsync(text); } catch (Exception ex) { throw new WardenException("rconFailed", ex.Message); }
            return Results.Json(new { msgKey = "messageSent" });
        });

        // ------------------------------------------------ dashboard console (server console output + Warden events)
        api.MapGet("/console", (int? n) =>
        {
            var (source, file, lines) = ConsoleFeed.Read(st.Ctx, n ?? 300);
            var proc = st.Host.Supervisor.Process;
            string? winState = null;
            try { if (proc != null) winState = ServerWindow.State(proc.Id); } catch { }
            return Results.Json(new
            {
                source, file = file == null ? null : Path.GetFileName(file),
                logId = file == null ? null : (source == "console" ? "console:" : "rpt:") + Path.GetFileName(file),
                running = proc != null, window = st.Ctx.Profile.ConsoleWindow, winState,
                lines = lines.Select(l => new { t = l.Time.ToString("HH:mm:ss"), d = l.Time.ToString("yyyy-MM-dd"), s = l.Src, l = l.Level, x = l.Text }),
            }, Json);
        });
        api.MapPost("/server/window", async (HttpContext c) =>
        {
            var action = Str(await Body(c), "action");
            if (action is not ("show" or "hide" or "minimize")) throw new WardenException("badValue");
            var proc = st.Host.Supervisor.Process ?? throw new WardenException("notRunning");
            if (!ServerWindow.Set(proc.Id, action)) throw new WardenException("noWindow");
            return Results.Json(new { ok = true });
        });

        // ------------------------------------------------ logs
        api.MapGet("/logs", () => Results.Json(Logs.List(st.Ctx).Select(f => new { id = f.Id, type = f.Type, name = f.Name, size = f.Size, modified = f.Modified }), Json));
        api.MapGet("/logs/tail", (string? id, int? bytes) =>
        {
            var f = Logs.List(st.Ctx).FirstOrDefault(x => x.Id == id);
            if (f is null) return Results.Json(new { errorKey = "logNotFound" }, statusCode: 404);
            var n = Math.Clamp(bytes ?? 262144, 4096, 8 * 1024 * 1024);
            var text = f.Name.EndsWith(".mdmp", StringComparison.OrdinalIgnoreCase) ? "(binary crash dump)" : ConsoleFeed.Mask(Logs.Tail(f.Path, n));
            return Results.Json(new { id = f.Id, name = f.Name, size = f.Size, modified = f.Modified, text, truncated = f.Size > n }, Json);
        });
        api.MapPost("/logs/clean", async (HttpContext c) =>
        {
            var b = await Body(c);
            var scope = Str(b, "scope") == "old" ? "old" : "all";
            var includeServer = !b.TryGetProperty("includeServer", out var isv) || isv.ValueKind != JsonValueKind.False;
            var includeClient = Bool(b, "includeClient");
            if (!includeServer && !includeClient) throw new WardenException("nothingSelected");
            var (removed, skipped, bytes) = Logs.Clean(st.Ctx, scope, st.Host.Supervisor.Started, includeServer, includeClient);
            st.Host.InvalidateSizes();
            return Results.Json(new { msgKey = "logsCleaned", removed, skipped, bytes });
        });

        // ------------------------------------------------ jobs
        api.MapGet("/jobs/log", (string? id) =>
        {
            var j = st.Host.Jobs.Find(id ?? "");
            if (j is null) return Results.Json(new { errorKey = "notFound" }, statusCode: 404);
            return Results.Json(new { id = j.Id, key = j.Kind, state = JobStateName(j), input = j.InputPrompt, progress = j.Progress, step = j.Step, error = j.Error, started = j.Started, finished = j.Finished, text = string.Join('\n', j.Lines().TakeLast(4000)) }, Json);
        });
        api.MapPost("/jobs/input", async (HttpContext c) =>
        {
            var b = await Body(c);
            var j = st.Host.Jobs.Find(Str(b, "id") ?? "") ?? throw new WardenException("notFound");
            if (!j.SendInput(Str(b, "text") ?? "")) throw new WardenException("noInputWanted");
            return Results.Json(new { msgKey = "sent" });
        });
        api.MapPost("/jobs/cancel", async (HttpContext c) =>
        {
            var j = st.Host.Jobs.Find(Str(await Body(c), "id") ?? "") ?? throw new WardenException("notFound");
            j.Cancel();
            return Results.Json(new { msgKey = "cancelled" });
        });

        // ------------------------------------------------ backups
        api.MapGet("/backups", () => Results.Json(new
        {
            items = Backups.List(st.Ctx).Select(b => new { name = b.Name, size = b.Size, created = b.Created, reason = b.Reason }),
            dir = st.Ctx.BackupDir,
            running = st.Host.ServerRunning,
        }, Json));
        api.MapPost("/backups/create", async (HttpContext c) =>
        {
            var reason = Regex.Replace(Str(await Body(c), "reason") ?? "manual", "[^A-Za-z0-9-]", "-");
            if (reason.Length == 0) reason = "manual";
            var running = st.Host.ServerRunning;
            st.Host.Jobs.Start("backup", "Backup", job =>
            {
                var f = Backups.Create(st.Ctx, reason, running);
                job.Log("Created " + f);
                st.Host.InvalidateSizes();
                return Task.CompletedTask;
            });
            return Results.Json(new { msgKey = "jobStarted" });
        });
        api.MapPost("/backups/restore", async (HttpContext c) =>
        {
            var b = await Body(c);
            if (st.Host.ServerRunning) throw new WardenException("stopFirst");
            var name = Str(b, "name") ?? "";
            Backups.FilePath(st.Ctx, name);
            var parts = b.TryGetProperty("parts", out var pa) && pa.ValueKind == JsonValueKind.Array
                ? pa.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x is "mission" or "profiles" or "cfg").ToList() : new();
            if (parts.Count == 0) throw new WardenException("nothingSelected");
            st.Host.Jobs.Start("restore", "Restore " + name, job =>
            {
                Backups.Restore(st.Ctx, name, parts);
                if (parts.Contains("cfg")) job.Log("Settings restored from the backup.");
                job.Log("Restored: " + string.Join(", ", parts));
                return Task.CompletedTask;
            });
            return Results.Json(new { msgKey = "jobStarted" });
        });
        api.MapPost("/backups/delete", async (HttpContext c) =>
        {
            Backups.Delete(st.Ctx, Str(await Body(c), "name") ?? "");
            st.Host.InvalidateSizes();
            return Results.Json(new { msgKey = "deleted" });
        });
        api.MapGet("/backups/download", (string? name) =>
        {
            var f = Backups.FilePath(st.Ctx, name ?? "");
            return Results.File(f, "application/zip", Path.GetFileName(f));
        });

        api.MapPost("/warden/check", async (CancellationToken ct) =>
        {
            var snap = await st.Host.Updater.CheckAsync(ct, force: true);
            return Results.Json(new { msgKey = snap.Available ? "wuAvail" : "wuUpToDate", update = WardenUpdateView(snap) }, Json);
        });

        api.MapPost("/warden/update", () =>
        {
            var u = st.Host.Updater;
            if (u.Busy) throw new WardenException("jobBusy");
            if (!u.CanApply) throw new WardenException("wuNotExe");
            _ = Task.Run(async () =>
            {
                try
                {
                    var (target, next, bak, ver) = await u.DownloadAndPrepareAsync();
                    u.LaunchSwapScript(Environment.ProcessId, target, next, bak, st.RestartArgs);
                    st.Ctx.Log.Info($"Warden updating to v{ver}, restarting panel (DayZ server keeps running).");
                    await Task.Delay(400);
                    st.Quit?.Invoke();
                }
                catch (Exception ex)
                {
                    st.Ctx.Log.Error("Warden update failed: " + ex.Message);
                    u.Fail(ex.Message);
                }
            });
            return Results.Json(new { ok = true, msgKey = "wuStarted" }, Json);
        });

        api.MapPost("/quit", (IHostApplicationLifetime life) =>
        {
            st.Ctx.Log.Info("Warden closed from the panel (the server keeps running).");
            _ = Task.Run(async () => { await Task.Delay(300); life.StopApplication(); });
            return Results.Json(new { ok = true });
        });
    }

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    // ======================================================================= views

    private static object Status(AppState st)
    {
        var h = st.Host; var ctx = h.Ctx; var p = ctx.Profile;
        var eff = ServerCfg.Effective(p.Settings);
        var m = h.Metrics;
        var sup = h.Supervisor;
        object? supView = sup.Desired || sup.State is ServerState.Starting or ServerState.Stopping or ServerState.Restarting
            ? new { state = sup.State.ToString().ToLowerInvariant() } : null;
        var lb = Backups.List(ctx).FirstOrDefault();
        return new
        {
            app = new { name = "Warden", version = AppInfo.Version },
            server_id = ctx.Id,
            mode = p.Mode,
            runningMode = m != null ? sup.RunningMode : null,
            hostname = eff.GetValueOrDefault("hostname"),
            template = eff.GetValueOrDefault("template"),
            maxPlayers = int.TryParse(eff.GetValueOrDefault("maxPlayers"), out var mp) ? mp : (int?)null,
            openAlerts = h.AntiCheat.OpenCount(),
            port = p.Port,
            rconPort = p.Restart.RconPort,
            server = m is null ? null : new { pid = m.Pid, ramMB = m.RamMB, cpu = m.Cpu, uptimeSec = m.UptimeSec, threads = m.Threads },
            supervisor = supView,
            crashLoop = sup.State == ServerState.CrashLoop,
            crashesToday = h.CrashesToday(),
            vanillaMission = Warden.Core.Loot.Missions.IsVanilla(ctx.Template),
            vanillaChanges = h.VanillaChanges(),
            vanillaMore = h.VanillaMore(),
            mission = ctx.Template,
            service = (object?)null,
            players = h.Roster.RconState == "ok"
                ? h.Roster.Online.Select(x => (object)new
                {
                    name = x.Name,
                    id = x.Guid,
                    guid = x.Guid,
                    ping = x.Ping,
                    lobby = x.Lobby,
                    since = (BeText.IsGuid(x.Guid) ? h.Roster.Book.Get(x.Guid)?.Open?.Start : null)?.ToString("HH:mm:ss") ?? "",
                })
                : h.Online.Select(x => (object)new { name = x.Name, id = x.Id, guid = (string?)null, ping = -1, lobby = false, since = x.Since }),
            jobs = h.Jobs.Recent.Take(8).Select(JobView),
            lastBackup = lb is null ? null : new { name = lb.Name, size = lb.Size, created = lb.Created, reason = lb.Reason },
            versions = h.Versions(),
            unbuiltMods = p.Mods.Where(x => x.Kind == ModKind.Project && x.Enabled && !ServerFiles.ProjectModBuilt(ctx, x)).Select(x => x.Name),
            serverExeFound = File.Exists(ctx.ExePath),
            setupNeeded = string.IsNullOrWhiteSpace(p.ServerDir) || !File.Exists(ctx.ExePath),
            serverDir = ctx.ServerDir,
            nextRestart = sup.NextRestart,
            address = string.IsNullOrWhiteSpace(p.PublicAddress) ? null : p.PublicAddress.Trim(),
            diskFree = h.DiskFree(),
            chat = h.Roster.Chat.State,
            rcon = h.Roster.RconState,
            modUpdates = UpdatesView(st),
            wardenUpdate = WardenUpdateView(h.Updater.Snapshot()),
            bridge = new { online = h.Bridge.GetSnapshot().Online },
            hasExpansionAi = Warden.Core.Expansion.ExpansionAiStore.IsDetected(ctx),
        };
    }

    private static object WardenUpdateView(WardenUpdateState s) => new
    {
        current = s.Current,
        available = s.Available,
        canApply = s.CanApply,
        busy = s.Busy,
        phase = s.Phase,
        progress = s.Progress,
        error = s.Error,
        @checked = s.Checked,
        latest = s.Latest is null ? null : new
        {
            version = s.Latest.Version,
            tag = s.Latest.Tag,
            url = s.Latest.Url,
            published = s.Latest.Published,
            size = s.Latest.ExeSize,
        },
    };

    private static string JobStateName(Job j) => j.State switch
    {
        JobState.Running or JobState.WaitingInput => "running",
        JobState.Done => "done",
        _ => "failed",
    };

    private static object JobView(Job j)
    {
        var lines = j.Lines();
        var err = lines.Count(l => Regex.IsMatch(l, @"\[(FAIL|ERROR)\]|^ERROR"));
        var warn = lines.Count(l => Regex.IsMatch(l, @"\[WARN\]|^WARNING") && !Warden.Core.Dev.WorkDrive.IsNotice(l));
        if (j.State is JobState.Failed or JobState.Cancelled && err == 0) err = 1;
        return new { id = j.Id, key = j.Kind, state = JobStateName(j), input = j.InputPrompt, progress = j.Progress, step = j.Step, index = j.Index, total = j.Total, failedMods = j.FailedMods.Select(f => new { id = f.Id, name = f.Name, reason = f.Reason }), exitCode = j.State == JobState.Failed ? 1 : (int?)null, started = j.Started, finished = j.Finished, errors = err, warnings = warn, error = j.Error };
    }

    private static object? UpdatesView(AppState st)
    {
        var u = ModManager.LastCheck(st.Ctx);
        return u is null ? null : new { @checked = u.Checked, updates = u.Updates.Select(x => new { id = x.Id, name = x.Name, title = x.Title, remote = x.Remote, local = x.Local, missing = x.Missing }) };
    }

    private static List<object> ModsView(AppState st)
    {
        var ctx = st.Ctx;
        var upd = ModManager.LastCheck(ctx)?.Updates.Select(u => u.Id).ToHashSet() ?? new();
        var installed = ModManager.InstalledVersions(ctx);
        return ctx.Profile.Mods.Select(m => (object)new
        {
            name = m.Name,
            id = m.WorkshopId ?? "",
            kind = m.Kind switch { ModKind.ServerOnly => "server", ModKind.Project => "project", _ => "workshop" },
            serverOnly = m.Kind == ModKind.ServerOnly || (m.Kind == ModKind.Project && m.ServerOnly),
            enabled = m.Enabled,
            installed = m.Kind == ModKind.Project ? ServerFiles.ProjectModBuilt(ctx, m) : Directory.Exists(Path.Combine(ctx.ModDir(m.Name), "addons")),
            update = m.WorkshopId != null && upd.Contains(m.WorkshopId),
            localUpdated = m.WorkshopId != null && installed.TryGetValue(m.WorkshopId, out var t) ? DateTimeOffset.FromUnixTimeSeconds(t).LocalDateTime : (DateTime?)null,
            source = m.Source,
        }).ToList();
    }

    private static object SettingsView(AppState st)
    {
        var ctx = st.Ctx; var p = ctx.Profile;
        var missions = Directory.Exists(ctx.MissionsDir) ? Directory.GetDirectories(ctx.MissionsDir).Select(Path.GetFileName).OrderBy(x => x).ToList() : new List<string?>();
        return new
        {
            values = ServerCfg.Effective(p.Settings),
            defaults = ServerCfg.Defaults(),
            identity = ServerCfg.Schema.Where(f => f.Identity).Select(f => f.Key),
            extra = p.Settings.Extra,
            preview = ServerCfg.Build(p.Settings),
            file = p.ConfigFile,
            missions,
            mods = ModsView(st),
            gameplayEnabled = GameplayDb.Enabled(ctx),
            gameplayOverridden = GameplayDb.Overridden,
            manager = new
            {
                mode = p.Mode,
                port = p.Port,
                autoRestartHours = p.Restart.EveryHours,
                restart = new { times = p.Restart.Times, everyHours = p.Restart.EveryHours, warnMinutes = p.Restart.WarnMinutes, kickMinutes = p.Restart.KickMinutes, message = p.Restart.Message, kickMessage = p.Restart.KickMessage, rconPort = p.Restart.RconPort },
                modsCheckHours = p.ModsCheckHours,
                modsChecked = ModManager.LastCheck(ctx)?.Checked,
                backupEveryHours = p.Backups.EveryHours,
                backupKeep = p.Backups.Keep,
                backupOnStart = p.Backups.OnStart,
                backupDir = ctx.BackupDir,
                serverDir = p.ServerDir,
                steamCmd = p.Steam.SteamCmdPath,
                steamUser = p.Steam.User,
                dayzToolsDir = p.Dev.DayZToolsDir,
                clientDir = p.Dev.ClientDir,
                consoleWindow = p.ConsoleWindow,
            },
        };
    }

    private static void SaveManager(AppState st, JsonElement b)
    {
        var errors = new List<string>();
        st.Ctx.Update(p =>
        {
            if (b.TryGetProperty("port", out var port))
            {
                var v = port.GetInt32();
                if (v < 1024 || v > 65000) throw new WardenException("badPort");
                p.Port = v;
            }
            if (b.TryGetProperty("restart", out var r) && r.ValueKind == JsonValueKind.Object)
            {
                var times = Arr(r, "times").Select(x => x.Trim()).Where(x => x.Length > 0).ToList();
                foreach (var t in times)
                    if (!TimeSpan.TryParse(t, CultureInfo.InvariantCulture, out var ts) || ts.TotalHours >= 24 || ts < TimeSpan.Zero) throw new WardenException("badTime");
                p.Restart.Times = times;
                p.Restart.EveryHours = Dbl(r, "everyHours") ?? 0;
                p.Restart.WarnMinutes = Arr(r, "warnMinutes").Select(x => int.TryParse(x, out var n) ? n : 0).Where(n => n > 0 && n <= 120).Distinct().OrderDescending().ToList();
                p.Restart.KickMinutes = (int)(Dbl(r, "kickMinutes") ?? 0);
                p.Restart.Message = Str(r, "message") ?? p.Restart.Message;
                p.Restart.KickMessage = Str(r, "kickMessage") ?? p.Restart.KickMessage;
            }
            if (Dbl(b, "modsCheckHours") is { } mc) p.ModsCheckHours = mc;
            if (Dbl(b, "backupEveryHours") is { } be) p.Backups.EveryHours = be;
            if (Dbl(b, "backupKeep") is { } bk) p.Backups.Keep = Math.Max(1, (int)bk);
            if (b.TryGetProperty("backupOnStart", out var bos)) p.Backups.OnStart = bos.ValueKind == JsonValueKind.True;
            if (Str(b, "serverDir") is { } sd) p.ServerDir = sd.Trim();
            if (Str(b, "steamCmd") is { } sc) p.Steam.SteamCmdPath = sc.Trim();
            if (Str(b, "steamUser") is { } su) p.Steam.User = su.Trim();
            if (Str(b, "dayzToolsDir") is { } dt) p.Dev.DayZToolsDir = dt.Trim();
            if (Str(b, "clientDir") is { } cd) p.Dev.ClientDir = cd.Trim();
            if (Str(b, "consoleWindow") is { } cw) p.ConsoleWindow = ServerWindow.Modes.Contains(cw) ? cw : throw new WardenException("badValue");
        });
        st.Ctx.Log.Info("Manager settings updated from the panel.");
        st.Host.Supervisor.ScheduleChanged();
    }

    private static object SetMode(AppState st, string mode)
    {
        if (mode is not ("dev" or "normal")) throw new WardenException("badMode");
        st.Ctx.Update(p => p.Mode = mode);
        st.Ctx.Log.Info($"Mode set to {mode} from the panel.");
        var rm = st.Host.ServerRunning ? st.Host.Supervisor.RunningMode : null;
        return new { msgKey = "modeSet", mode, needsRestart = rm != null && rm != mode };
    }

    private static object Action(AppState st, string name)
    {
        var h = st.Host; var ctx = h.Ctx; var sup = h.Supervisor;
        void NeedStopped() { if (h.ServerRunning) throw new WardenException("stopFirst"); }
        object Job(string kind, Func<Job, Task> work) { h.Jobs.Start(kind, kind, work); return new { msgKey = "jobStarted" }; }
        switch (name)
        {
            case "start":
                if (h.ServerRunning || sup.Desired) throw new WardenException("alreadyRunning");
                if (!File.Exists(ctx.ExePath)) throw new WardenException("noServerExe");
                ctx.Log.Info("Start requested from the panel.");
                sup.RequestStart();
                return new { msgKey = "starting" };
            case "stop":
                if (!h.ServerRunning && !sup.Desired) throw new WardenException("notRunning");
                ctx.Log.Info("Stop requested from the panel.");
                sup.RequestStop();
                return new { msgKey = "stopping" };
            case "restart":
                if (!h.ServerRunning) throw new WardenException("notRunning");
                sup.RequestRestart();
                return new { msgKey = "restarting" };
            case "kill":
                if (!h.ServerRunning) throw new WardenException("notRunning");
                ctx.Log.Warn("Kill requested from the panel.");
                sup.RequestKill();
                return new { msgKey = "killed" };
            case "update-server": NeedStopped(); return Job("updateServer", async j => { await SteamCmd.UpdateServerAsync(j, ctx, false); h.InvalidateVersions(); });
            case "validate-server": NeedStopped(); return Job("updateServer", async j => { await SteamCmd.UpdateServerAsync(j, ctx, true); h.InvalidateVersions(); });
            case "update-mods": NeedStopped(); return Job("updateMods", j => SteamCmd.UpdateModsAsync(j, ctx, h.Workshop));
            case "sync-mods": NeedStopped(); return Job("updateMods", j => { ModManager.Sync(ctx, j.Log); return Task.CompletedTask; });
            case "check-update": return Job("checkUpdate", async j => { await SteamCmd.CheckServerUpdateAsync(j, ctx); h.InvalidateVersions(); });
            case "check-mod-updates":
                return Job("checkModUpdates", async j =>
                {
                    var r = await ModManager.CheckAsync(ctx, h.Workshop, j.CancellationToken);
                    j.Log(r.Updates.Count == 0 ? "All mods are up to date." : "Updates: " + string.Join(", ", r.Updates.Select(u => u.Name)));
                });
            case "build": return Job("build", j => DevTools.BuildAsync(j, ctx));
            case "keys": return Job("keys", j => DevTools.CreateKeysAsync(j, ctx));
            case "link": return Job("link", j => { DevTools.Link(ctx, j.Log, false); return Task.CompletedTask; });
            case "client": DevTools.LaunchClient(ctx); return new { msgKey = "clientStarting" };
            case "doctor":
                return Job("doctor", j =>
                {
                    var (fails, _) = Doctor.Run(ctx, h.ServerRunning, j.Log);
                    if (fails > 0) throw new WardenException("doctorFailed", $"{fails} problem(s) found.");
                    return Task.CompletedTask;
                });
            case "open-folder":
                OpenFolder(Directory.Exists(ctx.ServerDir) ? ctx.ServerDir : st.Store.DataDir);
                return new { msgKey = "opened" };
            case "open-data":
                OpenFolder(st.Store.DataDir);
                return new { msgKey = "opened" };
            default: throw new WardenException("unknownAction", "Unknown action: " + name);
        }
    }

    public static void OpenFolder(string dir)
    {
        try
        {
            if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
            else if (OperatingSystem.IsMacOS()) Process.Start("open", dir);
            else Process.Start("xdg-open", dir);
        }
        catch { }
    }

    // ======================================================================= json helpers

    public static async Task<JsonElement> Body(HttpContext c)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(c.Request.Body);
            return doc.RootElement.Clone();
        }
        catch (JsonException) { return JsonDocument.Parse("{}").RootElement.Clone(); }
    }

    private static string? Str(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static bool Bool(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.True;
    private static double? Dbl(JsonElement e, string n)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(n, out var v)) return null;
        if (v.ValueKind == JsonValueKind.Number) return v.GetDouble();
        return v.ValueKind == JsonValueKind.String && double.TryParse(v.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : null;
    }
    private static IEnumerable<string> Arr(JsonElement e, string n) =>
        e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Array ? v.EnumerateArray().Select(x => x.ValueKind == JsonValueKind.String ? x.GetString() ?? "" : x.GetRawText()) : Enumerable.Empty<string>();
}
