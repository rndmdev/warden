using Warden.Core.Rcon;
using Warden.Core.Server;

namespace Warden.Core.Roster;

/// <summary>
/// Players of one server: the online list (BattlEye RCon), the history, kick / ban / message,
/// BattlEye bans, permanent ban history, admin audit log and whitelist.txt.
/// </summary>
public sealed class PlayersService
{
    private readonly ServerContext _ctx;
    private readonly Supervisor _sup;
    private DateTime _lastPoll = DateTime.MinValue, _lastScan = DateTime.MinValue;
    private readonly SemaphoreSlim _pollGate = new(1, 1);

    public PlayerBook Book { get; }
    public BanHistoryStore BanHistory { get; }
    public AdminAuditStore AdminAudit { get; }
    public GameChat Chat { get; }
    public List<OnlinePlayer> Online { get; private set; } = new();
    /// <summary>ok | dev (BattlEye off) | off (server stopped) | starting | error</summary>
    public string RconState { get; private set; } = "off";
    public string? RconError { get; private set; }
    public DateTime? OnlineAt { get; private set; }

    public PlayersService(ServerContext ctx, Supervisor sup)
    {
        _ctx = ctx; _sup = sup;
        Book = new PlayerBook(ctx.StateDir);
        BanHistory = new BanHistoryStore(ctx.StateDir);
        AdminAudit = new AdminAuditStore(ctx.StateDir);
        Chat = new GameChat(ctx.StateDir);
    }

    public string BansPath => Path.Combine(_ctx.BattlEyeDir, "bans.txt");
    public string WhitelistPath => WhiteList.PathOf(_ctx.ServerDir);
    private bool Up => _sup.Process != null;
    private bool BeOn => Up && (_sup.RunningMode ?? _ctx.Profile.Mode) != "dev";
    private BattlEyeRcon Rcon() => _sup.Rcon();

    /// <summary>Called by the host loop every few seconds; asks BattlEye at most every 10 s (force = now).</summary>
    public async Task PollAsync(bool force = false)
    {
        // the chat feed keeps its own BattlEye session open while BattlEye runs
        try { Chat.Ensure(BeOn ? ("127.0.0.1", _ctx.Profile.Restart.RconPort, RconSetup.Password(_ctx.StateDir)) : null); } catch { }
        if (!force && (DateTime.Now - _lastPoll).TotalSeconds < 10) return;
        if (!await _pollGate.WaitAsync(force ? 5000 : 0)) return;
        try
        {
            _lastPoll = DateTime.Now;
            if (!Up) { Online = new(); RconState = "off"; RconError = null; Book.Track(null, false, DateTime.Now); }
            else if (!BeOn) { Online = new(); RconState = "dev"; RconError = null; Book.Track(null, false, DateTime.Now); }
            else
            {
                try
                {
                    var res = await Rcon().RunAsync(new[] { "players" });
                    Online = BeText.ParsePlayers(res[0]);
                    OnlineAt = DateTime.Now; RconState = "ok"; RconError = null;
                    Book.Track(Online, true, DateTime.Now);
                }
                catch (Exception ex)
                {
                    var young = _sup.Started is { } s && (DateTime.Now - s).TotalSeconds < 180;
                    RconState = young ? "starting" : "error"; RconError = ex.Message;
                    Book.Track(null, true, DateTime.Now);
                }
                if ((DateTime.Now - _lastScan).TotalSeconds >= 30) { _lastScan = DateTime.Now; ScanLogs(); }
            }
            Book.Flush();
        }
        finally { _pollGate.Release(); }
    }

    private void ScanLogs()
    {
        var files = new List<string?> { ConsoleFeed.ConsoleLogPath(_ctx), ConsoleFeed.NewestRpt(_ctx) };
        try
        {
            if (Directory.Exists(_ctx.ProfilesPath))
                files.Add(new DirectoryInfo(_ctx.ProfilesPath).GetFiles("*.ADM").OrderByDescending(f => f.LastWriteTime).FirstOrDefault()?.FullName);
        }
        catch { }
        foreach (var f in files.Where(f => f != null && File.Exists(f)).Distinct())
            try { Book.Learn(PlayerBook.ScanText(Logs.Tail(f!, 1024 * 1024))); } catch { }
    }

