using System.Text.Json;
using Warden.Core.Expansion;

namespace Warden;

/// <summary>HTTP API for auto-detected @DayZ-Expansion-AI settings, patrols, locations and loadouts.</summary>
public static class ExpansionAiApi
{
    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/expansion-ai");

        api.MapGet("", () => Results.Json(ExpansionAiStore.Detect(st.Ctx), Api.Json));

        api.MapGet("/file", (string kind, string? file) =>
        {
            var data = ExpansionAiStore.Read(st.Ctx, kind, file);
            return Results.Json(data, Api.Json);
        });

        api.MapPost("/file", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var kind = Str(b, "kind") ?? "";
            var file = Str(b, "file");
            var content = Str(b, "content") ?? "";
            var saved = ExpansionAiStore.Write(st.Ctx, kind, file, content);
            return Results.Json(new { msgKey = "expAiSaved", data = saved }, Api.Json);
        });

        api.MapPost("/loadout/delete", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var file = Str(b, "file");
            ExpansionAiStore.DeleteLoadout(st.Ctx, file);
            return Results.Json(new { msgKey = "expAiDeleted" }, Api.Json);
        });
    }

    private static string? Str(JsonElement e, string n) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
