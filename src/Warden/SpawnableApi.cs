using System.Text.Json;
using Warden.Core.Loot;
using Warden.Core.Server;
using Warden.Core.Spawnable;

namespace Warden;

/// <summary>"Item contents" editor endpoints: cfgspawnabletypes.xml and cfgrandompresets.xml of the active mission.</summary>
public static class SpawnableApi
{
    public sealed record SaveRequest(Dictionary<string, string>? Versions, List<ChangeDto>? Changes);
    public sealed record ChangeDto(string File, int? Idx, string? Name, CeNode? Node, bool Delete);

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/spawnable");

        api.MapGet("", () =>
        {
            var ctx = st.Ctx;
            if (!Directory.Exists(ctx.MissionDir)) throw new WardenException("lootNoMission", ctx.MissionDir);
            var (files, nodes) = SpawnableDb.Load(ctx);
            // category and nominal of each class from types.xml: filters, suggestions and "is it in the loot table"
            var loot = new Dictionary<string, object?[]>(StringComparer.Ordinal);
            try { foreach (var (_, t) in LootDb.Load(ctx).Types) loot[t.Name] = new object?[] { t.Category, t.Nominal }; } catch { }
            return Results.Json(new
            {
                mission = ctx.Template,
                vanillaMission = Missions.IsVanilla(ctx.Template),
                running = st.Host.ServerRunning,
                files = files.Select(f => new { id = f.Id, rel = f.Rel, kind = f.Kind, source = f.Source, count = f.Count, version = f.Version, strict = f.Strict, errors = f.Errors }),
                nodes = nodes.Select(x => new { file = x.File, idx = x.Idx, node = x.Node }),
                loot,
            }, Api.Json);
        });

        api.MapPost("/save", async (HttpContext c) =>
        {
            var req = await JsonSerializer.DeserializeAsync<SaveRequest>(c.Request.Body, Api.Json) ?? throw new WardenException("badValue");
            var changes = (req.Changes ?? new()).Select(x => new SpawnableChange(x.File, x.Idx, x.Name ?? "", x.Node, x.Delete)).ToList();
            if (changes.Count == 0) throw new WardenException("nothingSelected");
            st.Host.InvalidateVanilla();
            var n = SpawnableDb.Save(st.Ctx, changes, req.Versions ?? new());
            return Results.Json(new { msgKey = "lootSaved", saved = n, running = st.Host.ServerRunning });
        });

        api.MapGet("/history", () => Results.Json(SpawnableDb.History(st.Ctx).Select(h => new { name = h.Name, file = h.File, time = h.Time, size = h.Size }), Api.Json));

        api.MapPost("/restore", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            st.Host.InvalidateVanilla();
            SpawnableDb.Restore(st.Ctx, b.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
            return Results.Json(new { msgKey = "lootRestored" });
        });
    }
}
