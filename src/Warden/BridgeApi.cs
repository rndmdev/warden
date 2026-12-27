using System.Text.Json;
using Warden.Core.Bridge;

namespace Warden;

/// <summary>HTTP API for @WardenBridge (server-to-Warden telemetry/commands) and Bridge UI controls.</summary>
public static class BridgeApi
{
    public static void Map(WebApplication app, AppState st)
    {
        // Server-to-Warden routes (authenticated with per-server bridge token, NOT X-Warden-Token)
        var bridge = app.MapGroup("/api/bridge");

        bridge.MapPost("/heartbeat", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var hb = await JsonSerializer.DeserializeAsync<BridgeHeartbeat>(c.Request.Body, BridgeModelsJson.Options) ?? new BridgeHeartbeat();
            st.Host.Bridge.RecordHeartbeat(hb);
            st.Host.AntiCheat.OnHeartbeat(hb);
            return Results.Json(new { ok = true, serverTime = DateTime.UtcNow.ToString("O") }, Api.Json);
        });

        bridge.MapPost("/player-snapshot", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var snap = await JsonSerializer.DeserializeAsync<BridgePlayerSnapshot>(c.Request.Body, BridgeModelsJson.Options);
            var ok = snap != null && st.Host.Bridge.RecordPlayerSnapshot(snap);
            if (ok && snap != null) st.Host.AntiCheat.OnPlayerSnapshot(snap);
            return Results.Json(new { ok }, Api.Json);
        });

        bridge.MapPost("/world-bases", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var payload = await JsonSerializer.DeserializeAsync<BridgeWorldBasesPayload>(c.Request.Body, BridgeModelsJson.Options);
            if (payload is null) return Results.Json(new { ok = false }, Api.Json);
            st.Host.Bases.RecordWorldScan(payload);
            return Results.Json(new { ok = true }, Api.Json);
        });

        bridge.MapPost("/base-events", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var batch = await JsonSerializer.DeserializeAsync<BridgeBaseEventsBatch>(c.Request.Body, BridgeModelsJson.Options);
            var count = batch != null ? st.Host.Bases.RecordBaseEvents(batch) : 0;
            if (batch != null) st.Host.AntiCheat.OnBaseEvents(batch);
            return Results.Json(new { ok = true, recorded = count }, Api.Json);
        });

        bridge.MapPost("/container-snapshot", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var snap = await JsonSerializer.DeserializeAsync<BridgeContainerSnapshot>(c.Request.Body, BridgeModelsJson.Options);
            if (snap is null) return Results.Json(new { ok = false }, Api.Json);
            st.Host.Bases.RecordContainerSnapshot(snap);
            st.Host.AntiCheat.OnContainerSnapshot(snap);
            return Results.Json(new { ok = true }, Api.Json);
        });

        bridge.MapPost("/ac-events", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var batch = await JsonSerializer.DeserializeAsync<BridgeCombatBatch>(c.Request.Body, BridgeModelsJson.Options);
            if (batch != null) st.Host.AntiCheat.OnCombatEvents(batch);
            return Results.Json(new { ok = true }, Api.Json);
        });

        bridge.MapPost("/poll", (HttpContext c, int? max) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var cmds = st.Host.Bridge.PollPending(max ?? 10);
            return Results.Json(new
            {
                ok = true,
                commands = cmds.Select(x => new { id = x.Id, cmd = x.Cmd, plugin = x.Plugin, payload = x.Payload }),
            }, Api.Json);
        });

        bridge.MapPost("/ack", async (HttpContext c) =>
        {
            if (!Authorized(c, st)) return Results.Unauthorized();
            var ack = await JsonSerializer.DeserializeAsync<BridgeAck>(c.Request.Body, BridgeModelsJson.Options) ?? new BridgeAck();
            var found = st.Host.Bridge.Ack(ack);
            return Results.Json(new { ok = found }, Api.Json);
        });

        // UI-to-Warden routes (protected by X-Warden-Token middleware)
        var ui = app.MapGroup("/api/plugins/bridge");

        ui.MapGet("", () => Results.Json(BridgeView(st), Api.Json));

        ui.MapPost("/setup", () =>
        {
            var path = st.Host.Bridge.WriteModConfig(st.Port);
            return Results.Json(new { msgKey = "bridgeConfigured", path, bridge = BridgeView(st) }, Api.Json);
        });

        ui.MapPost("/command", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var cmd = Str(b, "cmd") ?? "";
            var plugin = Str(b, "plugin") ?? "";
            var payload = Str(b, "payload") ?? "";
            var item = st.Host.Bridge.Enqueue(cmd, plugin, payload);
            return Results.Json(new { msgKey = "bridgeSent", command = item }, Api.Json);
        });
    }

    public static object BridgeView(AppState st)
    {
        var snap = st.Host.Bridge.GetSnapshot();
        var (exists, configured, cfgPath) = st.Host.Bridge.ModConfigStatus(st.Port);
        var modInstalled = st.Ctx.Profile.Mods.Any(m =>
            m.Enabled && m.Name.TrimStart('@').Equals("WardenBridge", StringComparison.OrdinalIgnoreCase));
        return new
        {
            online = snap.Online,
            lastHeartbeat = snap.LastHeartbeat,
            bridgeVersion = snap.BridgeVersion,
            serverFps = snap.ServerFps,
            gameTime = snap.GameTime,
            entitiesCount = snap.EntitiesCount,
            players = snap.Players,
            plugins = snap.Plugins,
            commands = snap.Commands.Take(20),
            modEnabled = modInstalled,
            configExists = exists,
            configured,
            configPath = cfgPath,
            endpoint = $"http://127.0.0.1:{st.Port}/api/bridge",
        };
    }

    private static bool Authorized(HttpContext c, AppState st)
    {
        var tok = c.Request.Headers["X-Bridge-Token"].FirstOrDefault() ?? c.Request.Query["token"].FirstOrDefault();
        return st.Host.Bridge.VerifyToken(tok);
    }

    private static string? Str(JsonElement e, string n) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
