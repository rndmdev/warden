using System.Text.Json;
using Warden.Core.Server;

namespace Warden;

/// <summary>Passive anti-cheat and anti-dupe alerts API (manual admin review, zero auto-bans).</summary>
public static class AntiCheatApi
{
    private static string S(JsonElement e, string n) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/anticheat");

        api.MapGet("", (int? limit, string? status, string? severity, string? category, string? steam64, string? q) =>
        {
            var store = st.Host.AntiCheat.Store;
            var items = store.Query(limit ?? 200, status, severity, category, steam64, q);
            return Results.Json(new
            {
                openCount = store.OpenCount(),
                openHighCount = store.OpenHighCount(),
                items,
            }, Api.Json);
        });

        api.MapPost("/status", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var id = S(b, "id");
            var status = S(b, "status");
            string? note = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("adminNote", out var nv) && nv.ValueKind == JsonValueKind.String
                ? nv.GetString()
                : null;
            if (!st.Host.AntiCheat.Store.SetStatus(id, status, note))
                throw new WardenException("badValue", "Invalid alert id or status.");
            return Results.Json(new
            {
                msgKey = "saved",
                openCount = st.Host.AntiCheat.Store.OpenCount(),
            }, Api.Json);
        });
    }
}
