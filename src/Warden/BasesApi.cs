using System.Text.Json;
using Warden.Core.Server;

namespace Warden;

/// <summary>Bases tab API: world scan, registered vs unregistered clustering, interactive map, build/container audit and live container inspection.</summary>
public static class BasesApi
{
    private static string S(JsonElement e, string n) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/bases");

        api.MapGet("", () => Results.Json(st.Host.Bases.BuildSummary(), Api.Json));

        api.MapGet("/events", (int? limit, string? baseId, string? steam64, string? kind, string? q) =>
        {
            var items = st.Host.Bases.Audit.Query(limit ?? 200, baseId, steam64, kind, q);
            return Results.Json(new { items }, Api.Json);
        });

        api.MapGet("/{id}/detail", (string id) =>
        {
            var detail = st.Host.Bases.GetBaseDetail(id);
            if (detail is null) throw new WardenException("bsNotFound", "Base not found.");
            return Results.Json(detail, Api.Json);
        });

        api.MapPost("/scan", async () =>
        {
            if (!st.Host.Bridge.GetSnapshot().Online) throw new WardenException("plBridgeOff");
            var before = st.Host.Bases.BuildSummary().LastScanAtUtc;
            var cmd = await st.Host.Bridge.EnqueueAndWaitAsync("scan_bases", "", "", 4000);
            // Wait briefly for the async POST /api/bridge/world-bases to land
            var deadline = DateTime.UtcNow.AddMilliseconds(1500);
            while (DateTime.UtcNow < deadline)
            {
                var cur = st.Host.Bases.BuildSummary().LastScanAtUtc;
                if (cur != null && cur != before) break;
                await Task.Delay(120);
            }
            return Results.Json(new
            {
                ok = cmd.Acked && cmd.Ok,
                message = cmd.Acked ? cmd.ResultMessage : "Bridge command timed out",
                summary = st.Host.Bases.BuildSummary(),
            }, Api.Json);
        });

        api.MapPost("/inspect-container", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var containerId = S(b, "containerId").Trim();
            if (!containerId.Contains(':')) throw new WardenException("badValue", "Invalid container id.");
            if (!st.Host.Bridge.GetSnapshot().Online) throw new WardenException("plBridgeOff");

            var requestedAt = DateTime.UtcNow;
            var cmd = await st.Host.Bridge.EnqueueAndWaitAsync("inspect_container", "", containerId, 4000);
            if (!(cmd.Acked && cmd.Ok))
            {
                return Results.Json(new
                {
                    ok = false,
                    message = cmd.Acked ? (cmd.ResultMessage ?? "Failed") : "Bridge command timed out",
                    snapshot = st.Host.Bases.GetContainerSnapshot(containerId),
                }, Api.Json);
            }

            // Wait briefly for the async POST /api/bridge/container-snapshot to arrive
            var deadline = DateTime.UtcNow.AddMilliseconds(1800);
            while (DateTime.UtcNow < deadline)
            {
                var snap = st.Host.Bases.GetContainerSnapshot(containerId);
                if (snap != null && snap.CapturedAtUtc >= requestedAt.AddSeconds(-1))
                {
                    return Results.Json(new { ok = true, message = cmd.ResultMessage, snapshot = snap }, Api.Json);
                }
                await Task.Delay(120);
            }

            return Results.Json(new
            {
                ok = true,
                message = cmd.ResultMessage,
                snapshot = st.Host.Bases.GetContainerSnapshot(containerId),
            }, Api.Json);
        });
    }
}
