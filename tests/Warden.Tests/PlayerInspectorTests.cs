using Warden.Core.Bridge;
using Warden.Core.Roster;
using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class PlayerInspectorTests
{
    private const string SteamA = "76561198000000001";
    private const string SteamB = "76561198000000002";

    [Fact]
    public void VatraReader_ParsesProfileGarageClanBasesAndAdjustsBalance()
    {
        using var env = new TestEnv();
        var vatra = Path.Combine(env.Ctx.ProfilesPath, "Vatra");
        Directory.CreateDirectory(Path.Combine(vatra, "Players"));
        Directory.CreateDirectory(Path.Combine(vatra, "Economy", ".state", "garages"));
        Directory.CreateDirectory(Path.Combine(vatra, "Social", ".state"));
        Directory.CreateDirectory(Path.Combine(vatra, "BaseReg", ".state"));

        File.WriteAllText(Path.Combine(vatra, "Players", SteamA + ".json"), """
        {
          "schemaVersion": 1,
          "steamId": "__ID__",
          "name": "Alpha",
          "balance": 12000,
          "modules": {
            "Skills": "{\"skills\":[{\"id\":\"survival\",\"level\":5,\"xp\":120,\"points\":2}],\"perks\":[{\"id\":\"surv_cold\",\"rank\":2}]}",
            "Progression": "{\"seasonId\":\"s1\",\"bpLevel\":4,\"bpXp\":250,\"hasVipPass\":1,\"weeklyFishCount\":3,\"activeQuests\":[{\"questId\":\"q_a\",\"progress\":[1,0]}],\"completedQuests\":{\"story_01\":100,\"side_01\":200}}",
            "Med": "{\"diseases\":[{\"id\":\"flu\",\"stage\":2,\"elapsedSec\":50}],\"lacerations\":1,\"lodgedBullets\":2}"
          }
        }
        """.Replace("__ID__", SteamA));

        File.WriteAllText(Path.Combine(vatra, "Economy", ".state", "garages", SteamA + ".json"), """
        {
          "steamId": "__ID__",
          "vehicles": [{
            "id": "v1", "classname": "OffroadHatchback", "displayName": "Ada 4x4",
            "health01": 0.9, "fuel": 0.5, "oil": 1, "coolant": 1, "brake": 1,
            "attachments": [{ "classname": "HatchbackWheel", "quantity": 1, "health01": 1, "children": [], "cargo": [] }],
            "cargo": [{ "classname": "TacticalBaconCan", "quantity": 1, "health01": 1, "children": [], "cargo": [] }]
          }]
        }
        """.Replace("__ID__", SteamA));

        File.WriteAllText(Path.Combine(vatra, "Social", ".state", "clans.json"), """
        { "clans": [{ "partyId": "cln_1", "partyName": "Wolves", "leaderSteamId": "__ID__", "members": [{ "steamId": "__ID__", "name": "Alpha", "online": 1, "rank": 5 }] }] }
        """.Replace("__ID__", SteamA));

        File.WriteAllText(Path.Combine(vatra, "BaseReg", ".state", "bases.json"), """
        { "bases": [{ "id": "b1", "name": "North", "ownerSteamId": "__ID__", "ownerName": "Alpha", "clanId": "cln_1", "clanName": "Wolves", "x": 5000, "z": 6000, "radiusM": 60, "hasFlagVerified": 1 }] }
        """.Replace("__ID__", SteamA));

        var reader = new VatraPlayerReader(env.Ctx.ProfilesPath);
        var p = reader.ReadProfile(SteamA);
        Assert.NotNull(p);
        Assert.Equal(12000, p!.Balance);
        Assert.Equal(5, p.Skills!.TotalLevel);
        Assert.Equal(2, p.Progression!.CompletedQuests.Count);
        Assert.True(p.Progression.HasVipPass);
        Assert.Single(p.Med!.Diseases);
        Assert.Equal(2, p.Med.LodgedBullets);

        var clanMap = reader.ReadClansBySteam();
        Assert.Equal("Wolves", clanMap[SteamA].PartyName);
        Assert.True(clanMap[SteamA].IsLeader);

        var gar = reader.ReadGarage(SteamA, "cln_1");
        Assert.Single(gar);
        Assert.Single(gar[0].Attachments);
        Assert.Single(gar[0].Cargo);

        var bases = reader.ReadBases();
        Assert.Single(bases);
        Assert.True(bases[0].HasFlagVerified);

        Assert.True(reader.AdjustBalanceOffline(SteamA, -2500, out var newBal, out _));
        Assert.Equal(9500, newBal);
        Assert.True(File.Exists(Path.Combine(vatra, "Players", SteamA + ".json.bak")));
        Assert.False(reader.AdjustBalanceOffline(SteamA, -999999, out _, out var negErr));
        Assert.Contains("Insufficient", negErr);
        Assert.False(reader.AdjustBalanceOffline(SteamA, 5_000_000, out _, out var maxErr));
        Assert.Contains("maxPersonalBalance", maxErr);
    }

    [Fact]
    public void Inspector_MergesRankingsAndSnapshots()
    {
        using var env = new TestEnv();
        var vatra = Path.Combine(env.Ctx.ProfilesPath, "Vatra");
        Directory.CreateDirectory(Path.Combine(vatra, "Players"));
        Directory.CreateDirectory(Path.Combine(vatra, "Economy"));

        File.WriteAllText(Path.Combine(vatra, "Economy", "catalog.json"), """
        { "categories": [{ "items": [{ "classname": "AKM", "buyPrice": 5000, "sellPrice": 2000 }] }] }
        """);
        File.WriteAllText(Path.Combine(vatra, "Players", SteamA + ".json"), """
        { "steamId": "__ID__", "name": "Poor", "balance": 500, "modules": {} }
        """.Replace("__ID__", SteamA));
        File.WriteAllText(Path.Combine(vatra, "Players", SteamB + ".json"), """
        { "steamId": "__ID__", "name": "Rich", "balance": 5000, "modules": {} }
        """.Replace("__ID__", SteamB));

        var sup = new Supervisor(env.Ctx);
        var roster = new PlayersService(env.Ctx, sup);
        var bridge = new BridgeService(env.Ctx);
        bridge.RecordPlayerSnapshot(new BridgePlayerSnapshot
        {
            SteamId = SteamA,
            Name = "Poor",
            Reason = "manual",
            TotalItems = 1,
            WeaponsCount = 1,
            Hands = new BridgeItemNode { Id = "1:2", Type = "AKM", Slot = "Hands", Health = 1.0 },
        });

        var inspector = new PlayerInspectorService(env.Ctx, roster, bridge);
        var byBalance = inspector.GetRankings("balance");
        Assert.Equal(2, byBalance.Count);
        Assert.Equal("Rich", byBalance[0].Name);

        var byLoot = inspector.GetRankings("loot");
        Assert.Equal("Poor", byLoot[0].Name);
        Assert.Equal(2000, byLoot[0].LootValue);
    }

    [Fact]
    public void AdminAuditStore_WritesReadsAndPrunesOldFiles()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);
        var audit = new AdminAuditStore(env.Ctx.StateDir, () => now);
        Directory.CreateDirectory(audit.AuditDir);
        var oldFile = Path.Combine(audit.AuditDir, "admin_2026-10-01.jsonl");
        File.WriteAllText(oldFile, "{\"action\":\"old\"}\n");

        var pruned = audit.PruneOlderThan(30);
        Assert.Equal(1, pruned);
        Assert.False(File.Exists(oldFile));

        audit.Add(new AdminAuditEntry { Action = "heal", TargetSteam64 = SteamA, TargetName = "Alpha", Details = "heal", Ok = true });
        var recent = audit.Recent(10, SteamA);
        Assert.Single(recent);
        Assert.Equal("heal", recent[0].Action);
    }

    [Fact]
    public void AdjustBalanceOffline_AllowsDecreasingBalanceAboveMax()
    {
        using var env = new TestEnv();
        var vatra = Path.Combine(env.Ctx.ProfilesPath, "Vatra");
        Directory.CreateDirectory(Path.Combine(vatra, "Players"));
        Directory.CreateDirectory(Path.Combine(vatra, "Economy"));

        File.WriteAllText(Path.Combine(vatra, "Economy", "config.json"), """
        { "maxPersonalBalance": 2000000 }
        """);
        File.WriteAllText(Path.Combine(vatra, "Players", SteamA + ".json"), """
        { "steamId": "__ID__", "name": "Whale", "balance": 3000000, "modules": {} }
        """.Replace("__ID__", SteamA));

        var reader = new VatraPlayerReader(env.Ctx.ProfilesPath);
        Assert.True(reader.AdjustBalanceOffline(SteamA, -500_000, out var decreased, out _));
        Assert.Equal(2_500_000, decreased);
        Assert.False(reader.AdjustBalanceOffline(SteamA, 1, out _, out var maxErr));
        Assert.Contains("maxPersonalBalance", maxErr);
    }
}
