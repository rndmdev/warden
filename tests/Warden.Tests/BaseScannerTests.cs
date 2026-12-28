using Warden.Core.Bridge;
using Warden.Core.Roster;
using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class BaseScannerTests
{
    private const string SteamA = "76561198000000001";
    private const string SteamB = "76561198000000002";

    [Fact]
    public void BaseScanner_ClustersRegisteredUnregisteredAndStashes_AndLinksAudit()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 19, 0, 0, DateTimeKind.Utc);
        var vatraBaseDir = Path.Combine(env.Ctx.ProfilesPath, "Vatra", "BaseReg", ".state");
        Directory.CreateDirectory(vatraBaseDir);
        File.WriteAllText(Path.Combine(vatraBaseDir, "bases.json"), """
        {
          "bases": [{
            "id": "base_1",
            "name": "Alpha Fort",
            "ownerSteamId": "76561198000000001",
            "ownerName": "Alpha",
            "x": 5000, "z": 5000, "radiusM": 60, "hasFlagVerified": 1
          }]
        }
        """);

        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var scanner = new BaseScannerService(env.Ctx, roster, bridge, () => now);

        scanner.RecordWorldScan(new BridgeWorldBasesPayload
        {
            TotalTracked = 6,
            Objects = new()
            {
                // Inside registered base_1
                new BridgeWorldObject { Id = "1:1", Type = "Fence", Kind = "wall", Pos = "5010 100 5010", Health01 = 1 },
                new BridgeWorldObject { Id = "1:2", Type = "WoodenCrate", Kind = "container", Pos = "5005 100 5005", ItemCount = 7 },
                // Unregistered cluster near 8000, 8000
                new BridgeWorldObject { Id = "2:1", Type = "TerritoryFlag", Kind = "flag", Pos = "8000 100 8000", FlagHeight = 0.8 },
                new BridgeWorldObject { Id = "2:2", Type = "Fence", Kind = "gate", Pos = "8012 100 8008", Locked = true },
                new BridgeWorldObject { Id = "2:3", Type = "Barrel_Green", Kind = "container", Pos = "8005 100 8004", ItemCount = 12 },
                // Lone stash far away
                new BridgeWorldObject { Id = "3:1", Type = "WoodenCrate", Kind = "container", Pos = "2000 100 2000", ItemCount = 3 },
            },
        });

        var recorded = scanner.RecordBaseEvents(new BridgeBaseEventsBatch
        {
            Events = new()
            {
                new BridgeBaseEvent { Kind = "build", SteamId = SteamB, PlayerName = "BuilderBob", ObjId = "2:2", ObjType = "Fence", ItemType = "wall_wood", ItemQty = 1, Pos = "8012 100 8008" },
                new BridgeBaseEvent { Kind = "cargo_in", SteamId = SteamB, PlayerName = "BuilderBob", ObjId = "2:3", ObjType = "Barrel_Green", ItemType = "AKM", ItemQty = 1, Pos = "8005 100 8004" },
                new BridgeBaseEvent { Kind = "cargo_out", SteamId = SteamA, PlayerName = "Alpha", ObjId = "1:2", ObjType = "WoodenCrate", ItemType = "Ammo_762x39", ItemQty = 20, Pos = "5005 100 5005" },
            },
        });
        Assert.Equal(3, recorded);

        var summary = scanner.BuildSummary();
        Assert.Single(summary.Registered);
        Assert.Equal(1, summary.Registered[0].WallsCount);
        Assert.Equal(7, summary.Registered[0].TotalItemsInContainers);
        Assert.Single(summary.Registered[0].Builders);
        Assert.Equal("Alpha", summary.Registered[0].Builders[0].Name);

        Assert.Single(summary.Unregistered);
        Assert.Equal(1, summary.Unregistered[0].FlagsCount);
        Assert.Equal(1, summary.Unregistered[0].GatesCount);
        Assert.Equal(12, summary.Unregistered[0].TotalItemsInContainers);
        Assert.Single(summary.Unregistered[0].Builders);
        Assert.Equal("BuilderBob", summary.Unregistered[0].Builders[0].Name);
        Assert.Equal(1, summary.Unregistered[0].Builders[0].BuildEvents);
        Assert.Equal(1, summary.Unregistered[0].Builders[0].CargoEvents);

        Assert.Single(summary.Stashes);
        Assert.Equal(3, summary.Stashes[0].TotalItemsInContainers);

        // Reload from disk verifies persistence of world_scan.json and audit log
        var reloaded = new BaseScannerService(env.Ctx, roster, bridge, () => now);
        Assert.Single(reloaded.BuildSummary().Unregistered);
        Assert.Single(reloaded.Audit.Query(10, kind: "cargo_in"));
        Assert.Single(reloaded.Audit.Query(10, q: "AKM"));

        // Container snapshot cache
        reloaded.RecordContainerSnapshot(new BridgeContainerSnapshot
        {
            ContainerId = "2:3",
            Type = "Barrel_Green",
            TotalItems = 1,
            Root = new BridgeItemNode { Id = "2:3", Type = "Barrel_Green", Slot = "Container" },
        });
        Assert.NotNull(reloaded.GetContainerSnapshot("2:3"));
    }

    [Fact]
    public void BaseAuditStore_PrunesOldFiles()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);
        var audit = new BaseAuditStore(env.Ctx.StateDir, () => now);
        Directory.CreateDirectory(audit.AuditDir);
        var oldFile = Path.Combine(audit.AuditDir, "bases_2026-10-01.jsonl");
        File.WriteAllText(oldFile, "{\"kind\":\"build\"}\n");

        Assert.Equal(1, audit.PruneOlderThan(30));
        Assert.False(File.Exists(oldFile));
    }

    [Fact]
    public void ValidateTeleportCoords_RejectsZeroAndOutOfBounds()
    {
        Assert.True(BaseScannerService.ValidateTeleportCoords(8157, 0, 9141, 15360, out _));
        Assert.False(BaseScannerService.ValidateTeleportCoords(8157, 9141, 0, 15360, out _));
        Assert.False(BaseScannerService.ValidateTeleportCoords(0, 0, 5000, 15360, out _));
        Assert.False(BaseScannerService.ValidateTeleportCoords(16000, 0, 5000, 15360, out _));
        Assert.False(BaseScannerService.ValidateTeleportCoords(8157, 9141, 9141, 15360, out _));
    }

    [Fact]
    public void BaseScanner_LoneWorkbenchIsUnregisteredBase_AndStaticAltarStationIgnored()
    {
        using var env = new TestEnv();
        var ecoDir = Path.Combine(env.Ctx.ProfilesPath, "Vatra", "Economy");
        Directory.CreateDirectory(ecoDir);
        File.WriteAllText(Path.Combine(ecoDir, "safezones.json"), """
        { "zones": [{ "id": "altar", "x": 8156.0, "z": 9138.0, "radiusM": 100.0 }] }
        """);

        var now = new DateTime(2026, 12, 28, 12, 0, 0, DateTimeKind.Utc);
        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx, () => now);
        var scanner = new BaseScannerService(env.Ctx, roster, bridge, () => now);

        scanner.RecordWorldScan(new BridgeWorldBasesPayload
        {
            TotalTracked = 2,
            Objects = new()
            {
                new BridgeWorldObject { Id = "1:1", Type = "Vatra_Workbench", Kind = "station", Pos = "8160 100 9150", Health01 = 1 },
                new BridgeWorldObject { Id = "2:2", Type = "Vatra_Workbench", Kind = "station", Pos = "3000 100 4000", Health01 = 1 },
            },
        });

        var summary = scanner.BuildSummary();
        Assert.Single(summary.Unregistered);
        Assert.Equal(3000, summary.Unregistered[0].X);
        Assert.Equal(4000, summary.Unregistered[0].Z);
        Assert.Equal(1, summary.Unregistered[0].ContainersCount);
        Assert.Empty(summary.Stashes);
    }
}
