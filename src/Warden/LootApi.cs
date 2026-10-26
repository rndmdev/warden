using System.Text.Json;
using Warden.Core.Loot;
using Warden.Core.Server;

namespace Warden;

/// <summary>Loot editor endpoints (types files of the active mission).</summary>
public static class LootApi
{
    public sealed record SaveRequest(Dictionary<string, string>? Versions, List<ChangeDto>? Changes);
    public sealed record ChangeDto(string File, string Name, LootType? Type, bool Delete, bool Add);

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/loot");

        api.MapGet("", () =>
        {
            var ctx = st.Ctx;
            if (!Directory.Exists(ctx.MissionDir)) throw new WardenException("lootNoMission", ctx.MissionDir);
            var (files, types) = LootDb.Load(ctx);
            return Results.Json(new
            {
                mission = ctx.Template,
                missionDir = ctx.MissionDir,
                running = st.Host.ServerRunning,
                files = files.Select(f => new { id = f.Id, rel = f.Rel, source = f.Source, count = f.Count, version = f.Version, errors = f.Errors }),
                limits = LootDb.Limits(ctx),
                types = types.Select(x => new
                {
                    file = x.File, name = x.Type.Name, nominal = x.Type.Nominal, lifetime = x.Type.Lifetime, restock = x.Type.Restock, min = x.Type.Min,
                    quantmin = x.Type.QuantMin, quantmax = x.Type.QuantMax, cost = x.Type.Cost, flags = x.Type.Flags, category = x.Type.Category,
                    usage = x.Type.Usage, value = x.Type.Value, tag = x.Type.Tag, extra = x.Type.Extra, layout = x.Type.Layout,
                }),
            }, Api.Json);
        });

        api.MapPost("/save", async (HttpContext c) =>
        {
            var req = await JsonSerializer.DeserializeAsync<SaveRequest>(c.Request.Body, Api.Json) ?? throw new WardenException("badValue");
            var changes = (req.Changes ?? new()).Select(x => new LootChange(x.File, x.Name, x.Type, x.Delete, x.Add)).ToList();
            if (changes.Count == 0) throw new WardenException("nothingSelected");
            var n = LootDb.Save(st.Ctx, changes, req.Versions ?? new());
            return Results.Json(new { msgKey = "lootSaved", saved = n, running = st.Host.ServerRunning });
        });

        api.MapGet("/history", () => Results.Json(LootDb.History(st.Ctx).Select(h => new { name = h.Name, file = h.File, time = h.Time, size = h.Size }), Api.Json));

        api.MapPost("/restore", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            LootDb.Restore(st.Ctx, b.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
            return Results.Json(new { msgKey = "lootRestored" });
        });
    }
}
