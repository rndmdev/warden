using Warden.Core.Roster;
using Xunit;

namespace Warden.Tests;

public class BanHistoryTests
{
    [Fact]
    public void RecordBanUnbanAndUpdateNote_PersistForever()
    {
        using var env = new TestEnv();
        var now = new DateTime(2026, 12, 27, 18, 0, 0, DateTimeKind.Utc);
        var store = new BanHistoryStore(env.Ctx.StateDir, () => now);

        var b = store.RecordBan(
            target: "0123456789abcdef0123456789abcdef",
            steam64: "76561198000000042",
            playerName: "CheaterOne",
            minutes: 0,
            untilUtc: null,
            reason: "Dupe",
            note: "Caught duplicating AKM in tent");

        Assert.True(b.Active);
        Assert.Equal("Caught duplicating AKM in tent", b.Note);

        now = now.AddMinutes(5);
        Assert.True(store.UpdateNote(b.Id, "Caught duplicating AKM + NVG in tent (clip #12)"));

        now = now.AddDays(10);
        store.RecordUnban("0123456789abcdef0123456789abcdef", "Appeal accepted");

        // Reload from disk to verify persistence
        var reloaded = new BanHistoryStore(env.Ctx.StateDir, () => now);
        var all = reloaded.All();
        Assert.Single(all);
        Assert.False(all[0].Active);
        Assert.Equal("Appeal accepted", all[0].UnbanReason);
        Assert.Equal("Caught duplicating AKM + NVG in tent (clip #12)", all[0].Note);

        var bySteam = reloaded.ForTarget(null, "76561198000000042");
        Assert.Single(bySteam);
        var byGuid = reloaded.ForTarget("0123456789abcdef0123456789abcdef", null);
        Assert.Single(byGuid);
    }
}
