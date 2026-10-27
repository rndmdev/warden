using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using Warden.Core.Server;
using Warden.Core.Spawnable;

namespace Warden.Tests;

public class SpawnableTests
{
    private const string Sample = """
<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>

<spawnabletypes>
	<type name="Barrel_Blue">
		<hoarder />
	</type>
	<!--ARMY-->
	<type name="AKM">
		<damage min="0.45" max="0.85" />
		<attachments chance="0.25">
			<item name="AK_PlasticBttstck" chance="1.00" />
		</attachments>
		<attachments chance="0.50">
			<item name="AK_WoodBttstck" chance="0.50" />
			<!-- MakarovPBSuppressor -->
			<item name="AK_FoldingBttstck" chance="0.50" />
		</attachments>
	</type>
	<type name="FirstAidKit">
		<tag name="shelves" />
		<cargo chance="1">
			<item name="BandageDressing" />
		</cargo>
		<cargo preset="mixArmy" />
	</type>
	<type name="FirstAidKit">
		<cargo preset="foodArmy" />
	</type>
</spawnabletypes>

""";

    private static string Write(TestEnv env, string rel, string text, bool bom = false)
    {
        var p = Path.Combine(env.Ctx.MissionDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, text, new UTF8Encoding(bom));
        return p;
    }

    private static CeNode Copy(CeNode n) => JsonSerializer.Deserialize<CeNode>(JsonSerializer.Serialize(n))!;

    [Fact]
    public void Parses_duplicates_comments_and_presets()
    {
        using var env = new TestEnv();
        var f = new CeXmlFile(Write(env, "cfgspawnabletypes.xml", Sample));
        Assert.Empty(f.Errors);
        Assert.Equal("spawnabletypes", f.Root);
        Assert.Equal(new[] { "Barrel_Blue", "AKM", "FirstAidKit", "FirstAidKit" }, f.Nodes.Select(n => n.Attr("name")));
        var akm = f.Nodes[1];
        Assert.Equal(new[] { "damage", "attachments", "attachments" }, akm.Kids.Select(k => k.Tag));
        Assert.Equal(3, akm.Kids[2].Kids.Count);
        Assert.Null(akm.Kids[2].Kids[1].Tag);
        Assert.Equal(" MakarovPBSuppressor ", akm.Kids[2].Kids[1].Text);
        Assert.Null(f.Nodes[2].Kids[1].Kids[0].Attr("chance"));
        Assert.Equal("mixArmy", f.Nodes[2].Kids[2].Attr("preset"));
    }

