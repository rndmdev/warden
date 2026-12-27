using Warden.Core.Bridge;
using Warden.Core.Server;

namespace Warden.Core.Roster;

public sealed class PlayerRankingRow
{
    public int Rank { get; set; }
    public string Guid { get; set; } = "";
    public string? Steam64 { get; set; }
    public string Name { get; set; } = "";
    public bool Online { get; set; }
    public long Balance { get; set; }
    public long LootValue { get; set; }
    public long WealthTotal { get; set; }
    public int ItemsCount { get; set; }
    public int WeaponsCount { get; set; }
    public int QuestsCompleted { get; set; }
    public int SkillsTotalLevel { get; set; }
    public int PerksCount { get; set; }
    public int BpLevel { get; set; }
    public long PlaySec { get; set; }
    public int VehiclesCount { get; set; }
    public int BasesCount { get; set; }
}

/// <summary>
/// Unified read model merging BattlEye roster (<see cref="PlayerBook"/>), live <see cref="BridgeService"/> telemetry,
/// persisted inventory snapshots, and <c>profiles/Vatra/</c> player files (stats, garage, mail, clans, bases, rankings).
/// </summary>
public sealed class PlayerInspectorService
{
    private readonly ServerContext _ctx;
    private readonly PlayersService _roster;
    private readonly BridgeService _bridge;
    private readonly AntiCheatStore _antiCheat;

    public PlayerInspectorService(ServerContext ctx, PlayersService roster, BridgeService bridge, AntiCheatStore? antiCheat = null)
    {
        _ctx = ctx;
        _roster = roster;
        _bridge = bridge;
        _antiCheat = antiCheat ?? new AntiCheatStore(ctx.StateDir);
    }

    public VatraPlayerReader Reader => new(_ctx.ProfilesPath);

    private static long EstimateItemTreeValue(BridgeItemNode? node, Dictionary<string, int> prices)
    {
        if (node is null) return 0;
        long total = 0;
        if (!string.IsNullOrWhiteSpace(node.Type) && prices.TryGetValue(node.Type, out var price) && price > 0)
        {
            var mult = node.Health <= 0.05 ? 0.25 : Math.Clamp(node.Health, 0.25, 1.0);
            total += (long)Math.Round(price * mult);
        }
        foreach (var a in node.Attachments) total += EstimateItemTreeValue(a, prices);
        foreach (var c in node.Cargo) total += EstimateItemTreeValue(c, prices);
        return total;
    }

    private static long EstimateGarageNodeValue(VatraGarageItemNode node, Dictionary<string, int> prices, out int itemCount)
    {
        itemCount = 1;
        long total = 0;
        if (!string.IsNullOrWhiteSpace(node.Classname) && prices.TryGetValue(node.Classname, out var price) && price > 0)
        {
            var mult = node.Health01 <= 0.05 ? 0.25 : Math.Clamp(node.Health01, 0.25, 1.0);
            total += (long)Math.Round(price * mult);
        }
        foreach (var c in node.Children) { total += EstimateGarageNodeValue(c, prices, out var sub); itemCount += sub; }
        foreach (var c in node.Cargo) { total += EstimateGarageNodeValue(c, prices, out var sub); itemCount += sub; }
        return total;
    }

    private static (long Value, int Items) EstimateSnapshotValue(BridgePlayerSnapshot? snap, Dictionary<string, int> prices)
    {
        if (snap is null) return (0, 0);
        long total = EstimateItemTreeValue(snap.Hands, prices);
        foreach (var eq in snap.Equipment) total += EstimateItemTreeValue(eq, prices);
        return (total, snap.TotalItems);
    }

    private static (long Value, int Items) EstimateGarageValue(List<VatraGarageVehicle> vehicles, Dictionary<string, int> prices)
    {
        long total = 0;
        var items = 0;
        foreach (var v in vehicles)
        {
            if (prices.TryGetValue(v.Classname, out var vp) && vp > 0) total += vp;
            foreach (var a in v.Attachments) { total += EstimateGarageNodeValue(a, prices, out var c); items += c; }
            foreach (var cg in v.Cargo) { total += EstimateGarageNodeValue(cg, prices, out var c); items += c; }
        }
        return (total, items);
    }

