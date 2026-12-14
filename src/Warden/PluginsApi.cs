using System.Text.Json;
using Warden.Core.Plugins;

namespace Warden;

/// <summary>HTTP API for discovering Vatra plugins and editing their JSON configs in profiles/Vatra/.</summary>
public static class PluginsApi
{
    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/plugins");

        api.MapGet("", () => Results.Json(new
        {
            bridge = BridgeApi.BridgeView(st),
            plugins = PluginStore.Discover(st.Ctx, st.Host.Bridge),
            profilesDir = PluginStore.RootDir(st.Ctx),
        }, Api.Json));

        api.MapGet("/{id}/config", (string id, string? file) =>
        {
            var data = PluginStore.ReadConfig(st.Ctx, id, file ?? "config.json");
            return Results.Json(data, Api.Json);
        });

        api.MapPost("/{id}/config", async (HttpContext c, string id) =>
        {
            var b = await Api.Body(c);
            var file = Str(b, "file") ?? "config.json";
            var content = Str(b, "content") ?? "";
            var reload = b.ValueKind == JsonValueKind.Object && b.TryGetProperty("reload", out var r) && r.ValueKind == JsonValueKind.True;
            var saved = PluginStore.WriteConfig(st.Ctx, id, file, content);
            object? cmd = null;
            if (reload && st.Host.Bridge.GetSnapshot().Online)
                cmd = st.Host.Bridge.Enqueue("reload", id, file);
            return Results.Json(new
            {
                msgKey = cmd != null ? "pluginSavedReload" : "pluginSaved",
                data = saved,
                command = cmd,
            }, Api.Json);
        });

        api.MapPost("/{id}/reload", (string id) =>
        {
            var cmd = st.Host.Bridge.Enqueue("reload", id, "");
            return Results.Json(new { msgKey = "bridgeSent", command = cmd }, Api.Json);
        });

        api.MapPost("/Core/init", () =>
        {
            var data = PluginStore.EnsureDefaultCoreConfig(st.Ctx);
            return Results.Json(new { msgKey = "pluginSaved", data }, Api.Json);
        });
    }

    private static string? Str(JsonElement e, string n) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
