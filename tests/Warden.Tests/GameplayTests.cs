using System.Text;
using System.Text.Json.Nodes;
using Warden.Core.Gameplay;
using Warden.Core.Server;

namespace Warden.Tests;

public class GameplayTests
{
    private const string Sample = """
{
	"version": 123,
	// comment kept
	"GeneralData":
	{
		"disableBaseDamage": false,
		"disableRespawnDialog": false
	},
    "PlayerData":
	{
		"StaminaData":
		{
			"staminaMax": 100.0,
			"staminaKgToStaminaPercentPenalty": 1.75
		}
	},
	"WorldsData":
	{
		"lightingConfig": 0,
		"objectSpawnersArr": [],
		"environmentMinTemps": [-3, -2, 0, 4, 9, 14, 18, 17, 13, 11, 9, 0],
		"wetnessWeightModifiers": [1.0, 1.0, 1.33, 1.66, 2.0],
		"playerRestrictedAreaFiles": ["pra/warheadstorage.json"]
	},
	"BaseBuildingData":
	{
		"HologramData":
		{
			"disallowedTypesInUnderground": [
				"FenceKit",
				"TerritoryFlagKit"
			]
		}
	},
	"UIData": { "HitIndicationData": { "hitDirectionIndicatorColorStr": "0xffbb0a1e" } }
}
""";