    private sealed class MergedPlayer
    {
        public string Guid = "";
        public string? Steam64;
        public string Name = "";
        public List<string> Names = new();
        public string? Uid;
        public string? Ip;
        public DateTime FirstSeen;
        public DateTime LastSeen;
        public int Sessions;
        public long PlaySec;
        public string? Note;
        public bool Online;
        public List<PlayerSession> Recent = new();
        public BridgePlayer? Live;
        public VatraPlayerProfile? Vatra;
        public VatraClanInfo? Clan;
        public BridgePlayerSnapshot? Snapshot;
    }

    private List<MergedPlayer> CollectAll(
        DateTime now,
        out BridgeSnapshot bridgeSnap,
        out VatraPlayerReader reader,
        out List<VatraRegisteredBase> bases)
    {
        bridgeSnap = _bridge.GetSnapshot();
        reader = Reader;
        bases = reader.ReadBases();

        var clans = reader.ReadClansBySteam();
        var snaps = _bridge.GetAllPlayerSnapshots();
        var byGuid = new Dictionary<string, MergedPlayer>(StringComparer.OrdinalIgnoreCase);
        var guidBySteam = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        void BindSteam(MergedPlayer m, string? steam)
        {
            if (string.IsNullOrWhiteSpace(steam) || !BeText.IsSteam64(steam)) return;
            m.Steam64 = steam;
            guidBySteam[steam] = m.Guid;
        }

        // 1. BattlEye / PlayerBook
        foreach (var r in _roster.Book.All())
        {
            var m = new MergedPlayer
            {
                Guid = r.Guid,
                Name = r.Name,
                Names = r.Names.ToList(),
                Uid = r.Uid,
                Ip = r.Ip,
                FirstSeen = r.FirstSeen,
                LastSeen = r.LastSeen,
                Sessions = r.Sessions,
                PlaySec = r.TotalSec(now),
                Note = r.Note,
                Online = r.Open != null,
                Recent = r.Recent.ToList(),
            };
            BindSteam(m, r.Steam64);
            byGuid[m.Guid] = m;
        }

        // 2. Live bridge players (also makes dev-mode without BattlEye show online players!)
        if (bridgeSnap.Online)
        {
            foreach (var bp in bridgeSnap.Players)
            {
                if (!BeText.IsSteam64(bp.SteamId)) continue;
                var guid = guidBySteam.TryGetValue(bp.SteamId, out var g) ? g : BeText.GuidFromSteam64(bp.SteamId);
                if (!byGuid.TryGetValue(guid, out var m))
                {
                    m = new MergedPlayer
                    {
                        Guid = guid,
                        Name = bp.Name,
                        Names = string.IsNullOrWhiteSpace(bp.Name) ? new() : new() { bp.Name },
                        FirstSeen = now,
                        LastSeen = now,
                    };
                    byGuid[guid] = m;
                }
                BindSteam(m, bp.SteamId);
                if (string.IsNullOrWhiteSpace(m.Name) && !string.IsNullOrWhiteSpace(bp.Name)) m.Name = bp.Name;
                m.Online = true;
                m.LastSeen = now;
                m.Live = bp;
            }
        }

        // 3. Offline Vatra profiles
        foreach (var steam in reader.ListPlayerSteamIds())
        {
            var v = reader.ReadProfile(steam);
            if (v is null) continue;
            var guid = guidBySteam.TryGetValue(steam, out var g) ? g : BeText.GuidFromSteam64(steam);
            if (!byGuid.TryGetValue(guid, out var m))
            {
                m = new MergedPlayer
                {
                    Guid = guid,
                    Name = v.Name,
                    Names = string.IsNullOrWhiteSpace(v.Name) ? new() : new() { v.Name },
                };
                if (DateTime.TryParse(v.FirstSeen, out var fs)) m.FirstSeen = fs;
                if (DateTime.TryParse(v.LastSeen, out var ls)) m.LastSeen = ls;
                byGuid[guid] = m;
            }
            BindSteam(m, steam);
            m.Vatra = v;
            if (string.IsNullOrWhiteSpace(m.Name) && !string.IsNullOrWhiteSpace(v.Name)) m.Name = v.Name;
        }

        // Attach clans and snapshots
        foreach (var m in byGuid.Values)
        {
            if (m.Steam64 != null)
            {
                if (clans.TryGetValue(m.Steam64, out var c)) m.Clan = c;
                if (snaps.TryGetValue(m.Steam64, out var sn)) m.Snapshot = sn;
            }
        }

        return byGuid.Values.OrderByDescending(x => x.Online).ThenByDescending(x => x.LastSeen).ToList();
    }

