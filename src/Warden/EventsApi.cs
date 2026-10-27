using System.Text.Json;
using Warden.Core.Events;
using Warden.Core.Server;

namespace Warden;

/// <summary>Events editor endpoints (db/events.xml and mod events files of the active mission).</summary>
public static class EventsApi
{
    public sealed record SaveRequest(Dictionary<string, string>? Versions, List<ChangeDto>? Changes);
    public sealed record ChangeDto(string File, string Name, DzEvent? Event, bool Delete, bool Add);

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/events");

        api.MapGet("", () =>
        {
            var ctx = st.Ctx;
            if (!Directory.Exists(ctx.MissionDir)) throw new WardenException("lootNoMission", ctx.MissionDir);
            var (files, events) = EventsDb.Load(ctx);
            return Results.Json(new
            {
                mission = ctx.Template,
                vanillaMission = Warden.Core.Loot.Missions.IsVanilla(ctx.Template),
                running = st.Host.ServerRunning,
                files = files.Select(f => new { id = f.Id, rel = f.Rel, source = f.Source, count = f.Count, version = f.Version, errors = f.Errors }),
                spawns = EventsDb.SpawnCounts(ctx),
                events = events.Select(x => new { file = x.File, ev = x.Event }),
            }, Api.Json);
        });

        api.MapPost("/save", async (HttpContext c) =>
        {
            var req = await JsonSerializer.DeserializeAsync<SaveRequest>(c.Request.Body, Api.Json) ?? throw new WardenException("badValue");
            var changes = (req.Changes ?? new()).Select(x => new EventChange(x.File, x.Name, x.Event, x.Delete, x.Add)).ToList();
            if (changes.Count == 0) throw new WardenException("nothingSelected");
            st.Host.InvalidateVanilla();
            var n = EventsDb.Save(st.Ctx, changes, req.Versions ?? new());
            return Results.Json(new { msgKey = "lootSaved", saved = n, running = st.Host.ServerRunning });
        });

        api.MapGet("/history", () => Results.Json(EventsDb.History(st.Ctx).Select(h => new { name = h.Name, file = h.File, time = h.Time, size = h.Size }), Api.Json));

        api.MapPost("/restore", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            st.Host.InvalidateVanilla();
            EventsDb.Restore(st.Ctx, b.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
            return Results.Json(new { msgKey = "lootRestored" });
        });
    }
}
