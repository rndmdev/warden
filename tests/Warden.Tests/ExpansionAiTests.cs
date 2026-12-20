using Warden.Core.Config;
using Warden.Core.Expansion;
using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class ExpansionAiTests
{
    [Fact]
    public void Detect_EmptyProfile_ReturnsNotDetected()
    {
        using var env = new TestEnv();
        var st = ExpansionAiStore.Detect(env.Ctx);
        Assert.False(st.Detected);
        Assert.False(st.ModPresent);
        Assert.False(st.HasAiSettings);
        Assert.False(st.HasPatrolSettings);
        Assert.False(st.HasLocationSettings);
        Assert.Empty(st.Loadouts);
    }

    [Fact]
    public void Detect_WorkshopModOrExistingFiles_ReturnsDetectedAndListsLoadouts()
    {
        using var env = new TestEnv();
        env.Ctx.Update(p => p.Mods.Add(new ModEntry
        {
            Name = "@DayZ-Expansion-AI",
            WorkshopId = ExpansionAiStore.WorkshopId,
            Kind = ModKind.Workshop,
            Enabled = true,
        }));

        ExpansionAiStore.Write(env.Ctx, "ai", null, "{\"m_Version\":20,\"Vaulting\":0}");
        ExpansionAiStore.Write(env.Ctx, "loadout", "BanditLoadout.json", "{\"ClassName\":\"\",\"InventoryAttachments\":[]}");
        ExpansionAiStore.Write(env.Ctx, "loadout", "AlphaLoadout.json", "{\"ClassName\":\"\",\"InventoryAttachments\":[]}");

        var st = ExpansionAiStore.Detect(env.Ctx);
        Assert.True(st.Detected);
        Assert.True(st.ModPresent);
        Assert.True(st.ModEnabled);
        Assert.True(st.HasAiSettings);
        Assert.False(st.HasPatrolSettings);
        Assert.Equal(new[] { "AlphaLoadout.json", "BanditLoadout.json" }, st.Loadouts);
    }

    [Fact]
    public void ReadWriteDelete_ValidatesPathsAndJson_SavesHistoryAndLf()
    {
        using var env = new TestEnv();

        Assert.Throws<WardenException>(() => ExpansionAiStore.ResolvePath(env.Ctx, "unknown", null));
        Assert.Throws<WardenException>(() => ExpansionAiStore.ResolvePath(env.Ctx, "loadout", "../escape.json"));
        Assert.Throws<WardenException>(() => ExpansionAiStore.ResolvePath(env.Ctx, "loadout", "sub/a.json"));
        Assert.Throws<WardenException>(() => ExpansionAiStore.ResolvePath(env.Ctx, "loadout", "notes.txt"));
        Assert.Throws<WardenException>(() => ExpansionAiStore.Write(env.Ctx, "ai", null, "{bad json"));

        var w1 = ExpansionAiStore.Write(env.Ctx, "ai", null, "{\"Vaulting\":1}");
        Assert.True(w1.Exists);
        Assert.DoesNotContain("\r\n", w1.Content);

        var w2 = ExpansionAiStore.Write(env.Ctx, "ai", null, "{\"Vaulting\":0}");
        Assert.Contains("\"Vaulting\": 0", w2.Content);
        Assert.Single(Directory.GetFiles(ExpansionAiStore.HistoryDir(env.Ctx), "ai_AISettings.json.*"));

        ExpansionAiStore.Write(env.Ctx, "loadout", "TestLoadout.json", "{\"ClassName\":\"\"}");
        var read = ExpansionAiStore.Read(env.Ctx, "loadout", "TestLoadout.json");
        Assert.True(read.Exists);

        ExpansionAiStore.DeleteLoadout(env.Ctx, "TestLoadout.json");
        Assert.False(ExpansionAiStore.Read(env.Ctx, "loadout", "TestLoadout.json").Exists);
        Assert.Single(Directory.GetFiles(ExpansionAiStore.HistoryDir(env.Ctx), "loadout_TestLoadout.json.*"));
    }
}