    private static int CountBasesFor(MergedPlayer m, List<VatraRegisteredBase> bases)
    {
        if (m.Steam64 == null) return 0;
        return bases.Count(b =>
            string.Equals(b.OwnerSteamId, m.Steam64, StringComparison.OrdinalIgnoreCase) ||
            (m.Clan != null && !string.IsNullOrWhiteSpace(b.ClanId) && string.Equals(b.ClanId, m.Clan.PartyId, StringComparison.OrdinalIgnoreCase)));
    }

    public async Task<object> GetOverviewAsync()
    {
        var now = DateTime.Now;
        var merged = CollectAll(now, out var bridgeSnap, out var reader, out var bases);
        var (bansFrom, bans) = await _roster.BansAsync();
        var wl = WhiteList.Read(_roster.WhitelistPath);
        var banHistory = _roster.BanHistory.All();

        var byGuid = merged.ToDictionary(x => x.Guid, StringComparer.OrdinalIgnoreCase);
        var bySteam = merged.Where(x => x.Steam64 != null).GroupBy(x => x.Steam64!).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var banned = bans.Where(b => !b.IsIp && !b.Expired(now)).Select(b => b.Target).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var wlIds = wl.Select(w => w.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);

        // Online list combines BattlEye (when ok) and Bridge live vitals (works in dev mode too)
        var onlineList = new List<object>();
        var liveBySteam = bridgeSnap.Online
            ? bridgeSnap.Players.Where(p => BeText.IsSteam64(p.SteamId)).GroupBy(p => p.SteamId).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase)
            : new Dictionary<string, BridgePlayer>(StringComparer.OrdinalIgnoreCase);

