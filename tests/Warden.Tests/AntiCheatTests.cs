using Warden.Core.Bridge;
using Warden.Core.Roster;
using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class AntiCheatTests
{
    private const string SteamA = "76561198000000001";
    private const string SteamB = "76561198000000002";

    [Fact]
    public void SpeedTeleport_DetectsJump_ButSkipsAfterAdminTeleport()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 10 1000", 100, 5000, true) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1800 10 1000", 100, 5000, true) } });

        var alerts = ac.Store.Query(10);
        Assert.Single(alerts);
        Assert.Equal("speed_teleport", alerts[0].Rule);
        Assert.Equal("high", alerts[0].Severity);
        Assert.Contains("possibly admin teleport", alerts[0].Summary);

        // Deduplication suppresses another alert within 60s
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "2600 10 1000", 100, 5000, true) } });
        Assert.Single(ac.Store.Query(10));

        // After cooldown + admin teleport audit entry, teleport is suppressed
        now = now.AddSeconds(90);
        roster.AdminAudit.Add(new AdminAuditEntry { TimestampUtc = now, Action = "teleport", TargetSteam64 = SteamA, Ok = true });
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "3000 10 1000", 100, 5000, true) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "4500 10 1000", 100, 5000, true) } });
        Assert.Single(ac.Store.Query(10));
    }

    [Fact]
    public void FlyHeight_RequiresTwoConsecutiveTicks_AndIgnoresVehicles()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: false, HeightAboveGround: 40) } });
        Assert.Empty(ac.Store.Query(10));

        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: true, HeightAboveGround: 40) } });
        Assert.Empty(ac.Store.Query(10));

        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: false, HeightAboveGround: 70) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: false, HeightAboveGround: 72) } });
        var alerts = ac.Store.Query(10);
        Assert.Single(alerts);
        Assert.Equal("fly_height", alerts[0].Rule);
        Assert.Equal("high", alerts[0].Severity);
    }

    [Fact]
    public void DupeNetId_AndCloneHealth_AreDetected()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        void Beat() => bridge.RecordHeartbeat(new BridgeHeartbeat
        {
            BridgeVersion = "0.4.2",
            Players = new()
            {
                new BridgePlayer(SteamA, "Alpha", "100 0 100", 100, 5000, true),
                new BridgePlayer(SteamB, "Bravo", "120 0 120", 100, 5000, true),
            },
        });

        Beat();
        var bravoSnap = new BridgePlayerSnapshot
        {
            SteamId = SteamB,
            Name = "Bravo",
            Hands = new BridgeItemNode { Id = "99:1", Type = "AKM", Slot = "Hands", Health = 0.8 },
        };
        bridge.RecordPlayerSnapshot(bravoSnap);
        ac.OnPlayerSnapshot(bravoSnap);

        now = now.AddSeconds(10);
        var alphaSnap = new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Alpha",
            Equipment = new()
            {
                new BridgeItemNode { Id = "99:1", Type = "AKM", Slot = "Shoulder", Health = 0.6341 },
                new BridgeItemNode { Id = "10:1", Type = "M4A1", Slot = "Cargo", Health = 0.6341 },
                new BridgeItemNode { Id = "10:2", Type = "M4A1", Slot = "Cargo", Health = 0.6341 },
                new BridgeItemNode { Id = "10:3", Type = "M4A1", Slot = "Cargo", Health = 0.6341 },
            },
        };
        bridge.RecordPlayerSnapshot(alphaSnap);
        ac.OnPlayerSnapshot(alphaSnap);

        var rules = ac.Store.Query(10).Select(a => a.Rule).ToList();
        Assert.Contains("dupe_clone_health", rules);
        Assert.DoesNotContain("dupe_netid", rules);
        var req1 = bridge.PollPending();
        Assert.Contains(req1, c => c.Cmd == "snapshot_player" && c.Payload == SteamB);

        // Fresh snapshot from Bravo still holding 99:1 triggers re-check of Alpha
        now = now.AddSeconds(5);
        Beat();
        bridge.RecordPlayerSnapshot(bravoSnap);
        ac.OnPlayerSnapshot(bravoSnap);
        Assert.DoesNotContain("dupe_netid", ac.Store.Query(10).Select(a => a.Rule));
        var req2 = bridge.PollPending();
        Assert.Contains(req2, c => c.Cmd == "snapshot_player" && c.Payload == SteamA);

        // Fresh snapshot from Alpha still holding 99:1 confirms dupe_netid
        now = now.AddSeconds(5);
        Beat();
        bridge.RecordPlayerSnapshot(alphaSnap);
        ac.OnPlayerSnapshot(alphaSnap);
        var alerts = ac.Store.Query(10);
        var dupe = alerts.FirstOrDefault(a => a.Rule == "dupe_netid");
        Assert.NotNull(dupe);
        Assert.Equal("critical", dupe!.Severity);
    }

    [Fact]
    public void DupeNetId_ItemTransferBetweenPlayers_NoFalseAlert()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        void Beat() => bridge.RecordHeartbeat(new BridgeHeartbeat
        {
            BridgeVersion = "0.4.2",
            Players = new()
            {
                new BridgePlayer(SteamA, "Alpha", "100 0 100", 100, 5000, true),
                new BridgePlayer(SteamB, "Bravo", "120 0 120", 100, 5000, true),
            },
        });

        Beat();
        var bravoWith = new BridgePlayerSnapshot
        {
            SteamId = SteamB,
            Name = "Bravo",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        };
        bridge.RecordPlayerSnapshot(bravoWith);
        ac.OnPlayerSnapshot(bravoWith);

        now = now.AddSeconds(110);
        Beat();
        var alphaWith = new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Alpha",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        };
        bridge.RecordPlayerSnapshot(alphaWith);
        ac.OnPlayerSnapshot(alphaWith);
        Assert.Empty(ac.Store.Query(10));

        // Bravo's fresh snapshot no longer has the AKM
        now = now.AddSeconds(2);
        var bravoWithout = new BridgePlayerSnapshot { SteamId = SteamB, Name = "Bravo" };
        bridge.RecordPlayerSnapshot(bravoWithout);
        ac.OnPlayerSnapshot(bravoWithout);
        Assert.Empty(ac.Store.Query(10));

        // Alpha's fresh snapshot still has it -> no alert
        now = now.AddSeconds(2);
        bridge.RecordPlayerSnapshot(alphaWith);
        ac.OnPlayerSnapshot(alphaWith);
        Assert.Empty(ac.Store.Query(10));
    }

    [Fact]
    public void DupeNetId_ItemTransferBackAndForth_NoFalseAlert()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        void Beat() => bridge.RecordHeartbeat(new BridgeHeartbeat
        {
            BridgeVersion = "0.4.2",
            Players = new()
            {
                new BridgePlayer(SteamA, "Alpha", "100 0 100", 100, 5000, true),
                new BridgePlayer(SteamB, "Bravo", "120 0 120", 100, 5000, true),
            },
        });

        Beat();
        var bravoWith = new BridgePlayerSnapshot
        {
            SteamId = SteamB,
            Name = "Bravo",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        };
        bridge.RecordPlayerSnapshot(bravoWith);
        ac.OnPlayerSnapshot(bravoWith);

        now = now.AddSeconds(110);
        Beat();
        var alphaWith = new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Alpha",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        };
        bridge.RecordPlayerSnapshot(alphaWith);
        ac.OnPlayerSnapshot(alphaWith);
        Assert.Empty(ac.Store.Query(10));

        // Alpha handed the AKM back to Bravo
        now = now.AddSeconds(2);
        bridge.RecordPlayerSnapshot(bravoWith);
        ac.OnPlayerSnapshot(bravoWith);
        Assert.Empty(ac.Store.Query(10));

        now = now.AddSeconds(2);
        var alphaWithout = new BridgePlayerSnapshot { SteamId = SteamA, Name = "Alpha" };
        bridge.RecordPlayerSnapshot(alphaWithout);
        ac.OnPlayerSnapshot(alphaWithout);
        Assert.Empty(ac.Store.Query(10));
    }

    [Fact]
    public void ContainerSpam_CombatRange_AndMultikill_AreDetected()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        var events = new List<BridgeBaseEvent>();
        for (var i = 0; i < 6; i++)
        {
            events.Add(new BridgeBaseEvent { Kind = "cargo_in", SteamId = SteamA, PlayerName = "Alpha", ObjId = "5:5", ObjType = "WoodenCrate", ItemType = "AKM" });
            events.Add(new BridgeBaseEvent { Kind = "cargo_out", SteamId = SteamA, PlayerName = "Alpha", ObjId = "5:5", ObjType = "WoodenCrate", ItemType = "AKM" });
        }
        ac.OnBaseEvents(new BridgeBaseEventsBatch { Events = events });

        ac.OnCombatEvents(new BridgeCombatBatch
        {
            Events = new()
            {
                new BridgeCombatEvent { Kind = "kill", KillerSteamId = SteamA, KillerName = "Alpha", VictimSteamId = SteamB, VictimName = "V1", WeaponType = "Mosin9130", DistanceM = 1150 },
                new BridgeCombatEvent { Kind = "kill", KillerSteamId = SteamA, KillerName = "Alpha", VictimSteamId = SteamB, VictimName = "V2", WeaponType = "AKM", DistanceM = 40 },
                new BridgeCombatEvent { Kind = "kill", KillerSteamId = SteamA, KillerName = "Alpha", VictimSteamId = SteamB, VictimName = "V3", WeaponType = "AKM", DistanceM = 45 },
            },
        });

        var rules = ac.Store.Query(20).Select(a => a.Rule).ToList();
        Assert.Contains("dupe_container_spam", rules);
        Assert.Contains("combat_range", rules);
        Assert.Contains("combat_multikill", rules);
    }

    [Fact]
    public void AntiCheatStore_PersistsStatusAndPrunesOldFiles()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var store = new AntiCheatStore(env.Ctx.StateDir, () => now);
        Directory.CreateDirectory(store.AuditDir);
        var oldFile = Path.Combine(store.AuditDir, "alerts_2026-10-01.jsonl");
        File.WriteAllText(oldFile, "{\"id\":\"old\"}\n");
        Assert.Equal(1, store.PruneOlderThan(30));
        Assert.False(File.Exists(oldFile));

        var alert = store.Add(new AntiCheatAlert { Severity = "high", Category = "dupe", Rule = "dupe_netid", Steam64 = SteamA, PlayerName = "Alpha", Summary = "test" });
        Assert.Equal(1, store.OpenCount());
        Assert.True(store.SetStatus(alert.Id, "reviewed", "Verified ok"));

        var reloaded = new AntiCheatStore(env.Ctx.StateDir, () => now);
        Assert.Equal(0, reloaded.OpenCount());
        var rev = reloaded.Query(10, status: "reviewed");
        Assert.Single(rev);
        Assert.Equal("Verified ok", rev[0].AdminNote);
    }

    [Fact]
    public void RespawnAfterDeath_DoesNotTriggerSpeedTeleport()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 10 1000", 100, 5000, true) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 10 1000", 0, 0, false) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "9000 10 9000", 100, 5000, true) } });

        Assert.Empty(ac.Store.Query(10));
    }

    [Fact]
    public void DupeNetId_IgnoresOfflinePlayerAndDifferentClass()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        // Bravo offline with same netId -> ignored
        bridge.RecordPlayerSnapshot(new BridgePlayerSnapshot
        {
            SteamId = SteamB,
            Name = "Bravo",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        });
        ac.OnPlayerSnapshot(new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Alpha",
            Hands = new BridgeItemNode { Id = "77:7", Type = "AKM", Slot = "Hands", Health = 0.9 },
        });
        Assert.Empty(ac.Store.Query(10));

        // Bravo online, same netId but different class -> ignored
        bridge.RecordHeartbeat(new BridgeHeartbeat
        {
            BridgeVersion = "0.4.1",
            Players = new()
            {
                new BridgePlayer(SteamA, "Alpha", "100 0 100", 100, 5000, true),
                new BridgePlayer(SteamB, "Bravo", "120 0 120", 100, 5000, true),
            },
        });
        ac.OnPlayerSnapshot(new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Alpha",
            Hands = new BridgeItemNode { Id = "77:7", Type = "Canteen", Slot = "Hands", Health = 0.9 },
        });
        Assert.Empty(ac.Store.Query(10));
    }

    [Fact]
    public void FlyHeight_SkipsAfterAdminTeleport()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        roster.AdminAudit.Add(new AdminAuditEntry { TimestampUtc = now, Action = "teleport", TargetSteam64 = SteamA, Ok = true });
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: false, HeightAboveGround: 75) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 90 1000", 100, 5000, true, InVehicle: false, HeightAboveGround: 75) } });

        Assert.Empty(ac.Store.Query(10));
    }

    [Fact]
    public void SpeedTeleport_VppAdmin_DowngradedToLow()
    {
        using var env = new TestEnv();
        var vppDir = Path.Combine(env.Ctx.ProfilesPath, "VPPAdminTools", "Permissions", "SuperAdmins");
        Directory.CreateDirectory(vppDir);
        File.WriteAllText(Path.Combine(vppDir, "SuperAdmins.txt"), SteamA + "\n");

        var now = new DateTime(2026, 12, 27, 20, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var ac = new AntiCheatService(env.Ctx, roster, bridge, () => now);

        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "1000 10 1000", 100, 5000, true) } });
        now = now.AddSeconds(5);
        ac.OnHeartbeat(new BridgeHeartbeat { Players = new() { new BridgePlayer(SteamA, "Alpha", "2200 10 1000", 100, 5000, true) } });

        var alerts = ac.Store.Query(10);
        Assert.Single(alerts);
        Assert.Equal("speed_teleport", alerts[0].Rule);
        Assert.Equal("low", alerts[0].Severity);
        Assert.Equal("true", alerts[0].Evidence["vppAdmin"]);
    }
}
