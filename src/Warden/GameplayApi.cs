using System.Text.Json;
using System.Text.Json.Nodes;
using Warden.Core.Gameplay;
using Warden.Core.Loot;
using Warden.Core.Server;

namespace Warden;

/// <summary>Gameplay page: cfggameplay.json of the active mission and its switch in the server cfg.</summary>
public static class GameplayApi
{
    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/gameplay");

        api.MapGet("", () =>
        {
            var ctx = st.Ctx;
            if (!Directory.Exists(ctx.MissionDir)) throw new WardenException("lootNoMission", ctx.MissionDir);
            var path = GameplayDb.FilePath(ctx);
            var exists = File.Exists(path);
            var f = exists ? new GameplayFile(path) : null;
            return Results.Json(new
            {
                mission = ctx.Template,
                vanillaMission = Missions.IsVanilla(ctx.Template),
                running = st.Host.ServerRunning,
                enabled = GameplayDb.Enabled(ctx),
                overridden = GameplayDb.Overridden,
                exists,
                rel = GameplayDb.FileName,
                version = f?.Version,
                errors = f?.Errors ?? new List<string>(),
                text = f?.Text,
                values = f?.Leaves.ToDictionary(l => l.Path, l => new { kind = l.Kind, value = l.Kind == "null" ? null : JsonNode.Parse(l.Literal) }),
                order = f?.Leaves.Select(l => l.Path),
                missing = f != null && f.Errors.Count == 0 ? GameplayDb.MissingFiles(ctx, f) : new List<string>(),
            }, Api.Json);
        });

        api.MapPost("/save", async (HttpContext c) =>
        {
            var body = await JsonNode.ParseAsync(c.Request.Body) as JsonObject ?? throw new WardenException("badValue");
            var version = body["version"]?.GetValue<string>();
            var changes = new Dictionary<string, JsonNode?>();
            if (body["changes"] is JsonObject ch) foreach (var (k, v) in ch) changes[k] = v?.DeepClone();
            if (changes.Count == 0) throw new WardenException("nothingSelected");
            var n = GameplayDb.Save(st.Ctx, changes, version);
            return Results.Json(new { msgKey = "lootSaved", saved = n, running = st.Host.ServerRunning });
        });

        api.MapPost("/enable", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var on = b.TryGetProperty("on", out var v) && v.ValueKind == JsonValueKind.True;
            GameplayDb.SetEnabled(st.Ctx, on);
            return Results.Json(new { ok = true, enabled = on, running = st.Host.ServerRunning });
        });

        api.MapGet("/history", () => Results.Json(GameplayDb.History(st.Ctx).Select(h => new { name = h.Name, file = GameplayDb.FileName, time = h.Time, size = h.Size }), Api.Json));

        api.MapPost("/restore", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            GameplayDb.Restore(st.Ctx, b.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
            return Results.Json(new { msgKey = "lootRestored" });
        });

        api.MapGet("/globals", () =>
        {
            var ctx = st.Ctx;
            if (!Directory.Exists(ctx.MissionDir)) throw new WardenException("lootNoMission", ctx.MissionDir);
            var path = GlobalsDb.FilePath(ctx);
            var exists = File.Exists(path);
            var f = exists ? new GlobalsFile(path) : null;
            return Results.Json(new
            {
                mission = ctx.Template,
                vanillaMission = Missions.IsVanilla(ctx.Template),
                running = st.Host.ServerRunning,
                exists,
                rel = GlobalsDb.RelPath,
                version = f?.Version,
                errors = f?.Errors ?? new List<string>(),
                text = f?.Text,
                vars = f?.Vars.Select(v => new { name = v.Name, type = v.Type, value = v.Value }),
            }, Api.Json);
        });

        api.MapPost("/globals/save", async (HttpContext c) =>
        {
            var body = await JsonNode.ParseAsync(c.Request.Body) as JsonObject ?? throw new WardenException("badValue");
            var version = body["version"]?.GetValue<string>();
            var changes = new Dictionary<string, string>();
            if (body["changes"] is JsonObject ch)
            {
                foreach (var (k, v) in ch)
                {
                    if (v is not JsonValue jv) throw new WardenException("badValue", k);
                    changes[k] = jv.GetValueKind() switch
                    {
                        JsonValueKind.String => jv.GetValue<string>(),
                        JsonValueKind.Number => jv.ToJsonString(),
                        JsonValueKind.True => "1",
                        JsonValueKind.False => "0",
                        _ => throw new WardenException("badValue", k),
                    };
                }
            }
            if (changes.Count == 0) throw new WardenException("nothingSelected");
            var n = GlobalsDb.Save(st.Ctx, changes, version);
            return Results.Json(new { msgKey = "lootSaved", saved = n, running = st.Host.ServerRunning });
        });

        api.MapGet("/globals/history", () => Results.Json(GlobalsDb.History(st.Ctx).Select(h => new { name = h.Name, file = GlobalsDb.FileName, time = h.Time, size = h.Size }), Api.Json));

        api.MapPost("/globals/restore", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            GlobalsDb.Restore(st.Ctx, b.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
            return Results.Json(new { msgKey = "lootRestored" });
        });
    }
}
