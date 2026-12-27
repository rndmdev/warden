using System.Globalization;
using Warden.Core.Bridge;
using Warden.Core.Server;

namespace Warden.Core.Roster;

/// <summary>
/// Passive anti-dupe &amp; anti-cheat detector engine.
/// Evaluates @WardenBridge heartbeats, player/container snapshots, base cargo events and PvP kills,
/// emitting deduplicated alerts for manual admin review (zero auto-bans or auto-kicks).
/// </summary>
public sealed class AntiCheatService
{
    private const int DedupCooldownSec = 60;

    private readonly ServerContext _ctx;
    private readonly PlayersService _roster;
    private readonly BridgeService _bridge;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();

    private readonly Dictionary<string, (DateTime At, double X, double Y, double Z, bool InVeh)> _lastPos = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, int> _highAboveStreak = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, DateTime> _lastCooldown = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, BridgePlayerSnapshot> _prevSnap = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, DateTime> _lastCargoAt = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<(DateTime At, string Kind)>> _cargoWindow = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, List<DateTime>> _killWindow = new(StringComparer.OrdinalIgnoreCase);

    public AntiCheatStore Store { get; }

    public AntiCheatService(ServerContext ctx, PlayersService roster, BridgeService bridge, Func<DateTime>? utcNow = null)
    {
        _ctx = ctx;
        _roster = roster;
        _bridge = bridge;
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        Store = new AntiCheatStore(ctx.StateDir, _utcNow);
    }

    public int OpenCount() => Store.OpenCount();

    public void OnHeartbeat(BridgeHeartbeat hb)
    {
        if (hb?.Players is null || hb.Players.Count == 0) return;
        var now = _utcNow();

        lock (_lock)
        {
            foreach (var p in hb.Players)
            {
                if (string.IsNullOrWhiteSpace(p.SteamId)) continue;
                if (!p.Alive)
                {
                    _lastPos.Remove(p.SteamId);
                    _highAboveStreak.Remove(p.SteamId);
                    continue;
                }
                if (!TryParseXYZ(p.Pos, out var x, out var y, out var z)) continue;

                var inVeh = p.InVehicle == true;

                // 1. speed_teleport
                if (_lastPos.TryGetValue(p.SteamId, out var prev))
                {
                    var dt = (now - prev.At).TotalSeconds;
                    if (dt >= 2.0 && dt <= 15.0)
                    {
                        var dist = Math.Sqrt(Math.Pow(x - prev.X, 2) + Math.Pow(z - prev.Z, 2));
                        var speed = dist / dt;
                        var wasTeleportedByAdmin = WasRecentlyTeleportedByAdmin(p.SteamId, now);

                        if (!wasTeleportedByAdmin)
                        {
                            if (!inVeh && !prev.InVeh && speed > 16.0 && dist > 40.0)
                            {
                                var sev = (speed > 100.0 || dist > 250.0) ? "critical" : speed > 35.0 ? "high" : "med";
                                Raise(now, sev, "movement", "speed_teleport", p.SteamId, p.Name,
                                    $"Moved {dist:0}m in {dt:0.0}s ({speed:0.0} m/s) on foot",
                                    new()
                                    {
                                        ["distanceM"] = dist.ToString("0.0", CultureInfo.InvariantCulture),
                                        ["elapsedSec"] = dt.ToString("0.0", CultureInfo.InvariantCulture),
                                        ["speedMs"] = speed.ToString("0.0", CultureInfo.InvariantCulture),
                                        ["from"] = $"{prev.X:0} {prev.Y:0} {prev.Z:0}",
                                        ["to"] = $"{x:0} {y:0} {z:0}",
                                    });
                            }
                            else if ((inVeh || prev.InVeh) && speed > 55.0 && dist > 150.0)
                            {
                                var sev = speed > 110.0 ? "high" : "med";
                                Raise(now, sev, "movement", "speed_teleport", p.SteamId, p.Name,
                                    $"Moved {dist:0}m in {dt:0.0}s ({speed:0.0} m/s) in vehicle",
                                    new()
                                    {
                                        ["distanceM"] = dist.ToString("0.0", CultureInfo.InvariantCulture),
                                        ["speedMs"] = speed.ToString("0.0", CultureInfo.InvariantCulture),
                                        ["inVehicle"] = "true",
                                        ["from"] = $"{prev.X:0} {prev.Y:0} {prev.Z:0}",
                                        ["to"] = $"{x:0} {y:0} {z:0}",
                                    });
                            }
                        }
                    }
                }
                _lastPos[p.SteamId] = (now, x, y, z, inVeh);

                // 2. fly_height (2 consecutive ticks above 25m on foot)
                if (!inVeh && p.HeightAboveGround is { } h && h > 25.0)
                {
                    var streak = _highAboveStreak.TryGetValue(p.SteamId, out var st) ? st + 1 : 1;
                    _highAboveStreak[p.SteamId] = streak;
                    if (streak >= 2)
                    {
                        var sev = h > 60.0 ? "high" : "med";
                        Raise(now, sev, "movement", "fly_height", p.SteamId, p.Name,
                            $"Player {h:0.0}m above terrain ({streak} ticks)",
                            new()
                            {
                                ["heightM"] = h.ToString("0.0", CultureInfo.InvariantCulture),
                                ["streak"] = streak.ToString(),
                                ["pos"] = $"{x:0} {y:0} {z:0}",
                            });
                    }
                }
                else
                {
                    _highAboveStreak[p.SteamId] = 0;
                }
            }
        }
    }

