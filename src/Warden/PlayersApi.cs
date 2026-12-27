using System.Globalization;
using System.Text.Json;
using Warden.Core.Roster;
using Warden.Core.Server;

namespace Warden;

/// <summary>Players page: online list, detailed inspector, rankings, history, kick / ban / message, permanent ban history, admin actions, BattlEye bans and whitelist.txt.</summary>
public static class PlayersApi
{
    private static string S(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    private static bool B(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.True;
    private static int I(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : 0;
    private static long L(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var l) ? l : 0;
    private static double D(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : 0;

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/players");

        api.MapGet("", async (bool? refresh) =>
        {
            if (refresh == true) await st.Host.Roster.PollAsync(force: true);
            var overview = await st.Host.Inspector.GetOverviewAsync();
            return Results.Json(overview, Api.Json);
        });

        api.MapGet("/rankings", (string? sort) =>
        {
            var rows = st.Host.Inspector.GetRankings(sort);
            return Results.Json(new { sort = (sort ?? "wealth").ToLowerInvariant(), items = rows }, Api.Json);
        });

        api.MapGet("/{id}/detail", (string id) =>
        {
            var detail = st.Host.Inspector.GetPlayerDetail(id);
            if (detail is null) throw new WardenException("plUnknown");
            return Results.Json(detail, Api.Json);
        });

        app.MapGet("/api/chat", (long? after) =>
        {
            var c = st.Host.Roster.Chat;
            return Results.Json(new
            {
                state = c.State, error = c.Error, rcon = st.Host.Roster.RconState,
                lines = c.Since(after ?? 0).Select(l => new { id = l.Id, time = l.Time, kind = l.Kind, channel = l.Channel, name = l.Name, text = l.Text }),
            }, Api.Json);
        });
        app.MapPost("/api/chat/say", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var guid = S(b, "guid");
            await st.Host.Roster.SayAsync(string.IsNullOrEmpty(guid) ? null : guid, S(b, "text"));
            return Results.Json(new { msgKey = "plSaid" });
        });

        api.MapPost("/kick", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            await st.Host.Roster.KickAsync(S(b, "guid"), S(b, "reason"));
            return Results.Json(new { msgKey = "plKicked" });
        });

        api.MapPost("/say", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            await st.Host.Roster.SayAsync(S(b, "guid"), S(b, "text"));
            return Results.Json(new { msgKey = "plSaid" });
        });

        api.MapPost("/ban", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var note = S(b, "note");
            var alertId = S(b, "alertId");
            var guid = await st.Host.Roster.BanAsync(
                S(b, "target"),
                I(b, "minutes"),
                S(b, "reason"),
                string.IsNullOrWhiteSpace(note) ? null : note,
                string.IsNullOrWhiteSpace(alertId) ? null : alertId);
            return Results.Json(new { msgKey = "plBanned", guid, running = st.Host.ServerRunning });
        });