    // ------------------------------------------------------------ actions on online players

    private void NeedBe()
    {
        if (!Up) throw new WardenException("plOffline");
        if (!BeOn) throw new WardenException("plDev");
    }

    /// <summary>The player's current number in the BattlEye list (numbers change when people reconnect).</summary>
    private async Task<OnlinePlayer> FindOnline(BattlEyeRcon rc, string guid)
    {
        var list = BeText.ParsePlayers((await rc.RunAsync(new[] { "players" }))[0]);
        Online = list; OnlineAt = DateTime.Now;
        return list.FirstOrDefault(p => string.Equals(p.Guid, guid, StringComparison.OrdinalIgnoreCase)) ?? throw new WardenException("plNotOnline");
    }

    private static async Task<T> Rc<T>(Func<Task<T>> f)
    {
        try { return await f(); }
        catch (WardenException) { throw; }
        catch (Exception ex) { throw new WardenException("rconFailed", ex.Message); }
    }

    public Task KickAsync(string guid, string? reason) => Rc(async () =>
    {
        NeedBe();
        var rc = Rcon();
        var p = await FindOnline(rc, guid);
        var why = BeText.Clean(reason);
        await rc.RunAsync(new[] { $"kick {p.Num} {why}".TrimEnd() });
        var rec = Book.Get(guid);
        AdminAudit.Add(new AdminAuditEntry
        {
            Action = "kick",
            TargetGuid = guid,
            TargetSteam64 = rec?.Steam64,
            TargetName = p.Name,
            Details = why,
            Ok = true,
            ResultMessage = "kicked",
        });
        _ctx.Log.Info($"Kicked {p.Name}" + (why.Length > 0 ? $" ({why})" : "") + ".");
        _lastPoll = DateTime.MinValue;
        return true;
    });

    /// <summary>guid = null: everyone.</summary>
    public Task SayAsync(string? guid, string text) => Rc(async () =>
    {
        NeedBe();
        var msg = BeText.Clean(text, 300);
        if (msg.Length == 0) throw new WardenException("badValue");
        var rc = Rcon();
        if (string.IsNullOrEmpty(guid))
        {
            await rc.RunAsync(new[] { "say -1 " + msg });
            AdminAudit.Add(new AdminAuditEntry { Action = "say_all", Details = msg, Ok = true, ResultMessage = "sent" });
            _ctx.Log.Info("In-game message: " + msg);
        }
        else
        {
            var p = await FindOnline(rc, guid);
            await rc.RunAsync(new[] { $"say {p.Num} {msg}" });
            var rec = Book.Get(guid);
            AdminAudit.Add(new AdminAuditEntry
            {
                Action = "say",
                TargetGuid = guid,
                TargetSteam64 = rec?.Steam64,
                TargetName = p.Name,
                Details = msg,
                Ok = true,
                ResultMessage = "sent",
            });
            _ctx.Log.Info($"Message to {p.Name}: {msg}");
        }
        return true;
    });

    // ------------------------------------------------------------ bans (BattlEye)

    /// <summary>While BattlEye runs: its own list (with indexes). Otherwise battleye/bans.txt.</summary>
    public async Task<(string Source, List<BanEntry> Bans)> BansAsync()
    {
        if (BeOn)
            try { return ("rcon", BeText.ParseRconBans((await Rcon().RunAsync(new[] { "bans" }))[0], DateTime.Now)); } catch { }
        return ("file", BanFile.Read(BansPath));
    }