    public void OnPlayerSnapshot(BridgePlayerSnapshot snap)
    {
        if (snap is null || string.IsNullOrWhiteSpace(snap.SteamId)) return;
        var now = _utcNow();
        var items = Flatten(snap.Hands, snap.Equipment);

        lock (_lock)
        {
            // Reset movement tracking across login/logout/death to prevent respawn teleport false positives
            if (snap.Reason.Equals("login", StringComparison.OrdinalIgnoreCase)
                || snap.Reason.Equals("logout", StringComparison.OrdinalIgnoreCase)
                || snap.Reason.Equals("death", StringComparison.OrdinalIgnoreCase))
            {
                _lastPos.Remove(snap.SteamId);
                _highAboveStreak.Remove(snap.SteamId);
            }

            // 3. dupe_netid (inside snapshot & cross-player against fresh online snapshots)
            CheckDuplicateNetIds(now, items, snap.SteamId, snap.Name, "player");

            // 4. dupe_clone_health (>=3 same class with identical non-100% health)
            CheckCloneHealth(now, items, snap.SteamId, snap.Name, "player");

            // 5. dupe_loot_spike (compare with previous snapshot < 10 min)
            if (_prevSnap.TryGetValue(snap.SteamId, out var prev))
            {
                var dt = (now - prev.CapturedAtUtc).TotalMinutes;
                if (dt >= 0 && dt <= 10.0)
                {
                    CheckLootSpike(now, snap, items, prev);
                }
            }
            _prevSnap[snap.SteamId] = snap;

            // 6. dupe_relog_container (logout within 6s after container cargo move)
            if (string.Equals(snap.Reason, "logout", StringComparison.OrdinalIgnoreCase) &&
                _lastCargoAt.TryGetValue(snap.SteamId, out var lc) &&
                (now - lc).TotalSeconds <= 6.0)
            {
                Raise(now, "med", "dupe", "dupe_relog_container", snap.SteamId, snap.Name,
                    $"Logged out {(now - lc).TotalSeconds:0.0}s after moving container items",
                    new()
                    {
                        ["deltaSec"] = (now - lc).TotalSeconds.ToString("0.0", CultureInfo.InvariantCulture),
                        ["pos"] = snap.Pos,
                    });
            }
        }
    }

    public void OnContainerSnapshot(BridgeContainerSnapshot snap)
    {
        if (snap?.Root is null) return;
        var now = _utcNow();
        var items = Flatten(snap.Root, Array.Empty<BridgeItemNode>());

        lock (_lock)
        {
            CheckDuplicateNetIds(now, items, "", snap.Type, $"container:{snap.ContainerId}");
            CheckCloneHealth(now, items, "", snap.Type, $"container:{snap.ContainerId}");
        }
    }