        var addedGuids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in _roster.Online)
        {
            var rec = byGuid.TryGetValue(p.Guid, out var m) ? m : null;
            BridgePlayer? live = rec?.Steam64 != null && liveBySteam.TryGetValue(rec.Steam64, out var lv) ? lv : null;
            if (!string.IsNullOrWhiteSpace(p.Guid)) addedGuids.Add(p.Guid);
            onlineList.Add(new
            {
                num = p.Num,
                name = p.Name,
                guid = p.Guid,
                steam64 = rec?.Steam64,
                verified = p.Verified,
                ip = p.Ip,
                ping = p.Ping,
                lobby = p.Lobby,
                since = rec?.Recent.LastOrDefault(s => s.End == null)?.Start,
                vitals = live,
            });
        }

        // Include live bridge players missing from BattlEye (e.g. dev mode)
        foreach (var m in merged.Where(x => x.Live != null && !addedGuids.Contains(x.Guid)))
        {
            onlineList.Add(new
            {
                num = -1,
                name = m.Name,
                guid = m.Guid,
                steam64 = m.Steam64,
                verified = true,
                ip = m.Ip ?? "",
                ping = -1,
                lobby = false,
                since = m.Recent.LastOrDefault(s => s.End == null)?.Start,
                vitals = m.Live,
            });
        }

        var known = merged.Select(m =>
        {
            var vehCount = m.Steam64 != null ? reader.ReadGarage(m.Steam64, m.Clan?.PartyId).Count : 0;
            var bansCount = banHistory.Count(b =>
                b.Action == "ban" &&
                (string.Equals(b.Target, m.Guid, StringComparison.OrdinalIgnoreCase) ||
                 (m.Steam64 != null && string.Equals(b.Steam64, m.Steam64, StringComparison.OrdinalIgnoreCase))));
            return new
            {
                guid = m.Guid,
                name = m.Name,
                names = m.Names,
                steam64 = m.Steam64,
                uid = m.Uid,
                ip = m.Ip,
                firstSeen = m.FirstSeen == default ? (DateTime?)null : m.FirstSeen,
                lastSeen = m.LastSeen == default ? (DateTime?)null : m.LastSeen,
                sessions = m.Sessions,
                playSec = m.PlaySec,
                note = m.Note,
                online = m.Online,
                banned = banned.Contains(m.Guid),
                whitelisted = m.Steam64 != null && wlIds.Contains(m.Steam64),
                recent = m.Recent.AsEnumerable().Reverse().Take(10).Select(s => new { start = s.Start, end = s.End }),
                balance = m.Vatra?.Balance ?? 0,
                questsCompleted = m.Vatra?.Progression?.CompletedQuests.Count ?? 0,
                skillsTotalLevel = m.Vatra?.Skills?.TotalLevel ?? 0,
                bpLevel = m.Vatra?.Progression?.BpLevel ?? 0,
                vehiclesCount = vehCount,
                basesCount = CountBasesFor(m, bases),
                itemsCount = m.Snapshot?.TotalItems ?? 0,
                hasSnapshot = m.Snapshot != null,
                clanName = m.Clan?.PartyName,
                bansCount,
                health = m.Live?.Health ?? m.Snapshot?.Health,
            };
        }).ToList();

        return new
        {
            rcon = _roster.RconState,
            rconError = _roster.RconError,
            onlineAt = _roster.OnlineAt,
            server = _roster.Book != null && (_roster.RconState == "ok" || bridgeSnap.Online || _roster.RconState == "dev"),
            bridgeOnline = bridgeSnap.Online,
            bridgeVersion = bridgeSnap.BridgeVersion,
            maxPlayers = _ctx.ServerCfgValue("maxPlayers"),
            online = onlineList,
            known,
            bans = new
            {
                from = bansFrom,
                path = _roster.BansPath,
                items = bans.Select(b => new
                {
                    target = b.Target,
                    ip = b.IsIp,
                    until = b.Until,
                    expired = b.Expired(now),
                    reason = b.Reason,
                    name = !b.IsIp && byGuid.TryGetValue(b.Target, out var x) ? x.Name : null,
                }),
            },
            banHistory,
            openAlerts = _antiCheat.OpenCount(),
            whitelist = new
            {
                enabled = _roster.WhitelistEnabled,
                path = _roster.WhitelistPath,
                items = wl.Select(w => new
                {
                    id = w.Id,
                    comment = w.Comment,
                    name = bySteam.TryGetValue(w.Id, out var x) ? x.Name : null,
                    guid = bySteam.TryGetValue(w.Id, out var y) ? y.Guid : BeText.GuidFromSteam64(w.Id),
                }),
            },
            registeredBases = bases,
        };
    }

    public object? GetPlayerDetail(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return null;
        id = id.Trim();
        var now = DateTime.Now;
        var merged = CollectAll(now, out var bridgeSnap, out var reader, out var allBases);
        var m = merged.FirstOrDefault(x =>
            string.Equals(x.Guid, id, StringComparison.OrdinalIgnoreCase) ||
            (x.Steam64 != null && string.Equals(x.Steam64, id, StringComparison.OrdinalIgnoreCase)));
        if (m is null) return null;

        var garage = m.Steam64 != null ? reader.ReadGarage(m.Steam64, m.Clan?.PartyId) : new List<VatraGarageVehicle>();
        var mail = m.Steam64 != null ? reader.ReadMail(m.Steam64) : new VatraMailSummary();
        var playerBases = m.Steam64 == null ? new List<VatraRegisteredBase>() : allBases.Where(b =>
            string.Equals(b.OwnerSteamId, m.Steam64, StringComparison.OrdinalIgnoreCase) ||
            (m.Clan != null && !string.IsNullOrWhiteSpace(b.ClanId) && string.Equals(b.ClanId, m.Clan.PartyId, StringComparison.OrdinalIgnoreCase))).ToList();
        var prices = reader.ReadCatalogSellPrices();
        var (invVal, invItems) = EstimateSnapshotValue(m.Snapshot, prices);
        var (garVal, garItems) = EstimateGarageValue(garage, prices);

        return new
        {
            guid = m.Guid,
            steam64 = m.Steam64,
            name = m.Name,
            names = m.Names,
            uid = m.Uid,
            ip = m.Ip,
            firstSeen = m.FirstSeen == default ? (DateTime?)null : m.FirstSeen,
            lastSeen = m.LastSeen == default ? (DateTime?)null : m.LastSeen,
            sessions = m.Sessions,
            playSec = m.PlaySec,
            note = m.Note,
            online = m.Online,
            bridgeOnline = bridgeSnap.Online,
            live = m.Live,
            inventorySnapshot = m.Snapshot,
            inventoryValueEstimate = invVal,
            inventoryItemsCount = invItems,
            garage,
            garageValueEstimate = garVal,
            garageItemsCount = garItems,
            vatra = m.Vatra,
            mail,
            clan = m.Clan,
            bases = playerBases,
            recent = m.Recent.AsEnumerable().Reverse().Take(20).Select(s => new { start = s.Start, end = s.End }),
            banHistory = _roster.BanHistory.ForTarget(m.Guid, m.Steam64),
            auditLog = _roster.AdminAudit.Recent(30, m.Steam64, m.Guid),
            alerts = string.IsNullOrWhiteSpace(m.Steam64) ? new List<AntiCheatAlert>() : _antiCheat.Query(20, steam64: m.Steam64),
        };
    }

    public List<PlayerRankingRow> GetRankings(string? sortBy = "wealth")
    {
        var now = DateTime.Now;
        var merged = CollectAll(now, out _, out var reader, out var allBases);
        var prices = reader.ReadCatalogSellPrices();

        var rows = new List<PlayerRankingRow>(merged.Count);
        foreach (var m in merged)
        {
            var garage = m.Steam64 != null ? reader.ReadGarage(m.Steam64, m.Clan?.PartyId) : new List<VatraGarageVehicle>();
            var (invVal, invItems) = EstimateSnapshotValue(m.Snapshot, prices);
            var (garVal, garItems) = EstimateGarageValue(garage, prices);
            var balance = m.Vatra?.Balance ?? 0;
            var lootVal = invVal + garVal;

            rows.Add(new PlayerRankingRow
            {
                Guid = m.Guid,
                Steam64 = m.Steam64,
                Name = string.IsNullOrWhiteSpace(m.Name) ? (m.Steam64 ?? m.Guid) : m.Name,
                Online = m.Online,
                Balance = balance,
                LootValue = lootVal,
                WealthTotal = balance + lootVal,
                ItemsCount = invItems + garItems,
                WeaponsCount = m.Snapshot?.WeaponsCount ?? 0,
                QuestsCompleted = m.Vatra?.Progression?.CompletedQuests.Count ?? 0,
                SkillsTotalLevel = m.Vatra?.Skills?.TotalLevel ?? 0,
                PerksCount = m.Vatra?.Skills?.Perks.Count ?? 0,
                BpLevel = m.Vatra?.Progression?.BpLevel ?? 0,
                PlaySec = m.PlaySec,
                VehiclesCount = garage.Count,
                BasesCount = CountBasesFor(m, allBases),
            });
        }

        var key = (sortBy ?? "wealth").Trim().ToLowerInvariant();
        rows = key switch
        {
            "balance" => rows.OrderByDescending(r => r.Balance).ThenByDescending(r => r.WealthTotal).ToList(),
            "loot" => rows.OrderByDescending(r => r.LootValue).ThenByDescending(r => r.ItemsCount).ToList(),
            "quests" => rows.OrderByDescending(r => r.QuestsCompleted).ThenByDescending(r => r.BpLevel).ToList(),
            "skills" => rows.OrderByDescending(r => r.SkillsTotalLevel).ThenByDescending(r => r.PerksCount).ThenByDescending(r => r.BpLevel).ToList(),
            "playtime" => rows.OrderByDescending(r => r.PlaySec).ToList(),
            "vehicles" => rows.OrderByDescending(r => r.VehiclesCount).ThenByDescending(r => r.LootValue).ToList(),
            _ => rows.OrderByDescending(r => r.WealthTotal).ThenByDescending(r => r.Balance).ToList(),
        };

        for (var i = 0; i < rows.Count; i++) rows[i].Rank = i + 1;
        return rows;
    }
}
