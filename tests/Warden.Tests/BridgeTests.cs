using System.Text.Json;
using Warden.Core.Bridge;
using Warden.Core.Config;
using Warden.Core.Server;
using Warden.Core.Steam;
using Xunit;

namespace Warden.Tests;

public class BridgeTests
{
    [Fact]
    public void Token_GeneratedPersistedAndVerified()
    {
        using var env = new TestEnv();
        var b1 = new BridgeService(env.Ctx);
        var tok = b1.EnsureToken();
        Assert.Equal(48, tok.Length);
        Assert.True(File.Exists(b1.TokenFilePath));
        Assert.True(b1.VerifyToken(tok));
        Assert.False(b1.VerifyToken("wrong-token"));
        Assert.False(b1.VerifyToken(""));
        Assert.False(b1.VerifyToken(null));

        var b2 = new BridgeService(env.Ctx);
        Assert.Equal(tok, b2.EnsureToken());
    }

    [Fact]
    public void Heartbeat_AndOnlineWindow_WorkDeterministically()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 14, 12, 0, 0, DateTimeKind.Utc);
        var b = new BridgeService(env.Ctx, () => now);

        Assert.False(b.GetSnapshot().Online);

        b.RecordHeartbeat(new BridgeHeartbeat
        {
            BridgeVersion = "0.1.0",
            ServerFps = 48.5,
            GameTime = "14:25",
            EntitiesCount = 1234,
            Players = new() { new BridgePlayer("76561198000000001", "Tester", "100 0 200", 100, 5000, true) },
            Plugins = new() { new BridgePluginTelemetry("Core", "0.1.0", "profiles/Vatra/Core") },
        });

        var snap = b.GetSnapshot();
        Assert.True(snap.Online);
        Assert.Equal("0.1.0", snap.BridgeVersion);
        Assert.Equal(48.5, snap.ServerFps);
        Assert.Single(snap.Players);
        Assert.Single(snap.Plugins);

        now = now.AddSeconds(21);
        Assert.False(b.GetSnapshot().Online);
    }

    [Fact]
    public void CommandQueue_PollTtlAndAckLifecycle()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 14, 12, 0, 0, DateTimeKind.Utc);
        var b = new BridgeService(env.Ctx, () => now);

        var c1 = b.Enqueue("ping", "", "hi", ttlSec: 30);
        var c2 = b.Enqueue("reload", "Core", "config.json", ttlSec: 10);

        // Advance 12s -> c2 expired, c1 still active
        now = now.AddSeconds(12);
        var polled = b.PollPending();
        Assert.Single(polled);
        Assert.Equal(c1.Id, polled[0].Id);

        // Polling again does not re-dispatch c1
        Assert.Empty(b.PollPending());

        // Ack c1
        Assert.True(b.Ack(new BridgeAck { Id = c1.Id, Ok = true, Message = "pong" }));
        Assert.False(b.Ack(new BridgeAck { Id = "missing", Ok = true }));

        var snap = b.GetSnapshot();
        var stored = snap.Commands.First(x => x.Id == c1.Id);
        Assert.True(stored.Acked);
        Assert.True(stored.Ok);
        Assert.Equal("pong", stored.ResultMessage);
        Assert.NotNull(c2);
    }

    [Fact]
    public void WriteModConfig_CreatesValidJsonAndMatchesStatus()
    {
        using var env = new TestEnv();
        var b = new BridgeService(env.Ctx);
        Assert.Equal((false, false, b.ModConfigPath), b.ModConfigStatus(8070));

        var path = b.WriteModConfig(8070);
        Assert.True(File.Exists(path));
        Assert.Equal((true, true, path), b.ModConfigStatus(8070));
        Assert.Equal((true, false, path), b.ModConfigStatus(9090));

        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        Assert.Equal("http://127.0.0.1:8070/api/bridge", doc.RootElement.GetProperty("endpoint").GetString());
        Assert.Equal(b.EnsureToken(), doc.RootElement.GetProperty("token").GetString());
    }

    [Fact]
    public void ServerFiles_BuildArgs_RoutesServerOnlyProjectMods()
    {
        using var env = new TestEnv();
        var bridgeSrc = Path.Combine(env.Root, "src-bridge");
        var coreSrc = Path.Combine(env.Root, "src-core");
        Directory.CreateDirectory(bridgeSrc);
        Directory.CreateDirectory(coreSrc);
        File.WriteAllText(Path.Combine(bridgeSrc, "config.cpp"), "class CfgPatches {};");
        File.WriteAllText(Path.Combine(coreSrc, "config.cpp"), "class CfgPatches {};");

        ModManager.AddProject(env.Ctx, "WardenBridge", bridgeSrc, serverOnly: true);
        ModManager.AddProject(env.Ctx, "Vatra_Core", coreSrc, serverOnly: false);

        // Simulate built PBOs
        foreach (var n in new[] { "WardenBridge", "Vatra_Core" })
        {
            var addons = Path.Combine(env.ServerDir, "@" + n, "addons");
            Directory.CreateDirectory(addons);
            File.WriteAllText(Path.Combine(addons, n + ".pbo"), "pbo");
        }

        var args = ServerFiles.BuildArgs(env.Ctx, quiet: true);
        Assert.Contains("-mod=@Vatra_Core", args);
        Assert.Contains("-serverMod=@WardenBridge", args);
        Assert.DoesNotContain(args, a => a.StartsWith("-mod=") && a.Contains("@WardenBridge"));

        ModManager.SetServerOnly(env.Ctx, "@WardenBridge", false);
        args = ServerFiles.BuildArgs(env.Ctx, quiet: true);
        Assert.Contains(args, a => a.StartsWith("-mod=") && a.Contains("@WardenBridge"));
        Assert.DoesNotContain(args, a => a.StartsWith("-serverMod="));
    }

    [Fact]
    public void BridgeJson_AcceptsEnforceNumericBools()
    {
        var hb = JsonSerializer.Deserialize<BridgeHeartbeat>(
            """{"bridgeVersion":"0.1.0","players":[{"steamId":"123","name":"P","pos":"0 0 0","health":100,"blood":5000,"alive":1}]}""",
            BridgeModelsJson.Options);
        Assert.NotNull(hb);
        Assert.Single(hb!.Players!);
        Assert.True(hb.Players![0].Alive);

        var ack = JsonSerializer.Deserialize<BridgeAck>("""{"id":"abc","ok":1,"message":"pong"}""", BridgeModelsJson.Options);
        Assert.NotNull(ack);
        Assert.True(ack!.Ok);

        var cfg = JsonSerializer.Deserialize<BridgeModConfig>("""{"enabled":1,"debugMode":0}""", BridgeModelsJson.Options);
        Assert.NotNull(cfg);
        Assert.True(cfg!.Enabled);
        Assert.False(cfg.DebugMode);
    }

    [Fact]
    public void PlayerSnapshot_AndExtendedHeartbeat_PersistAndParse()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);
        var b = new BridgeService(env.Ctx, () => now);

        var hb = JsonSerializer.Deserialize<BridgeHeartbeat>(
            """{"bridgeVersion":"0.2.0","players":[{"steamId":"76561198000000001","name":"P","pos":"100 10 200","health":95,"blood":4900,"alive":1,"shock":100,"energy":2500,"water":3000,"temp":0.5,"bleedCount":0,"stamina":0.8,"unconscious":0,"brokenLegs":0,"inVehicle":1,"vehicleType":"OffroadHatchback","handsItem":"AKM","handsAmmo":30}]}""",
            BridgeModelsJson.Options);
        Assert.NotNull(hb);
        Assert.True(hb!.Players![0].InVehicle);
        Assert.Equal("AKM", hb.Players[0].HandsItem);
        Assert.Equal(30, hb.Players[0].HandsAmmo);

        var snap = JsonSerializer.Deserialize<BridgePlayerSnapshot>(
            """{"steamId":"76561198000000001","name":"P","reason":"manual","alive":1,"unconscious":0,"inVehicle":0,"totalItems":1,"weaponsCount":1,"hands":{"id":"11:22","type":"AKM","slot":"Hands","health":0.95,"ammo":30,"ammoMax":31}}""",
            BridgeModelsJson.Options);
        Assert.NotNull(snap);
        Assert.True(b.RecordPlayerSnapshot(snap!));

        var b2 = new BridgeService(env.Ctx, () => now);
        var loaded = b2.GetPlayerSnapshot("76561198000000001");
        Assert.NotNull(loaded);
        Assert.Equal("AKM", loaded!.Hands!.Type);
        Assert.Equal("11:22", loaded.Hands.Id);
    }

    [Fact]
    public async Task EnqueueAndWaitAsync_CancelsUndispatchedCommandOnTimeout()
    {
        using var env = new TestEnv();
        var b = new BridgeService(env.Ctx);

        var res = await b.EnqueueAndWaitAsync("give_item", "", "76561198000000001|AKM|1", waitMs: 200);
        Assert.False(res.Acked);
        Assert.True(res.Cancelled);
        Assert.Empty(b.PollPending());
    }
}