        api.MapPost("/unban", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var reason = S(b, "reason");
            await st.Host.Roster.UnbanAsync(S(b, "target"), string.IsNullOrWhiteSpace(reason) ? null : reason);
            return Results.Json(new { msgKey = "plUnbanned" });
        });

        api.MapPost("/ban-history/note", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            if (!st.Host.Roster.BanHistory.UpdateNote(S(b, "id"), S(b, "note")))
                throw new WardenException("plUnknown");
            return Results.Json(new { msgKey = "saved" });
        });

        api.MapPost("/action", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var action = S(b, "action").Trim().ToLowerInvariant();
            var steam64 = S(b, "steam64").Trim();
            var guid = S(b, "guid").Trim();
            var rec = !string.IsNullOrEmpty(guid) ? st.Host.Roster.Book.Get(guid) : (!string.IsNullOrEmpty(steam64) ? st.Host.Roster.Book.BySteam(steam64) : null);
            if (string.IsNullOrEmpty(steam64)) steam64 = rec?.Steam64 ?? "";
            if (string.IsNullOrEmpty(guid)) guid = rec?.Guid ?? (BeText.IsSteam64(steam64) ? BeText.GuidFromSteam64(steam64) : "");
            var targetName = rec?.Name ?? steam64;

            if (!BeText.IsSteam64(steam64)) throw new WardenException("plBadSteam");

            var bridgeSnap = st.Host.Bridge.GetSnapshot();
            var isLiveOnBridge = bridgeSnap.Online && bridgeSnap.Players.Any(p => string.Equals(p.SteamId, steam64, StringComparison.OrdinalIgnoreCase));

            if (action == "adjust_balance")
            {
                var delta = L(b, "delta");
                if (delta == 0) throw new WardenException("badValue", "Delta cannot be zero.");
                if (isLiveOnBridge)
                {
                    if (delta > int.MaxValue || delta < -(long)int.MaxValue)
                        throw new WardenException("badValue", $"Delta exceeds 32-bit integer range ({int.MaxValue}).");
                    var cmd = await st.Host.Bridge.EnqueueAndWaitAsync("adjust_balance", "Economy", $"{steam64}|{delta}", 4000);
                    st.Host.Roster.AdminAudit.Add(new AdminAuditEntry
                    {
                        Action = "adjust_balance",
                        TargetSteam64 = steam64,
                        TargetGuid = guid,
                        TargetName = targetName,
                        Details = $"delta={delta}",
                        Ok = cmd.Acked && cmd.Ok,
                        ResultMessage = cmd.Acked ? (cmd.ResultMessage ?? "") : (cmd.ResultMessage ?? "timeout"),
                    });
                    return Results.Json(new
                    {
                        ok = cmd.Acked && cmd.Ok,
                        acked = cmd.Acked,
                        cancelled = cmd.Cancelled,
                        commandId = cmd.Id,
                        message = cmd.Acked ? cmd.ResultMessage : (cmd.ResultMessage ?? "Bridge command timed out"),
                    }, Api.Json);
                }
                else
                {
                    if (st.Host.ServerRunning)
                        throw new WardenException("plBridgeOff", "Server is running without @WardenBridge; cannot edit balance offline.");

                    var okOff = st.Host.Inspector.Reader.AdjustBalanceOffline(steam64, delta, out var newBal, out var err);
                    st.Host.Roster.AdminAudit.Add(new AdminAuditEntry
                    {
                        Action = "adjust_balance_offline",
                        TargetSteam64 = steam64,
                        TargetGuid = guid,
                        TargetName = targetName,
                        Details = $"delta={delta} -> {newBal}",
                        Ok = okOff,
                        ResultMessage = okOff ? $"balance={newBal}" : err,
                    });
                    if (!okOff) throw new WardenException("badValue", err);
                    return Results.Json(new { ok = true, acked = true, message = $"Balance updated: {newBal}", newBalance = newBal }, Api.Json);
                }
            }

            if (!bridgeSnap.Online) throw new WardenException("plBridgeOff");

            string payload;
            string details;
            switch (action)
            {
                case "heal":
                    payload = steam64;
                    details = "heal";
                    break;
                case "snapshot_player":
                    payload = steam64;
                    details = "snapshot";
                    break;
                case "teleport":
                    var toSteam = S(b, "targetSteam64").Trim();
                    if (!string.IsNullOrEmpty(toSteam))
                    {
                        if (!BeText.IsSteam64(toSteam)) throw new WardenException("plBadSteam");
                        payload = $"{steam64}|to:{toSteam}";
                        details = $"to:{toSteam}";
                    }
                    else
                    {
                        var x = D(b, "x"); var y = D(b, "y"); var z = D(b, "z");
                        var (_, mapSize) = BaseScannerService.DetectMap(st.Ctx.Template);
                        if (!BaseScannerService.ValidateTeleportCoords(x, y, z, mapSize, out var coordErr))
                            throw new WardenException("badValue", coordErr);
                        payload = string.Create(CultureInfo.InvariantCulture, $"{steam64}|{x:0.##}|{y:0.##}|{z:0.##}");
                        details = string.Create(CultureInfo.InvariantCulture, $"{x:0.##} {y:0.##} {z:0.##}");
                    }
                    break;
                case "give_item":
                    var cls = S(b, "classname").Trim();
                    if (cls.Length == 0 || cls.Contains('|')) throw new WardenException("badValue", "Invalid classname.");
                    var qty = I(b, "qty");
                    payload = $"{steam64}|{cls}|{qty}";
                    details = qty > 0 ? $"{cls} x{qty}" : cls;
                    break;
                case "delete_item":
                    var itemId = S(b, "itemId").Trim();
                    if (!itemId.Contains(':') || itemId.Contains('|')) throw new WardenException("badValue", "Invalid item id.");
                    payload = $"{steam64}|{itemId}";
                    details = $"item={itemId}";
                    break;
                default:
                    throw new WardenException("badValue", "Unknown player action.");
            }

            var resCmd = await st.Host.Bridge.EnqueueAndWaitAsync(action, "", payload, 3500);
            st.Host.Roster.AdminAudit.Add(new AdminAuditEntry
            {
                Action = action,
                TargetSteam64 = steam64,
                TargetGuid = guid,
                TargetName = targetName,
                Details = details,
                Ok = resCmd.Acked && resCmd.Ok,
                ResultMessage = resCmd.Acked ? (resCmd.ResultMessage ?? "") : (resCmd.ResultMessage ?? "timeout"),
            });
            return Results.Json(new
            {
                ok = resCmd.Acked && resCmd.Ok,
                acked = resCmd.Acked,
                cancelled = resCmd.Cancelled,
                commandId = resCmd.Id,
                message = resCmd.Acked ? resCmd.ResultMessage : (resCmd.ResultMessage ?? "Bridge command timed out"),
            }, Api.Json);
        });

        api.MapPost("/whitelist", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            st.Host.Roster.Whitelist(S(b, "steam64"), S(b, "name"), B(b, "on"));
            return Results.Json(new { msgKey = B(b, "on") ? "plWlAdded" : "plWlRemoved", running = st.Host.ServerRunning });
        });

        api.MapPost("/whitelist/enabled", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            st.Host.Roster.SetWhitelistEnabled(B(b, "on"));
            return Results.Json(new { msgKey = B(b, "on") ? "plWlOn" : "plWlOff", running = st.Host.ServerRunning });
        });

        api.MapPost("/add", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var id = S(b, "steam64").Trim();
            if (!BeText.IsSteam64(id)) throw new WardenException("plBadSteam");
            var r = st.Host.Roster.Book.AddBySteam(id, S(b, "name"));
            st.Host.Roster.Book.Flush();
            return Results.Json(new { guid = r.Guid });
        });

        api.MapPost("/note", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            if (!st.Host.Roster.Book.SetNote(S(b, "guid"), S(b, "note"))) throw new WardenException("plUnknown");
            st.Host.Roster.Book.Flush();
            return Results.Json(new { msgKey = "saved" });
        });

        api.MapPost("/forget", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            var r = st.Host.Roster.Book.Get(S(b, "guid")) ?? throw new WardenException("plUnknown");
            if (r.Open != null) throw new WardenException("plIsOnline");
            st.Host.Roster.Book.Forget(r.Guid);
            st.Host.Roster.Book.Flush();
            return Results.Json(new { msgKey = "plForgot" });
        });
    }
}