    private static string Write(TestEnv env, string text)
    {
        var p = Path.Combine(env.Ctx.MissionDir, "cfggameplay.json");
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, text, new UTF8Encoding(false));
        return p;
    }

    private static Dictionary<string, JsonNode?> Same(GameplayFile f) =>
        f.Leaves.Where(l => l.Path != "version" && l.Kind != "null").ToDictionary(l => l.Path, l => JsonNode.Parse(l.Literal));

    [Fact]
    public void Leaves_and_same_values_rewrite_byte_identical()
    {
        using var env = new TestEnv();
        var f = new GameplayFile(Write(env, Sample.Replace("\n", "\r\n")));
        Assert.Empty(f.Errors);
        Assert.Equal(new[] { "version", "GeneralData.disableBaseDamage", "GeneralData.disableRespawnDialog", "PlayerData.StaminaData.staminaMax" }, f.Leaves.Take(4).Select(l => l.Path));
        Assert.Equal("array", f.Find("BaseBuildingData.HologramData.disallowedTypesInUnderground")!.Kind);
        Assert.Equal(f.Text, f.Apply(Same(f)));
    }

    [Fact]
    public void Changes_keep_style_and_only_touch_their_values()
    {
        using var env = new TestEnv();
        var path = Write(env, Sample);
        var f = new GameplayFile(path);
        f.Write(f.Apply(new Dictionary<string, JsonNode?>
        {
            ["GeneralData.disableBaseDamage"] = JsonValue.Create(true),
            ["PlayerData.StaminaData.staminaMax"] = JsonValue.Create(120),
            ["WorldsData.lightingConfig"] = JsonValue.Create(1),
            ["WorldsData.environmentMinTemps"] = JsonNode.Parse("[-5, -2, 0, 4, 9, 14, 18, 17, 13, 11, 9, 0.5]"),
            ["WorldsData.wetnessWeightModifiers"] = JsonNode.Parse("[1, 1, 1.5, 2, 2]"),
            ["BaseBuildingData.HologramData.disallowedTypesInUnderground"] = JsonNode.Parse("[\"FenceKit\",\"TerritoryFlagKit\",\"WatchtowerKit\"]"),
            ["UIData.HitIndicationData.hitDirectionIndicatorColorStr"] = JsonValue.Create("0xff00ff00"),
        }));
        var expected = Sample
            .Replace("\"disableBaseDamage\": false", "\"disableBaseDamage\": true")
            .Replace("\"staminaMax\": 100.0", "\"staminaMax\": 120.0")
            .Replace("\"lightingConfig\": 0", "\"lightingConfig\": 1")
            .Replace("[-3, -2, 0, 4, 9, 14, 18, 17, 13, 11, 9, 0]", "[-5, -2, 0, 4, 9, 14, 18, 17, 13, 11, 9, 0.5]")
            .Replace("[1.0, 1.0, 1.33, 1.66, 2.0]", "[1.0, 1.0, 1.5, 2.0, 2.0]")
            .Replace("\t\t\t\t\"TerritoryFlagKit\"\n", "\t\t\t\t\"TerritoryFlagKit\",\n\t\t\t\t\"WatchtowerKit\"\n")
            .Replace("0xffbb0a1e", "0xff00ff00");
        Assert.Equal(expected, File.ReadAllText(path));
    }

    [Fact]
    public void Wrong_types_and_unknown_keys_are_refused()
    {
        using var env = new TestEnv();
        var f = new GameplayFile(Write(env, Sample));
        Assert.Throws<FormatException>(() => f.Apply(new Dictionary<string, JsonNode?> { ["GeneralData.disableBaseDamage"] = JsonValue.Create(5) }));
        Assert.Throws<FormatException>(() => f.Apply(new Dictionary<string, JsonNode?> { ["PlayerData.StaminaData.staminaMax"] = JsonValue.Create("lots") }));
        Assert.Throws<FormatException>(() => f.Apply(new Dictionary<string, JsonNode?> { ["Nope.nothing"] = JsonValue.Create(1) }));
        Assert.Throws<FormatException>(() => f.Apply(new Dictionary<string, JsonNode?> { ["version"] = JsonValue.Create(200) }));
    }

    [Fact]
    public void Db_saves_with_history_detects_conflicts_checks_files_and_switches_the_cfg()
    {
        using var env = new TestEnv();
        var path = Write(env, Sample);
        var f = new GameplayFile(path);
        Assert.Equal(new[] { "pra/warheadstorage.json" }, GameplayDb.MissingFiles(env.Ctx, f));
        Directory.CreateDirectory(Path.Combine(env.Ctx.MissionDir, "pra"));
        File.WriteAllText(Path.Combine(env.Ctx.MissionDir, "pra", "warheadstorage.json"), "{}");
        Assert.Empty(GameplayDb.MissingFiles(env.Ctx, f));

        Assert.Equal(1, GameplayDb.Save(env.Ctx, new Dictionary<string, JsonNode?> { ["WorldsData.lightingConfig"] = JsonValue.Create(1) }, f.Version));
        Assert.Throws<WardenException>(() => GameplayDb.Save(env.Ctx, new Dictionary<string, JsonNode?> { ["WorldsData.lightingConfig"] = JsonValue.Create(0) }, f.Version));
        Assert.Throws<WardenException>(() => GameplayDb.Save(env.Ctx, new Dictionary<string, JsonNode?> { ["WorldsData.objectSpawnersArr"] = JsonNode.Parse("[\"../../evil.json\"]") }, null));
        var h = GameplayDb.History(env.Ctx);
        Assert.Single(h);
        GameplayDb.Restore(env.Ctx, h[0].Name);
        Assert.Equal(Sample, File.ReadAllText(path));

        // the switch lives in the extra cfg parameters and ends up in the generated cfg
        env.Ctx.Store.Update(c => c.Find("main")!.Settings.Extra = "allowFilePatching = 0;\r\nenableCfgGameplayFile = 0;");
        Assert.False(GameplayDb.Enabled(env.Ctx));
        GameplayDb.SetEnabled(env.Ctx, true);
        Assert.True(GameplayDb.Enabled(env.Ctx));
        Assert.Equal("allowFilePatching = 0;\r\nenableCfgGameplayFile = 1;", env.Ctx.Profile.Settings.Extra);
        Assert.Contains("enableCfgGameplayFile = 1;", File.ReadAllText(env.Ctx.ConfigPath));
        GameplayDb.SetEnabled(env.Ctx, false);
        Assert.Equal("allowFilePatching = 0;", env.Ctx.Profile.Settings.Extra);
        Assert.DoesNotContain("enableCfgGameplayFile", File.ReadAllText(env.Ctx.ConfigPath));
    }

    [Fact]
    public void Vanilla_gameplay_files_of_every_map_roundtrip_if_available()
    {
        var types = Environment.GetEnvironmentVariable("WARDEN_VANILLA_TYPES");
        if (string.IsNullOrEmpty(types) || !File.Exists(types)) return;
        var root = Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(types)!)!)!;
        var n = 0;
        foreach (var dir in Directory.GetDirectories(root))
        {
            var p = Path.Combine(dir, "cfggameplay.json");
            if (!File.Exists(p)) continue;
            var f = new GameplayFile(p);
            Assert.True(f.Errors.Count == 0, p + ": " + string.Join("; ", f.Errors));
            Assert.True(f.Text == f.Apply(Same(f)), "roundtrip " + p);
            n++;
        }
        Assert.True(n > 0);
    }
}
