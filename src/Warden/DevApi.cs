using System.Text.Json;
using Warden.Core.Config;
using Warden.Core.Dev;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden;

/// <summary>Modder tools: getting ready (work drive, game data, template, import), Workbench and Workshop publishing.</summary>
public static class DevApi
{
    private static string S(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    private static int I(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : 0;

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/dev");
        object Job(string kind, Func<Warden.Core.Jobs.Job, Task> work) { var j = st.Host.Jobs.Start(kind, kind, work); return new { msgKey = "jobStarted", jobId = j.Id }; }

        api.MapGet("/setup", () =>
        {
            var r = DevSetup.Check(st.Ctx);
            return Results.Json(new
            {
                windows = OperatingSystem.IsWindows(),
                steam = new { installed = r.SteamInstalled, running = r.SteamRunning, user = r.SteamUser },
                game = new { dir = r.GameDir, diag = r.Diag },
                tools = new { dir = r.ToolsDir, workbench = r.WorkbenchExe, workDrive = r.WorkDriveExe },
                drive = new { folder = r.WorkDir, letter = r.Letter, mountedTo = r.MountedTo, mounted = r.Mounted, elsewhere = r.MountedElsewhere, suggested = r.SuggestedWorkDir },
                data = new { has = r.Data.Has, at = r.Data.At, gameAt = r.Data.GameAt, outdated = r.Data.Outdated, partial = r.Data.Partial },
                keys = new { has = r.Keys, dir = r.KeysDir },
                projects = r.Projects,
                found = r.OnDrive.Select(f => new { name = f.Name, path = f.Path }),
                running = st.Host.ServerRunning,
                diag = new { server = DevRun.DiagState().Server, client = DevRun.DiagState().Client, profiles = DevRun.DiagProfiles(st.Ctx) },
                checks = st.Ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project).ToDictionary(m => m.Name,
                    m => ModCheck.Check(st.Ctx, m).Select(i => new { key = i.Key, error = i.Error, detail = i.Detail })),
            }, Api.Json);
        });

        api.MapPost("/drive/mount", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var folder = S(b, "folder").Trim(); var letter = S(b, "letter").Trim();
            if (folder.Length == 0) throw new WardenException("badValue");
            return Results.Json(Job("workdrive", async j => { await WorkDrive.MountAsync(j, st.Ctx, folder, letter.Length > 0 ? letter : "P"); DevSetup.LinkProjects(st.Ctx, j.Log); }));
        });
        api.MapPost("/drive/unmount", () => Results.Json(Job("workdrive", j => WorkDrive.UnmountAsync(j, st.Ctx))));
        api.MapPost("/drive/extract", () => Results.Json(Job("extract", j => WorkDrive.ExtractAsync(j, st.Ctx))));
        api.MapPost("/drive/link", () =>
        {
            var lines = new List<string>();
            var n = DevSetup.LinkProjects(st.Ctx, lines.Add);
            foreach (var l in lines) st.Ctx.Log.Info(l);
            return Results.Json(new { msgKey = "devLinked", n });
        });

        api.MapPost("/template", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var dir = DevSetup.CreateFromTemplate(st.Ctx, S(b, "name"), S(b, "author"));
            return Results.Json(new { msgKey = "devCreated", dir });
        });
        api.MapPost("/import", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var serverOnly = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("serverOnly", out var so) && so.ValueKind == JsonValueKind.True;
            ModManager.AddProject(st.Ctx, S(b, "name"), S(b, "path"), serverOnly);
            return Results.Json(new { msgKey = "devImported" });
        });

        api.MapPost("/workbench", () => { DevRun.Workbench(st.Ctx); return Results.Json(new { msgKey = "devWorkbench" }); });
        api.MapPost("/cycle", () => Results.Json(Job("cycle", j => DevRun.FullCycleAsync(j, st.Ctx, st.Host.Supervisor))));
        api.MapPost("/diag/start", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var client = !(b.ValueKind == JsonValueKind.Object && b.TryGetProperty("client", out var v) && v.ValueKind == JsonValueKind.False);
            if (st.Host.ServerRunning || st.Host.Supervisor.Desired) throw new WardenException("stopFirst");
            return Results.Json(Job("diag", j => DevRun.StartDiagAsync(j, st.Ctx, st.Host.Supervisor, client)));
        });
        api.MapPost("/diag/stop", () => { DevRun.StopDiag(st.Ctx); return Results.Json(new { msgKey = "devDiagStopped" }); });
        api.MapGet("/checks", () => Results.Json(st.Ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project).ToDictionary(m => m.Name,
            m => ModCheck.Check(st.Ctx, m).Select(i => new { key = i.Key, error = i.Error, detail = i.Detail })), Api.Json));

        api.MapGet("/workshop", (string name) =>
        {
            var m = WorkshopUpload.Project(st.Ctx, name);
            var p = m.Publish ?? new PublishInfo { Title = m.Name.TrimStart('@') };
            return Results.Json(new
            {
                name = m.Name, built = ServerFiles.ProjectModBuilt(st.Ctx, m), dir = st.Ctx.ModDir(m.Name),
                id = p.Id, title = p.Title, description = p.Description, preview = p.Preview ?? WorkshopUpload.AutoPreview(m), visibility = p.Visibility, lastUpload = p.LastUpload,
                issues = WorkshopUpload.Check(st.Ctx, new ModEntry { Name = m.Name, Kind = m.Kind, Source = m.Source, Publish = p })
                    .Select(i => new { key = i.Key, blocking = i.Blocking, detail = i.Detail }),
                user = st.Ctx.Profile.Steam.User,
            }, Api.Json);
        });
        api.MapPost("/workshop/save", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            WorkshopUpload.Save(st.Ctx, S(b, "name"), new PublishInfo
            {
                Id = S(b, "id"), Title = S(b, "title"), Description = S(b, "description"), Preview = S(b, "preview"), Visibility = I(b, "visibility"),
            });
            return Results.Json(new { msgKey = "saved" });
        });
        api.MapPost("/workshop/upload", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var name = S(b, "name"); var note = S(b, "changeNote");
            var m = WorkshopUpload.Project(st.Ctx, name);
            var blocking = WorkshopUpload.Check(st.Ctx, m).FirstOrDefault(i => i.Blocking);
            if (blocking != null) throw new WardenException(blocking.Key, blocking.Detail);
            return Results.Json(Job("workshop", j => WorkshopUpload.UploadAsync(j, st.Ctx, name, note)));
        });
    }
}