    public void OnBaseEvents(BridgeBaseEventsBatch batch)
    {
        if (batch?.Events is null || batch.Events.Count == 0) return;
        var now = _utcNow();

        lock (_lock)
        {
            foreach (var ev in batch.Events)
            {
                var kind = (ev.Kind ?? "").Trim().ToLowerInvariant();
                if (kind is not ("cargo_in" or "cargo_out")) continue;
                if (string.IsNullOrWhiteSpace(ev.SteamId)) continue;

                _lastCargoAt[ev.SteamId] = now;
                var key = $"{ev.SteamId}|{ev.ObjId}|{ev.ItemType}";
                if (!_cargoWindow.TryGetValue(key, out var list))
                {
                    list = new List<(DateTime, string)>();
                    _cargoWindow[key] = list;
                }
                list.RemoveAll(x => (now - x.At).TotalSeconds > 15.0);
                list.Add((now, kind));

                var hasIn = list.Any(x => x.Kind == "cargo_in");
                var hasOut = list.Any(x => x.Kind == "cargo_out");
                if (list.Count >= 12 && hasIn && hasOut)
                {
                    Raise(now, "high", "container", "dupe_container_spam", ev.SteamId, ev.PlayerName,
                        $"{list.Count} cargo_in/out moves on {ev.ItemType} within 15s",
                        new()
                        {
                            ["count"] = list.Count.ToString(),
                            ["item"] = ev.ItemType,
                            ["container"] = $"{ev.ObjType} ({ev.ObjId})",
                            ["pos"] = ev.Pos,
                        });
                }
            }
        }
    }

    public void OnCombatEvents(BridgeCombatBatch batch)
    {
        if (batch?.Events is null || batch.Events.Count == 0) return;
        var now = _utcNow();

        lock (_lock)
        {
            foreach (var ev in batch.Events)
            {
                if (!string.Equals(ev.Kind, "kill", StringComparison.OrdinalIgnoreCase)) continue;
                if (string.IsNullOrWhiteSpace(ev.KillerSteamId)) continue;

                var wpn = (ev.WeaponType ?? "").Trim();
                // combat_range
                if (ev.DistanceM > 900.0)
                {
                    var sev = ev.DistanceM > 1300.0 ? "critical" : "high";
                    Raise(now, sev, "combat", "combat_range", ev.KillerSteamId, ev.KillerName,
                        $"PvP kill at {ev.DistanceM:0.0}m ({wpn}) on {ev.VictimName}",
                        new()
                        {
                            ["distanceM"] = ev.DistanceM.ToString("0.0", CultureInfo.InvariantCulture),
                            ["weapon"] = wpn,
                            ["victim"] = ev.VictimName,
                            ["killerPos"] = ev.KillerPos,
                            ["victimPos"] = ev.VictimPos,
                        });
                }
                else if (IsUnarmedOrMelee(wpn) && ev.DistanceM > 8.0)
                {
                    Raise(now, "high", "combat", "combat_melee_reach", ev.KillerSteamId, ev.KillerName,
                        $"Melee/unarmed kill at {ev.DistanceM:0.0}m ({wpn}) on {ev.VictimName}",
                        new()
                        {
                            ["distanceM"] = ev.DistanceM.ToString("0.0", CultureInfo.InvariantCulture),
                            ["weapon"] = wpn,
                            ["victim"] = ev.VictimName,
                        });
                }

                // combat_multikill
                if (!_killWindow.TryGetValue(ev.KillerSteamId, out var kw))
                {
                    kw = new List<DateTime>();
                    _killWindow[ev.KillerSteamId] = kw;
                }
                kw.RemoveAll(t => (now - t).TotalSeconds > 10.0);
                kw.Add(now);
                if (kw.Count >= 3)
                {
                    var sev = kw.Count >= 4 ? "high" : "med";
                    Raise(now, sev, "combat", "combat_multikill", ev.KillerSteamId, ev.KillerName,
                        $"{kw.Count} PvP kills within 10s",
                        new()
                        {
                            ["kills"] = kw.Count.ToString(),
                            ["lastWeapon"] = wpn,
                            ["lastVictim"] = ev.VictimName,
                        });
                }
            }
        }
    }