    /// <summary>target: GUID, Steam64 (turned into the GUID) or IP. minutes 0 = permanent.</summary>
    public Task<string> BanAsync(string target, int minutes, string? reason, string? note = null, string? alertId = null) => Rc(async () =>
    {
        target = (target ?? "").Trim();
        string? steam64 = null;
        if (BeText.IsSteam64(target)) { steam64 = target; Book.AddBySteam(target, null); target = BeText.GuidFromSteam64(target); }
        var ip = System.Net.IPAddress.TryParse(target, out var a) && a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && target.Count(c => c == '.') == 3;
        if (!ip && !BeText.IsGuid(target)) throw new WardenException("plBadId");
        if (!ip) target = target.ToLowerInvariant();
        minutes = Math.Max(0, minutes);
        var why = BeText.Clean(reason);
        var rec = ip ? null : Book.Get(target);
        steam64 ??= rec?.Steam64;
        var who = ip ? target : rec?.Name is { Length: > 0 } n ? n : target;
        DateTime? untilUtc = minutes > 0 ? DateTime.UtcNow.AddMinutes(minutes) : null;
        if (BeOn)
        {
            var rc = Rcon();
            OnlinePlayer? on = null;
            if (!ip) try { on = await FindOnline(rc, target); } catch (WardenException) { }
            // "ban #" also kicks the player; "addBan" works for anyone by GUID or IP
            await rc.RunAsync(new[] { on != null ? $"ban {on.Num} {minutes} {why}".TrimEnd() : $"addBan {target} {minutes} {why}".TrimEnd(), "writeBans" });
            _lastPoll = DateTime.MinValue;
        }
        else BanFile.Add(BansPath, target, minutes > 0 ? DateTime.Now.AddMinutes(minutes) : null, why);

        BanHistory.RecordBan(target, steam64, ip ? null : rec?.Name, minutes, untilUtc, why, note, alertId);
        AdminAudit.Add(new AdminAuditEntry
        {
            Action = "ban",
            TargetGuid = ip ? null : target,
            TargetSteam64 = steam64,
            TargetName = who,
            Details = $"{(minutes > 0 ? $"{minutes}m" : "perm")} | {why}" + (string.IsNullOrWhiteSpace(note) ? "" : $" | note: {note}"),
            Ok = true,
            ResultMessage = "banned",
        });

        _ctx.Log.Info($"Banned {who}" + (minutes > 0 ? $" for {minutes} min" : " permanently") + (why.Length > 0 ? $" ({why})" : "") + ".");
        return target;
    });

    public Task<bool> UnbanAsync(string target, string? reason = null) => Rc(async () =>
    {
        target = (target ?? "").Trim();
        if (BeText.IsSteam64(target)) target = BeText.GuidFromSteam64(target);
        var rec = Book.Get(target);
        var who = rec?.Name is { Length: > 0 } n ? n : target;
        bool done;
        if (BeOn)
        {
            var rc = Rcon();
            var list = BeText.ParseRconBans((await rc.RunAsync(new[] { "bans" }))[0], DateTime.Now);
            var hit = list.FirstOrDefault(b => string.Equals(b.Target, target, StringComparison.OrdinalIgnoreCase));
            done = hit != null;
            if (hit != null) await rc.RunAsync(new[] { $"removeBan {hit.Index}", "writeBans" });
        }
        else done = BanFile.Remove(BansPath, target);
        if (!done) throw new WardenException("plNoBan");

        BanHistory.RecordUnban(target, reason, rec?.Steam64, rec?.Name);
        AdminAudit.Add(new AdminAuditEntry
        {
            Action = "unban",
            TargetGuid = target,
            TargetSteam64 = rec?.Steam64,
            TargetName = who,
            Details = reason ?? "",
            Ok = true,
            ResultMessage = "unbanned",
        });

        _ctx.Log.Info($"Unbanned {who}.");
        return true;
    });

    // ------------------------------------------------------------ whitelist

    public bool WhitelistEnabled => _ctx.ServerCfgValue("enableWhitelist") == "1";

    public void SetWhitelistEnabled(bool on)
    {
        _ctx.Update(p => p.Settings.Values["enableWhitelist"] = on ? "1" : "0");
        ServerFiles.WriteConfig(_ctx);
        _ctx.Log.Info("Whitelist " + (on ? "enabled" : "disabled") + " in the server cfg.");
    }

    public void Whitelist(string steam64, string? name, bool on)
    {
        steam64 = (steam64 ?? "").Trim();
        if (!BeText.IsSteam64(steam64)) throw new WardenException("plBadSteam");
        var rec = Book.AddBySteam(steam64, name);
        var label = BeText.Clean(name, 60) is { Length: > 0 } nm ? nm : rec.Name;
        if (WhiteList.Set(WhitelistPath, steam64, label, on))
            _ctx.Log.Info((on ? "Whitelisted " : "Removed from the whitelist: ") + (label.Length > 0 ? $"{label} ({steam64})" : steam64) + ".");
    }
}
