using System.Text.Json;
using Warden.Core.Bridge;
using Warden.Core.Config;
using Warden.Core.Dev;
using Warden.Core.Plugins;
using Warden.Core.Server;
using Warden.Core.Steam;
using Xunit;

namespace Warden.Tests;

public class PluginsTests
{
    [Fact]
    public void Discover_CombinesModsDiskAndBridgeTelemetry()
    {
        using var env = new TestEnv();
        var coreSrc = Path.Combine(env.Root, "vatra-core");
        Directory.CreateDirectory(coreSrc);
        File.WriteAllText(Path.Combine(coreSrc, "config.cpp"), "class CfgPatches {};");
        ModManager.AddProject(env.Ctx, "Vatra_Core", coreSrc);

        // Disk config under profiles/Vatra/Crafting/recipes.json
        PluginStore.WriteConfig(env.Ctx, "Crafting", "recipes.json", "{\"schemaVersion\":1,\"recipes\":[]}");
        // Players folder must NOT be discovered as a plugin
        Directory.CreateDirectory(Path.Combine(PluginStore.RootDir(env.Ctx), "Players"));

        var bridge = new BridgeService(env.Ctx);
        bridge.RecordHeartbeat(new BridgeHeartbeat
        {
            Plugins = new() { new BridgePluginTelemetry("Core", "0.2.0", "profiles/Vatra/Core") },
        });

        var list = PluginStore.Discover(env.Ctx, bridge);
        Assert.Equal(2, list.Count);
        Assert.Equal("Core", list[0].Id);
        Assert.True(list[0].Installed);
        Assert.True(list[0].Live);
        Assert.Equal("0.2.0", list[0].Version);

        Assert.Equal("Crafting", list[1].Id);
        Assert.False(list[1].Installed);
        Assert.True(list[1].HasConfig);
        Assert.Contains("recipes.json", list[1].ConfigFiles);
        Assert.DoesNotContain(list, x => x.Id.Equals("Players", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void WriteConfig_RejectsTraversalAndInvalidJson_AndKeepsHistory()
    {
        using var env = new TestEnv();

        Assert.Throws<WardenException>(() => PluginStore.ResolveConfigPath(env.Ctx, "../escape", "config.json"));
        Assert.Throws<WardenException>(() => PluginStore.ResolveConfigPath(env.Ctx, "Players", "p.json"));
        Assert.Throws<WardenException>(() => PluginStore.ResolveConfigPath(env.Ctx, "Core", "../secret.json"));
        Assert.Throws<WardenException>(() => PluginStore.ResolveConfigPath(env.Ctx, "Core", "notes.txt"));
        Assert.Throws<WardenException>(() => PluginStore.WriteConfig(env.Ctx, "Core", "config.json", "{bad json"));

        var w1 = PluginStore.WriteConfig(env.Ctx, "Core", "config.json", "{\"a\":1}");
        Assert.True(w1.Exists);
        Assert.DoesNotContain("\r\n", w1.Content);

        var w2 = PluginStore.WriteConfig(env.Ctx, "Core", "config.json", "{\"a\":2}");
        Assert.Contains("\"a\": 2", w2.Content);

        var histDir = Path.Combine(PluginStore.HistoryDir(env.Ctx), "Core");
        Assert.True(Directory.Exists(histDir));
        Assert.Single(Directory.GetFiles(histDir, "config.json.*"));
    }

    [Fact]
    public void EnsureDefaultCoreConfig_CreatesOnce()
    {
        using var env = new TestEnv();
        var created = PluginStore.EnsureDefaultCoreConfig(env.Ctx);
        Assert.True(created.Exists);
        using var doc = JsonDocument.Parse(created.Content);
        Assert.Equal("uk", doc.RootElement.GetProperty("defaultLanguage").GetString());
        Assert.True(doc.RootElement.GetProperty("playerDamage").GetBoolean());
        Assert.True(doc.RootElement.GetProperty("playerRobbery").GetBoolean());
        Assert.False(doc.RootElement.TryGetProperty("currencyName", out _));
        Assert.False(doc.RootElement.TryGetProperty("startingBalance", out _));

        PluginStore.WriteConfig(env.Ctx, "Core", "config.json", "{\"defaultLanguage\":\"en\"}");
        var second = PluginStore.EnsureDefaultCoreConfig(env.Ctx);
        Assert.Contains("en", second.Content);
    }

    [Fact]
    public void ModCheck_AcceptsBridgeAndCoreConfigStructures()
    {
        using var env = new TestEnv();
        var bridge = Path.Combine(env.Root, "WardenBridge");
        Directory.CreateDirectory(Path.Combine(bridge, "scripts", "3_Game"));
        Directory.CreateDirectory(Path.Combine(bridge, "scripts", "5_Mission"));
        File.WriteAllText(Path.Combine(bridge, "config.cpp"), """
            class CfgPatches { class WardenBridge { requiredAddons[] = { "DZ_Data", "DZ_Scripts" }; }; };
            class CfgMods { class WardenBridge { class defs {
                class gameScriptModule { files[] = { "WardenBridge/scripts/3_Game" }; };
                class missionScriptModule { files[] = { "WardenBridge/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "WardenBridge", bridge, serverOnly: true);

        var core = Path.Combine(env.Root, "Vatra_Core");
        Directory.CreateDirectory(Path.Combine(core, "scripts", "3_Game"));
        Directory.CreateDirectory(Path.Combine(core, "scripts", "4_World"));
        Directory.CreateDirectory(Path.Combine(core, "scripts", "5_Mission"));
        File.WriteAllText(Path.Combine(core, "config.cpp"), """
            class CfgPatches { class Vatra_Core { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts" }; }; };
            class CfgMods { class Vatra_Core { class defs {
                class gameScriptModule { files[] = { "Vatra_Core/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Core/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Core/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Core", core);

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[1]));
    }

    [Fact]
    public void ModCheck_AcceptsVatraUiAndDiscoversPlugin()
    {
        using var env = new TestEnv();
        var ui = Path.Combine(env.Root, "vatra-ui");
        Directory.CreateDirectory(Path.Combine(ui, "scripts", "3_Game", "Vatra_UI"));
        Directory.CreateDirectory(Path.Combine(ui, "scripts", "4_World", "Vatra_UI"));
        Directory.CreateDirectory(Path.Combine(ui, "scripts", "5_Mission", "Vatra_UI"));
        File.WriteAllText(Path.Combine(ui, "config.cpp"), """
            class CfgPatches { class Vatra_UI { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_UI { inputs = "Vatra_UI/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_UI/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_UI/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_UI/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_UI", ui);
        PluginStore.WriteConfig(env.Ctx, "UI", "config.json", "{\"schemaVersion\":1,\"hud\":{\"enabled\":true}}");
        PluginStore.WriteConfig(env.Ctx, "UI", "translations_uk.json", "{\"schemaVersion\":1,\"items\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        var list = PluginStore.Discover(env.Ctx);
        var uiPlugin = Assert.Single(list);
        Assert.Equal("UI", uiPlugin.Id);
        Assert.True(uiPlugin.Installed);
        Assert.True(uiPlugin.HasConfig);
        Assert.Equal(2, uiPlugin.ConfigFiles.Count);
        Assert.Contains("config.json", uiPlugin.ConfigFiles);
        Assert.Contains("translations_uk.json", uiPlugin.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraSocialAndDiscoversPlugin()
    {
        using var env = new TestEnv();
        var social = Path.Combine(env.Root, "vatra-social");
        Directory.CreateDirectory(Path.Combine(social, "scripts", "3_Game", "Vatra_Social"));
        Directory.CreateDirectory(Path.Combine(social, "scripts", "4_World", "Vatra_Social"));
        Directory.CreateDirectory(Path.Combine(social, "scripts", "5_Mission", "Vatra_Social"));
        File.WriteAllText(Path.Combine(social, "config.cpp"), """
            class CfgPatches { class Vatra_Social { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Social { inputs = "Vatra_Social/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Social/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Social/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Social/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Social", social);
        PluginStore.WriteConfig(env.Ctx, "Social", "config.json", "{\"schemaVersion\":1,\"party\":{\"maxMembers\":6}}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        var list = PluginStore.Discover(env.Ctx);
        var socialPlugin = Assert.Single(list);
        Assert.Equal("Social", socialPlugin.Id);
        Assert.True(socialPlugin.Installed);
        Assert.True(socialPlugin.HasConfig);
        Assert.Contains("config.json", socialPlugin.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraSkillsMedAndDiscoversPlugin()
    {
        using var env = new TestEnv();
        var skills = Path.Combine(env.Root, "vatra-skills-med");
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "3_Game", "Vatra_SkillsMed"));
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "4_World", "Vatra_SkillsMed"));
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "5_Mission", "Vatra_SkillsMed"));
        File.WriteAllText(Path.Combine(skills, "config.cpp"), """
            class CfgPatches { class Vatra_SkillsMed { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "DZ_Gear_Medical", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_SkillsMed { inputs = "Vatra_SkillsMed/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_SkillsMed/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_SkillsMed/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_SkillsMed/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_SkillsMed", skills);
        PluginStore.WriteConfig(env.Ctx, "SkillsMed", "config.json", "{\"schemaVersion\":1,\"enabled\":true,\"maxLevel\":20}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        var list = PluginStore.Discover(env.Ctx);
        var skillsPlugin = Assert.Single(list);
        Assert.Equal("SkillsMed", skillsPlugin.Id);
        Assert.True(skillsPlugin.Installed);
        Assert.True(skillsPlugin.HasConfig);
        Assert.Contains("config.json", skillsPlugin.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraItemsAndCraftingAndDiscoversMultifilePlugin()
    {
        using var env = new TestEnv();
        var items = Path.Combine(env.Root, "vatra-items");
        Directory.CreateDirectory(items);
        File.WriteAllText(Path.Combine(items, "config.cpp"), """
            class CfgPatches { class Vatra_Items { requiredAddons[] = { "DZ_Data" }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Items", items);

        var crafting = Path.Combine(env.Root, "vatra-crafting");
        Directory.CreateDirectory(Path.Combine(crafting, "scripts", "3_Game", "Vatra_Crafting"));
        Directory.CreateDirectory(Path.Combine(crafting, "scripts", "4_World", "Vatra_Crafting"));
        Directory.CreateDirectory(Path.Combine(crafting, "scripts", "5_Mission", "Vatra_Crafting"));
        File.WriteAllText(Path.Combine(crafting, "config.cpp"), """
            class CfgPatches { class Vatra_Crafting { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Crafting { inputs = "Vatra_Crafting/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Crafting/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Crafting/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Crafting/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Crafting", crafting);

        PluginStore.WriteConfig(env.Ctx, "Crafting", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Crafting", "recipes.json", "{\"schemaVersion\":1,\"recipes\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Crafting", "mining.json", "{\"schemaVersion\":1,\"oreNodes\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[1]));

        var list = PluginStore.Discover(env.Ctx);
        Assert.Equal(2, list.Count);
        var craftPlugin = list.Single(x => x.Id == "Crafting");
        Assert.True(craftPlugin.Installed);
        Assert.True(craftPlugin.HasConfig);
        Assert.Contains("config.json", craftPlugin.ConfigFiles);
        Assert.Contains("recipes.json", craftPlugin.ConfigFiles);
        Assert.Contains("mining.json", craftPlugin.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraSkillsAndVatraMedAndDiscoversMultifilePlugins()
    {
        using var env = new TestEnv();
        var skills = Path.Combine(env.Root, "vatra-skills");
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "3_Game", "Vatra_Skills"));
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "4_World", "Vatra_Skills"));
        Directory.CreateDirectory(Path.Combine(skills, "scripts", "5_Mission", "Vatra_Skills"));
        File.WriteAllText(Path.Combine(skills, "config.cpp"), """
            class CfgPatches { class Vatra_Skills { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Skills { inputs = "Vatra_Skills/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Skills/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Skills/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Skills/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Skills", skills);

        var med = Path.Combine(env.Root, "vatra-med");
        Directory.CreateDirectory(Path.Combine(med, "scripts", "3_Game", "Vatra_Med"));
        Directory.CreateDirectory(Path.Combine(med, "scripts", "4_World", "Vatra_Med"));
        Directory.CreateDirectory(Path.Combine(med, "scripts", "5_Mission", "Vatra_Med"));
        File.WriteAllText(Path.Combine(med, "config.cpp"), """
            class CfgPatches { class Vatra_Med { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "DZ_Gear_Medical", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Med { class defs {
                class gameScriptModule { files[] = { "Vatra_Med/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Med/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Med/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Med", med);

        PluginStore.WriteConfig(env.Ctx, "Skills", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Skills", "perks.json", "{\"schemaVersion\":1,\"perks\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Med", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Med", "diseases.json", "{\"schemaVersion\":1,\"diseases\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Med", "wounds.json", "{\"schemaVersion\":1}");
        PluginStore.WriteConfig(env.Ctx, "Med", "med_recipes.json", "{\"schemaVersion\":1,\"recipes\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[1]));

        var list = PluginStore.Discover(env.Ctx);
        var sk = list.Single(x => x.Id == "Skills");
        Assert.Contains("config.json", sk.ConfigFiles);
        Assert.Contains("perks.json", sk.ConfigFiles);
        var md = list.Single(x => x.Id == "Med");
        Assert.Contains("config.json", md.ConfigFiles);
        Assert.Contains("diseases.json", md.ConfigFiles);
        Assert.Contains("wounds.json", md.ConfigFiles);
        Assert.Contains("med_recipes.json", md.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraHomesteadAndDiscoversMultifilePlugin()
    {
        using var env = new TestEnv();
        var hs = Path.Combine(env.Root, "vatra-homestead");
        Directory.CreateDirectory(Path.Combine(hs, "scripts", "3_Game", "Vatra_Homestead"));
        Directory.CreateDirectory(Path.Combine(hs, "scripts", "4_World", "Vatra_Homestead"));
        Directory.CreateDirectory(Path.Combine(hs, "scripts", "5_Mission", "Vatra_Homestead"));
        File.WriteAllText(Path.Combine(hs, "config.cpp"), """
            class CfgPatches { class Vatra_Homestead { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "DZ_Gear_Cultivation", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Homestead { class defs {
                class gameScriptModule { files[] = { "Vatra_Homestead/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Homestead/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Homestead/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Homestead", hs);

        PluginStore.WriteConfig(env.Ctx, "Homestead", "config.json", "{\"schemaVersion\":2,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Homestead", "farming.json", "{\"schemaVersion\":1,\"crops\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Homestead", "recipes.json", "{\"schemaVersion\":2,\"recipes\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Homestead", "drinks.json", "{\"schemaVersion\":1,\"drinks\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Homestead", "vending.json", "{\"schemaVersion\":1,\"machines\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));

        var list = PluginStore.Discover(env.Ctx);
        var pl = Assert.Single(list);
        Assert.Equal("Homestead", pl.Id);
        Assert.True(pl.Installed);
        Assert.True(pl.HasConfig);
        Assert.Contains("config.json", pl.ConfigFiles);
        Assert.Contains("farming.json", pl.ConfigFiles);
        Assert.Contains("recipes.json", pl.ConfigFiles);
        Assert.Contains("drinks.json", pl.ConfigFiles);
        Assert.Contains("vending.json", pl.ConfigFiles);
    }

    [Fact]
    public void ModCheck_AcceptsVatraEconomyAndDiscoversMultifilePlugin()
    {
        using var env = new TestEnv();
        var eco = Path.Combine(env.Root, "vatra-economy");
        Directory.CreateDirectory(Path.Combine(eco, "scripts", "3_Game", "Vatra_Economy"));
        Directory.CreateDirectory(Path.Combine(eco, "scripts", "4_World", "Vatra_Economy"));
        Directory.CreateDirectory(Path.Combine(eco, "scripts", "5_Mission", "Vatra_Economy"));
        File.WriteAllText(Path.Combine(eco, "config.cpp"), """
            class CfgPatches { class Vatra_Economy { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Economy { inputs = "Vatra_Economy/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Economy/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Economy/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Economy/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Economy", eco);

        PluginStore.WriteConfig(env.Ctx, "Economy", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Economy", "traders.json", "{\"schemaVersion\":1,\"traders\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Economy", "catalog.json", "{\"schemaVersion\":1,\"categories\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Economy", "auction.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Economy", "garage.json", "{\"schemaVersion\":1,\"enabled\":true,\"terminals\":[]}");

        // Runtime state files inside .state/ must NOT be discovered as config files
        var stateMailDir = Path.Combine(PluginStore.RootDir(env.Ctx), "Economy", ".state", "mail");
        Directory.CreateDirectory(stateMailDir);
        File.WriteAllText(Path.Combine(stateMailDir, "76561198000000000.json"), "{\"messages\":[]}");
        File.WriteAllText(Path.Combine(PluginStore.RootDir(env.Ctx), "Economy", ".state", "auction.json"), "{\"lots\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));

        var list = PluginStore.Discover(env.Ctx);
        var pl = Assert.Single(list);
        Assert.Equal("Economy", pl.Id);
        Assert.True(pl.Installed);
        Assert.True(pl.HasConfig);
        Assert.Equal(5, pl.ConfigFiles.Count);
        Assert.Contains("config.json", pl.ConfigFiles);
        Assert.Contains("traders.json", pl.ConfigFiles);
        Assert.Contains("catalog.json", pl.ConfigFiles);
        Assert.Contains("auction.json", pl.ConfigFiles);
        Assert.Contains("garage.json", pl.ConfigFiles);
        Assert.DoesNotContain(pl.ConfigFiles, f => f.Contains(".state", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void ModCheck_AcceptsVatraProgressionAndDiscoversMultifilePlugin()
    {
        using var env = new TestEnv();
        var prog = Path.Combine(env.Root, "vatra-progression");
        Directory.CreateDirectory(Path.Combine(prog, "scripts", "3_Game", "Vatra_Progression"));
        Directory.CreateDirectory(Path.Combine(prog, "scripts", "4_World", "Vatra_Progression"));
        Directory.CreateDirectory(Path.Combine(prog, "scripts", "5_Mission", "Vatra_Progression"));
        File.WriteAllText(Path.Combine(prog, "config.cpp"), """
            class CfgPatches { class Vatra_Progression { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Progression { inputs = "Vatra_Progression/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Progression/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Progression/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Progression/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Progression", prog);

        PluginStore.WriteConfig(env.Ctx, "Progression", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Progression", "quests.json", "{\"schemaVersion\":1,\"quests\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Progression", "battlepass.json", "{\"schemaVersion\":1,\"tiers\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Progression", "events.json", "{\"schemaVersion\":1,\"events\":[]}");

        var stateDir = Path.Combine(PluginStore.RootDir(env.Ctx), "Progression", ".state");
        Directory.CreateDirectory(stateDir);
        File.WriteAllText(Path.Combine(stateDir, "fishing_leaderboard.json"), "{\"weekKey\":\"2026-W50\",\"entries\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));

        var list = PluginStore.Discover(env.Ctx);
        var pl = Assert.Single(list);
        Assert.Equal("Progression", pl.Id);
        Assert.True(pl.Installed);
        Assert.True(pl.HasConfig);
        Assert.Equal(4, pl.ConfigFiles.Count);
        Assert.Contains("config.json", pl.ConfigFiles);
        Assert.Contains("quests.json", pl.ConfigFiles);
        Assert.Contains("battlepass.json", pl.ConfigFiles);
        Assert.Contains("events.json", pl.ConfigFiles);
        Assert.DoesNotContain(pl.ConfigFiles, f => f.Contains(".state", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void ModCheck_AcceptsVatraNotificationMapAndDropsAndDiscoversMultifilePlugins()
    {
        using var env = new TestEnv();

        var notif = Path.Combine(env.Root, "vatra-notification");
        Directory.CreateDirectory(Path.Combine(notif, "scripts", "3_Game", "Vatra_Notification"));
        Directory.CreateDirectory(Path.Combine(notif, "scripts", "4_World", "Vatra_Notification"));
        Directory.CreateDirectory(Path.Combine(notif, "scripts", "5_Mission", "Vatra_Notification"));
        File.WriteAllText(Path.Combine(notif, "config.cpp"), """
            class CfgPatches { class Vatra_Notification { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Notification { class defs {
                class gameScriptModule { files[] = { "Vatra_Notification/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Notification/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Notification/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Notification", notif);

        var mapMod = Path.Combine(env.Root, "vatra-map");
        Directory.CreateDirectory(Path.Combine(mapMod, "scripts", "3_Game", "Vatra_Map"));
        Directory.CreateDirectory(Path.Combine(mapMod, "scripts", "4_World", "Vatra_Map"));
        Directory.CreateDirectory(Path.Combine(mapMod, "scripts", "5_Mission", "Vatra_Map"));
        File.WriteAllText(Path.Combine(mapMod, "config.cpp"), """
            class CfgPatches { class Vatra_Map { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Map { inputs = "Vatra_Map/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_Map/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Map/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Map/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Map", mapMod);

        var drops = Path.Combine(env.Root, "vatra-drops");
        Directory.CreateDirectory(Path.Combine(drops, "scripts", "3_Game", "Vatra_Drops"));
        Directory.CreateDirectory(Path.Combine(drops, "scripts", "4_World", "Vatra_Drops"));
        Directory.CreateDirectory(Path.Combine(drops, "scripts", "5_Mission", "Vatra_Drops"));
        File.WriteAllText(Path.Combine(drops, "config.cpp"), """
            class CfgPatches { class Vatra_Drops { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "DZ_Gear_Camping", "DZ_Gear_Consumables", "DZ_Structures_Wrecks", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_Drops { class defs {
                class gameScriptModule { files[] = { "Vatra_Drops/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_Drops/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_Drops/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_Drops", drops);

        PluginStore.WriteConfig(env.Ctx, "Notification", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Notification", "scheduled.json", "{\"schemaVersion\":1,\"entries\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Notification", "news.json", "{\"schemaVersion\":1,\"entries\":[]}");

        PluginStore.WriteConfig(env.Ctx, "Map", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Map", "markers.json", "{\"schemaVersion\":1,\"serverMarkers\":[]}");

        PluginStore.WriteConfig(env.Ctx, "Drops", "config.json", "{\"schemaVersion\":1,\"enabled\":true}");
        PluginStore.WriteConfig(env.Ctx, "Drops", "drops.json", "{\"schemaVersion\":1,\"dropTypes\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Drops", "loot.json", "{\"schemaVersion\":1,\"tables\":[]}");
        PluginStore.WriteConfig(env.Ctx, "Drops", "points.json", "{\"schemaVersion\":1,\"points\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[1]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[2]));

        var list = PluginStore.Discover(env.Ctx);
        var plNotif = list.Single(x => x.Id == "Notification");
        Assert.True(plNotif.Installed);
        Assert.Equal(3, plNotif.ConfigFiles.Count);

        var plMap = list.Single(x => x.Id == "Map");
        Assert.True(plMap.Installed);
        Assert.Equal(2, plMap.ConfigFiles.Count);

        var plDrops = list.Single(x => x.Id == "Drops");
        Assert.True(plDrops.Installed);
        Assert.Equal(4, plDrops.ConfigFiles.Count);
    }

    [Fact]
    public void ModCheck_AcceptsVatraBaseRegAndDungeonBookingAndDiscoversMultifilePlugins()
    {
        using var env = new TestEnv();

        var baseReg = Path.Combine(env.Root, "vatra-basereg");
        Directory.CreateDirectory(Path.Combine(baseReg, "scripts", "3_Game", "Vatra_BaseReg"));
        Directory.CreateDirectory(Path.Combine(baseReg, "scripts", "4_World", "Vatra_BaseReg"));
        Directory.CreateDirectory(Path.Combine(baseReg, "scripts", "5_Mission", "Vatra_BaseReg"));
        File.WriteAllText(Path.Combine(baseReg, "config.cpp"), """
            class CfgPatches { class Vatra_BaseReg { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_BaseReg { inputs = "Vatra_BaseReg/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_BaseReg/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_BaseReg/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_BaseReg/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_BaseReg", baseReg);

        var dungeon = Path.Combine(env.Root, "vatra-dungeonbooking");
        Directory.CreateDirectory(Path.Combine(dungeon, "scripts", "3_Game", "Vatra_DungeonBooking"));
        Directory.CreateDirectory(Path.Combine(dungeon, "scripts", "4_World", "Vatra_DungeonBooking"));
        Directory.CreateDirectory(Path.Combine(dungeon, "scripts", "5_Mission", "Vatra_DungeonBooking"));
        File.WriteAllText(Path.Combine(dungeon, "config.cpp"), """
            class CfgPatches { class Vatra_DungeonBooking { requiredAddons[] = { "DZ_Data", "DZ_Scripts", "JM_CF_Scripts", "Vatra_Core" }; }; };
            class CfgMods { class Vatra_DungeonBooking { inputs = "Vatra_DungeonBooking/inputs.xml"; class defs {
                class gameScriptModule { files[] = { "Vatra_DungeonBooking/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "Vatra_DungeonBooking/scripts/4_World" }; };
                class missionScriptModule { files[] = { "Vatra_DungeonBooking/scripts/5_Mission" }; };
            }; }; };
            """);
        ModManager.AddProject(env.Ctx, "Vatra_DungeonBooking", dungeon);

        PluginStore.WriteConfig(env.Ctx, "BaseReg", "config.json", "{\"schemaVersion\":1,\"enabled\":true,\"defaultFlagRadiusM\":60}");
        PluginStore.WriteConfig(env.Ctx, "BaseReg", "zones.json", "{\"schemaVersion\":1,\"zones\":[]}");
        Directory.CreateDirectory(Path.Combine(PluginStore.RootDir(env.Ctx), "BaseReg", ".state"));
        File.WriteAllText(Path.Combine(PluginStore.RootDir(env.Ctx), "BaseReg", ".state", "bases.json"), "{\"nextSeq\":1,\"bases\":[]}");

        PluginStore.WriteConfig(env.Ctx, "DungeonBooking", "config.json", "{\"schemaVersion\":1,\"enabled\":true,\"slotDurationMinutes\":60}");
        PluginStore.WriteConfig(env.Ctx, "DungeonBooking", "dungeons.json", "{\"schemaVersion\":1,\"dungeons\":[]}");
        Directory.CreateDirectory(Path.Combine(PluginStore.RootDir(env.Ctx), "DungeonBooking", ".state"));
        File.WriteAllText(Path.Combine(PluginStore.RootDir(env.Ctx), "DungeonBooking", ".state", "bookings.json"), "{\"nextSeq\":1,\"bookings\":[]}");

        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[0]));
        Assert.Empty(ModCheck.Check(env.Ctx, env.Ctx.Profile.Mods[1]));

        var list = PluginStore.Discover(env.Ctx);
        var plBaseReg = list.Single(x => x.Id == "BaseReg");
        Assert.True(plBaseReg.Installed);
        Assert.True(plBaseReg.HasConfig);
        Assert.Equal(2, plBaseReg.ConfigFiles.Count);
        Assert.Contains("config.json", plBaseReg.ConfigFiles);
        Assert.Contains("zones.json", plBaseReg.ConfigFiles);
        Assert.DoesNotContain(plBaseReg.ConfigFiles, f => f.Contains(".state", StringComparison.OrdinalIgnoreCase));

        var plDungeon = list.Single(x => x.Id == "DungeonBooking");
        Assert.True(plDungeon.Installed);
        Assert.True(plDungeon.HasConfig);
        Assert.Equal(2, plDungeon.ConfigFiles.Count);
        Assert.Contains("config.json", plDungeon.ConfigFiles);
        Assert.Contains("dungeons.json", plDungeon.ConfigFiles);
        Assert.DoesNotContain(plDungeon.ConfigFiles, f => f.Contains(".state", StringComparison.OrdinalIgnoreCase));
    }
}