    private void CheckDuplicateNetIds(DateTime now, List<BridgeItemNode> items, string steam64, string name, string source)
    {
        var seenLocal = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var it in items)
        {
            if (string.IsNullOrWhiteSpace(it.Id) || it.Id == "0:0") continue;
            if (seenLocal.TryGetValue(it.Id, out var prevType))
            {
                if (string.Equals(prevType, it.Type, StringComparison.OrdinalIgnoreCase))
                {
                    Raise(now, "critical", "dupe", "dupe_netid", steam64, name,
                        $"Duplicate network ID {it.Id} ({it.Type}) inside {source}",
                        new() { ["netId"] = it.Id, ["item"] = it.Type, ["prevItem"] = prevType, ["source"] = source });
                    return;
                }
                continue;
            }
            seenLocal[it.Id] = it.Type;
        }

        // Cross-player check: only against currently online players with fresh snapshots from this session (and matching classname)
        var bridgeSnap = _bridge.GetSnapshot();
        var onlineSet = bridgeSnap.Online
            ? bridgeSnap.Players.Where(p => p.Alive && !string.IsNullOrWhiteSpace(p.SteamId)).Select(p => p.SteamId).ToHashSet(StringComparer.OrdinalIgnoreCase)
            : new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (onlineSet.Count == 0) return;

