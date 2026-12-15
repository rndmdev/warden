using Warden.Core.GameData;

namespace Warden;

/// <summary>Item tooltips: class info from the game files and pictures (own folder, DayZ Wiki).</summary>
public static class ItemsApi
{
    public static readonly ItemService Service = new();

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/items");

        api.MapGet("/status", () =>
        {
            var (state, items, errors, error) = Service.Index(st.Ctx);
            return Results.Json(new { state, count = items?.Count ?? 0, errors, error, wiki = st.Store.Current.ItemImagesFromWiki, imagesDir = ItemService.UserDir(st.Store.DataDir) }, Api.Json);
        });

        // ?c=AKM,Mag_AKM_30Rnd (up to 60 classes)
        api.MapGet("/info", (string? c) =>
        {
            var (state, items, _, _) = Service.Index(st.Ctx);
            var res = new Dictionary<string, ItemInfo?>();
            foreach (var cls in (c ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct().Take(60))
                res[cls] = items != null && items.TryGetValue(cls, out var i) ? i : null;
            return Results.Json(new { state, items = res }, Api.Json);
        });

        api.MapGet("/search", (string? q, int? limit) =>
        {
            var (state, items, _, _) = Service.Index(st.Ctx);
            var query = (q ?? "").Trim();
            var cap = Math.Clamp(limit ?? 40, 1, 100);
            if (items == null || items.Count == 0)
                return Results.Json(new { state, items = Array.Empty<object>() }, Api.Json);

            var list = items.Values
                .Where(i => string.IsNullOrEmpty(query)
                    || i.Class.Contains(query, StringComparison.OrdinalIgnoreCase)
                    || (i.Name != null && i.Name.Contains(query, StringComparison.OrdinalIgnoreCase)))
                .OrderBy(i => string.IsNullOrEmpty(query) ? 1 : i.Class.StartsWith(query, StringComparison.OrdinalIgnoreCase) ? 0 : 1)
                .ThenBy(i => i.Class, StringComparer.OrdinalIgnoreCase)
                .Take(cap)
                .Select(i => new { cls = i.Class, name = i.Name ?? "", source = i.Source })
                .ToList();

            return Results.Json(new { state, items = list }, Api.Json);
        });

        api.MapGet("/img/{cls}", async (string cls, HttpContext c) =>
        {
            if (!ItemService.SafeClass(cls)) return Results.NotFound();
            var (path, from) = await Service.Image(st.Ctx, st.Store.DataDir, cls, st.Store.Current.ItemImagesFromWiki, c.RequestAborted);
            if (path == null) return Results.NotFound();
            var type = Path.GetExtension(path).ToLowerInvariant() switch { ".png" => "image/png", ".webp" => "image/webp", ".gif" => "image/gif", _ => "image/jpeg" };
            c.Response.Headers.CacheControl = "private, max-age=3600";
            c.Response.Headers["X-Image-From"] = from;
            return Results.File(path, type);
        });

        api.MapPost("/wiki", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var on = b.TryGetProperty("on", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.True;
            st.Store.Update(x => x.ItemImagesFromWiki = on);
            if (b.TryGetProperty("clear", out var cl) && cl.ValueKind == System.Text.Json.JsonValueKind.True) ItemService.ClearCache(st.Ctx);
            return Results.Json(new { ok = true, wiki = on });
        });
    }
}