    [Fact]
    public void Unchanged_rewrite_is_byte_identical_and_edits_stay_local()
    {
        using var env = new TestEnv();
        var path = Write(env, "cfgspawnabletypes.xml", Sample.Replace("\n", "\r\n"), bom: true);
        var f = new CeXmlFile(path);
        var all = f.Nodes.Select((n, i) => (i, n: Copy(n))).ToDictionary(x => x.i, x => x.n);
        Assert.Equal(f.Text, f.Apply(all, Array.Empty<int>(), Array.Empty<CeNode>()));

        // change one chance, add an item, drop the comment, delete Barrel_Blue, add a new type
        var akm = Copy(f.Nodes[1]);
        akm.Kids[2].Attrs[0][1] = "0.40";
        akm.Kids[2].Kids.RemoveAt(1);
        akm.Kids[2].Kids.Add(new CeNode { Tag = "item", Attrs = { new[] { "name", "AK_Rail" }, new[] { "chance", "0.10" } } });
        var nu = new CeNode { Tag = "type", Attrs = { new[] { "name", "Mosin9130" } }, Kids = { new CeNode { Tag = "damage", Attrs = { new[] { "min", "0.0" }, new[] { "max", "0.5" } } } } };
        f.Write(f.Apply(new Dictionary<int, CeNode> { [1] = akm }, new[] { 0 }, new[] { nu }));

        var t = File.ReadAllText(path);
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, File.ReadAllBytes(path)[..3]);
        var expected = Sample.Replace("\n", "\r\n")
            .Replace("\t<type name=\"Barrel_Blue\">\r\n\t\t<hoarder />\r\n\t</type>\r\n", "")
            .Replace("<attachments chance=\"0.50\">", "<attachments chance=\"0.40\">")
            .Replace("\t\t\t<!-- MakarovPBSuppressor -->\r\n", "")
            .Replace("<item name=\"AK_FoldingBttstck\" chance=\"0.50\" />\r\n", "<item name=\"AK_FoldingBttstck\" chance=\"0.50\" />\r\n\t\t\t<item name=\"AK_Rail\" chance=\"0.10\" />\r\n")
            .Replace("</spawnabletypes>", "\t<type name=\"Mosin9130\">\r\n\t\t<damage min=\"0.0\" max=\"0.5\" />\r\n\t</type>\r\n</spawnabletypes>");
        Assert.Equal(expected, t);
    }

    [Fact]
    public void Emptied_block_becomes_self_closing_and_new_block_gets_children_indent()
    {
        using var env = new TestEnv();
        var f = new CeXmlFile(Write(env, "cfgspawnabletypes.xml", Sample));
        var kit = Copy(f.Nodes[2]);
        kit.Kids[1].Kids.Clear();
        kit.Kids.Add(new CeNode { Tag = "attachments", Attrs = { new[] { "chance", "0.30" } }, Kids = { new CeNode { Tag = "item", Attrs = { new[] { "name", "Battery9V" } } } } });
        var outp = f.Apply(new Dictionary<int, CeNode> { [2] = kit }, Array.Empty<int>(), Array.Empty<CeNode>());
        Assert.Contains("\t\t<cargo chance=\"1\" />\n\t\t<cargo preset=\"mixArmy\" />\n\t\t<attachments chance=\"0.30\">\n\t\t\t<item name=\"Battery9V\" />\n\t\t</attachments>\n\t</type>", outp);
        XDocument.Parse(outp);
    }

    [Fact]
    public void Vanilla_spawnable_and_preset_files_of_every_map_roundtrip_if_available()
    {
        var types = Environment.GetEnvironmentVariable("WARDEN_VANILLA_TYPES");
        if (string.IsNullOrEmpty(types) || !File.Exists(types)) return;
        var root = Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(types)!)!)!;
        var n = 0;
        foreach (var dir in Directory.GetDirectories(root))
            foreach (var name in new[] { "cfgspawnabletypes.xml", "cfgrandompresets.xml" })
            {
                var p = Path.Combine(dir, name);
                if (!File.Exists(p)) continue;
                var f = new CeXmlFile(p);
                Assert.True(f.Errors.Count == 0, p + ": " + string.Join("; ", f.Errors));
                Assert.True(f.Nodes.Count > 0, p);
                var all = f.Nodes.Select((x, i) => (i, x: Copy(x))).ToDictionary(x => x.i, x => x.x);
                Assert.True(f.Text == f.Apply(all, Array.Empty<int>(), Array.Empty<CeNode>()), "roundtrip " + p);
                // a full re-render from scratch (no source info) is the same XML
                if (!f.Strict) { n++; continue; }
                var fresh = f.Nodes.Select((x, i) => (i, x: Strip(Copy(x)))).ToDictionary(x => x.i, x => x.x);
                var a = XDocument.Parse(f.Text); var b = XDocument.Parse(f.Apply(fresh, Array.Empty<int>(), Array.Empty<CeNode>()));
                Assert.True(XNode.DeepEquals(Norm(a), Norm(b)), "fresh render " + p);
                n++;
            }
        Assert.True(n > 0);
    }

    [Fact]
    public void Db_finds_files_saves_by_index_detects_stale_and_restores()
    {
        using var env = new TestEnv();
        Write(env, "cfgspawnabletypes.xml", Sample);
        Write(env, "cfgrandompresets.xml", "<randompresets>\n\t<cargo chance=\"0.15\" name=\"foodHermit\">\n\t\t<item name=\"TunaCan\" chance=\"0.11\" />\n\t</cargo>\n</randompresets>\n");
        Write(env, "custom/sp_mod.xml", "<spawnabletypes>\n\t<type name=\"ModGun\">\n\t\t<damage min=\"0\" max=\"0.2\" />\n\t</type>\n</spawnabletypes>\n");
        Write(env, "cfgeconomycore.xml", "<economycore>\n<ce folder=\"custom\">\n<file name=\"sp_mod.xml\" type=\"spawnabletypes\" />\n<file name=\"types_mod.xml\" type=\"types\" />\n</ce>\n</economycore>");
        var (files, nodes) = SpawnableDb.Load(env.Ctx);
        Assert.Equal(new[] { "cfgspawnabletypes.xml", "cfgrandompresets.xml", "custom/sp_mod.xml" }, files.Select(f => f.Rel));
        Assert.Equal(new[] { "types", "presets", "types" }, files.Select(f => f.Kind));
        Assert.Equal(4 + 1 + 1, nodes.Count);
        var versions = files.ToDictionary(f => f.Id, f => f.Version);

        // the second FirstAidKit (index 3) is edited, not the first one
        var kit2 = Copy(nodes[3].Node);
        kit2.Kids[0].Attrs[0][1] = "mixHermit";
        var preset = Copy(nodes[4].Node);
        preset.Kids.Add(new CeNode { Tag = "item", Attrs = { new[] { "name", "Apple" }, new[] { "chance", "0.07" } } });
        var n = SpawnableDb.Save(env.Ctx, new[]
        {
            new SpawnableChange("cfgspawnabletypes.xml", 3, "FirstAidKit", kit2, false),
            new SpawnableChange("cfgrandompresets.xml", 0, "foodHermit", preset, false),
        }, versions);
        Assert.Equal(2, n);
        var t = File.ReadAllText(Path.Combine(env.Ctx.MissionDir, "cfgspawnabletypes.xml"));
        Assert.Contains("<cargo preset=\"mixArmy\" />", t);
        Assert.Contains("<cargo preset=\"mixHermit\" />", t);
        Assert.Contains("\t\t<item name=\"Apple\" chance=\"0.07\" />\n\t</cargo>", File.ReadAllText(Path.Combine(env.Ctx.MissionDir, "cfgrandompresets.xml")));

        // old versions: refused
        Assert.Throws<WardenException>(() => SpawnableDb.Save(env.Ctx, new[] { new SpawnableChange("cfgspawnabletypes.xml", 0, "Barrel_Blue", null, true) }, versions));
        // a name that does not match the place: refused
        Assert.Throws<WardenException>(() => SpawnableDb.Save(env.Ctx, new[] { new SpawnableChange("cfgspawnabletypes.xml", 0, "AKM", null, true) }, new Dictionary<string, string>()));
        // bad chance: refused
        var bad = Copy(nodes[1].Node); bad.Kids[1].Attrs[0][1] = "1.5";
        Assert.Throws<WardenException>(() => SpawnableDb.Save(env.Ctx, new[] { new SpawnableChange("cfgspawnabletypes.xml", 1, "AKM", bad, false) }, new Dictionary<string, string>()));

        var h = SpawnableDb.History(env.Ctx);
        Assert.Equal(2, h.Count);
        SpawnableDb.Restore(env.Ctx, h.First(x => x.File == "cfgspawnabletypes.xml").Name);
        Assert.Equal(Sample, File.ReadAllText(Path.Combine(env.Ctx.MissionDir, "cfgspawnabletypes.xml")));
    }

    private static CeNode Strip(CeNode n) { n.Id = null; foreach (var k in n.Kids) Strip(k); return n; }

    private static XDocument Norm(XDocument d)
    {
        foreach (var t in d.DescendantNodes().OfType<XText>().Where(t => string.IsNullOrWhiteSpace(t.Value)).ToList()) t.Remove();
        return d;
    }
}