        var allSnaps = _bridge.GetAllPlayerSnapshots();
        foreach (var kv in allSnaps)
        {
            if (!onlineSet.Contains(kv.Key)) continue;
            if (!string.IsNullOrEmpty(steam64) && string.Equals(kv.Key, steam64, StringComparison.OrdinalIgnoreCase)) continue;
            if (kv.Value.CapturedAtUtc == default || Math.Abs((now - kv.Value.CapturedAtUtc).TotalMinutes) > 15.0) continue;

            var otherItems = Flatten(kv.Value.Hands, kv.Value.Equipment);
            foreach (var oi in otherItems)
            {
                if (string.IsNullOrWhiteSpace(oi.Id) || oi.Id == "0:0") continue;
                if (seenLocal.TryGetValue(oi.Id, out var myType) && string.Equals(oi.Type, myType, StringComparison.OrdinalIgnoreCase))
                {
                    Raise(now, "critical", "dupe", "dupe_netid", steam64, name,
                        $"Duplicate network ID {oi.Id} ({myType}) also held by {kv.Value.Name}",
                        new()
                        {
                            ["netId"] = oi.Id,
                            ["item"] = myType,
                            ["source"] = source,
                            ["otherPlayer"] = $"{kv.Value.Name} ({kv.Key})",
                        });
                    return;
                }
            }
        }
    }

    private void CheckCloneHealth(DateTime now, List<BridgeItemNode> items, string steam64, string name, string source)
    {
        var groups = items
            .Where(i => i.Health > 0.01 && i.Health < 0.99 && !string.IsNullOrWhiteSpace(i.Type))
            .GroupBy(i => $"{i.Type}|{i.Health.ToString("F4", CultureInfo.InvariantCulture)}", StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() >= 3);

        foreach (var g in groups)
        {
            var sample = g.First();
            Raise(now, "high", "dupe", "dupe_clone_health", steam64, name,
                $"{g.Count()}× {sample.Type} with identical health {sample.Health:0.0000} in {source}",
                new()
                {
                    ["item"] = sample.Type,
                    ["count"] = g.Count().ToString(),
                    ["health"] = sample.Health.ToString("F4", CultureInfo.InvariantCulture),
                    ["source"] = source,
                });
        }
    }

    private void CheckLootSpike(DateTime now, BridgePlayerSnapshot snap, List<BridgeItemNode> curItems, BridgePlayerSnapshot prev)
    {
        var prices = new VatraPlayerReader(_ctx.ProfilesPath).ReadCatalogSellPrices();
        var prevItems = Flatten(prev.Hands, prev.Equipment);

        var curCounts = curItems.GroupBy(x => x.Type, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);
        var prevCounts = prevItems.GroupBy(x => x.Type, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);

        foreach (var kv in curCounts)
        {
            var delta = kv.Value - (prevCounts.TryGetValue(kv.Key, out var pc) ? pc : 0);
            var price = prices.TryGetValue(kv.Key, out var pr) ? pr : 0;
            if (delta >= 3 && price >= 500)
            {
                Raise(now, "high", "dupe", "dupe_loot_spike", snap.SteamId, snap.Name,
                    $"Sudden +{delta}× {kv.Key} (est. +{delta * price}) in inventory",
                    new() { ["item"] = kv.Key, ["delta"] = $"+{delta}", ["estValue"] = (delta * price).ToString() });
                return;
            }
        }

        long curVal = curItems.Sum(i => prices.TryGetValue(i.Type, out var p) ? (long)p : 0L);
        long prevVal = prevItems.Sum(i => prices.TryGetValue(i.Type, out var p) ? (long)p : 0L);
        if (curVal - prevVal >= 15000)
        {
            Raise(now, "med", "dupe", "dupe_loot_spike", snap.SteamId, snap.Name,
                $"Inventory value jumped by +{curVal - prevVal}",
                new() { ["prevValue"] = prevVal.ToString(), ["curValue"] = curVal.ToString(), ["delta"] = $"+{curVal - prevVal}" });
        }
    }

    private bool WasRecentlyTeleportedByAdmin(string steam64, DateTime now)
    {
        var recent = _roster.AdminAudit.Recent(10, steam64);
        return recent.Any(a => a.Action == "teleport" && a.Ok && (now - a.TimestampUtc).TotalSeconds <= 20.0);
    }

    private void Raise(DateTime now, string severity, string category, string rule, string steam64, string playerName, string summary, Dictionary<string, string> evidence)
    {
        var key = $"{steam64}|{rule}";
        if (_lastCooldown.TryGetValue(key, out var last) && (now - last).TotalSeconds < DedupCooldownSec) return;
        _lastCooldown[key] = now;

        var guid = BeText.IsSteam64(steam64) ? (_roster.Book.BySteam(steam64)?.Guid ?? BeText.GuidFromSteam64(steam64)) : "";
        Store.Add(new AntiCheatAlert
        {
            TimestampUtc = now,
            Severity = severity,
            Category = category,
            Rule = rule,
            Steam64 = steam64,
            Guid = guid,
            PlayerName = string.IsNullOrWhiteSpace(playerName) ? steam64 : playerName,
            Summary = summary,
            Evidence = evidence,
        });
    }

    private static bool IsUnarmedOrMelee(string wpn)
    {
        if (string.IsNullOrWhiteSpace(wpn)) return true;
        if (wpn.Equals("Unarmed", StringComparison.OrdinalIgnoreCase)) return true;
        var l = wpn.ToLowerInvariant();
        return l.Contains("knife") || l.Contains("axe") || l.Contains("machete") || l.Contains("shovel")
               || l.Contains("sledge") || l.Contains("crowbar") || l.Contains("pipe") || l.Contains("bat")
               || l.Contains("sword") || l.Contains("brassknuckles") || l.Contains("kukri") || l.Contains("cleaver");
    }

    private static List<BridgeItemNode> Flatten(BridgeItemNode? hands, IEnumerable<BridgeItemNode> equipment)
    {
        var list = new List<BridgeItemNode>();
        void Walk(BridgeItemNode? n)
        {
            if (n is null) return;
            list.Add(n);
            foreach (var a in n.Attachments) Walk(a);
            foreach (var c in n.Cargo) Walk(c);
        }
        Walk(hands);
        foreach (var e in equipment) Walk(e);
        return list;
    }

    private static bool TryParseXYZ(string? pos, out double x, out double y, out double z)
    {
        x = 0; y = 0; z = 0;
        if (string.IsNullOrWhiteSpace(pos)) return false;
        var p = pos.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (p.Length < 3) return false;
        return double.TryParse(p[0], NumberStyles.Float, CultureInfo.InvariantCulture, out x)
               && double.TryParse(p[1], NumberStyles.Float, CultureInfo.InvariantCulture, out y)
               && double.TryParse(p[2], NumberStyles.Float, CultureInfo.InvariantCulture, out z);
    }
}
