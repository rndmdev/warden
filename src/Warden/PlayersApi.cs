using System.Text.Json;
using Warden.Core.Roster;
using Warden.Core.Server;

namespace Warden;

/// <summary>Players page: online list, history, kick / ban / message, BattlEye bans and the whitelist.</summary>
public static class PlayersApi
{
    private static string S(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    private static bool B(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.True;
    private static int I(JsonElement e, string n) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : 0;

    public static void Map(WebApplication app, AppState st)
    {
        var api = app.MapGroup("/api/players");

        api.MapGet("", async (bool? refresh) =>
        {
            var r = st.Host.Roster;
            if (refresh == true) await r.PollAsync(force: true);
            var now = DateTime.Now;
            var book = r.Book.All();
            var byGuid = book.ToDictionary(x => x.Guid, StringComparer.OrdinalIgnoreCase);
            var (bansFrom, bans) = await r.BansAsync();
            var wl = WhiteList.Read(r.WhitelistPath);
            var bySteam = book.Where(x => x.Steam64 != null).GroupBy(x => x.Steam64!).ToDictionary(g => g.Key, g => g.First());
            var banned = bans.Where(b => !b.IsIp && !b.Expired(now)).Select(b => b.Target).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var wlIds = wl.Select(w => w.Id).ToHashSet();
            object Rec(PlayerRecord x) => new
            {
                guid = x.Guid, name = x.Name, names = x.Names, steam64 = x.Steam64, uid = x.Uid, ip = x.Ip,
                firstSeen = x.FirstSeen == default ? (DateTime?)null : x.FirstSeen, lastSeen = x.LastSeen == default ? (DateTime?)null : x.LastSeen,
                sessions = x.Sessions, playSec = x.TotalSec(now), note = x.Note, online = x.Open != null,
                banned = banned.Contains(x.Guid), whitelisted = x.Steam64 != null && wlIds.Contains(x.Steam64),
                recent = x.Recent.AsEnumerable().Reverse().Take(10).Select(s => new { start = s.Start, end = s.End }),
            };
            return Results.Json(new
            {
                rcon = r.RconState, rconError = r.RconError, onlineAt = r.OnlineAt,
                server = st.Host.ServerRunning, maxPlayers = st.Ctx.ServerCfgValue("maxPlayers"),
                online = r.Online.Select(p => new
                {
                    num = p.Num, name = p.Name, guid = p.Guid, verified = p.Verified, ip = p.Ip, ping = p.Ping, lobby = p.Lobby,
                    since = byGuid.TryGetValue(p.Guid, out var x) ? x.Open?.Start : null,
                }),
                known = book.OrderByDescending(x => x.Open != null).ThenByDescending(x => x.LastSeen).Select(Rec),
                bans = new
                {
                    from = bansFrom, path = r.BansPath,
                    items = bans.Select(b => new
                    {
                        target = b.Target, ip = b.IsIp, until = b.Until, expired = b.Expired(now), reason = b.Reason,
                        name = !b.IsIp && byGuid.TryGetValue(b.Target, out var x) ? x.Name : null,
                    }),
                },
                whitelist = new
                {
                    enabled = r.WhitelistEnabled, path = r.WhitelistPath,
                    items = wl.Select(w => new { id = w.Id, comment = w.Comment, name = bySteam.TryGetValue(w.Id, out var x) ? x.Name : null, guid = bySteam.TryGetValue(w.Id, out var y) ? y.Guid : BeText.GuidFromSteam64(w.Id) }),
                },
            }, Api.Json);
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
            var guid = await st.Host.Roster.BanAsync(S(b, "target"), I(b, "minutes"), S(b, "reason"));
            return Results.Json(new { msgKey = "plBanned", guid, running = st.Host.ServerRunning });
        });

        api.MapPost("/unban", async (HttpContext c) =>
        {
            var b = await Api.Body(c);
            await st.Host.Roster.UnbanAsync(S(b, "target"));
            return Results.Json(new { msgKey = "plUnbanned" });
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
