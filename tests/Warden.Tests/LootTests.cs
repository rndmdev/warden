using System.Text;
using Warden.Core.Loot;
using Warden.Core.Server;

namespace Warden.Tests;

public class LootTests
{
    private const string Sample = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<types>
    <type name="AKM">
        <nominal>3</nominal>
        <lifetime>28800</lifetime>
        <restock>3600</restock>
        <min>1</min>
        <quantmin>-1</quantmin>
        <quantmax>-1</quantmax>
        <cost>100</cost>
        <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0"/>
        <category name="weapons"/>
        <usage name="Military"/>
        <value name="Tier3"/>
        <value user="Tier34"/>
    </type>
    <!-- <type name="Disabled"><nominal>5</nominal></type> -->
    <type name="Apple">
        <nominal>40</nominal>
        <lifetime>3600</lifetime>
        <restock>0</restock>
        <min>20</min>
        <quantmin>-1</quantmin>
        <quantmax>-1</quantmax>
        <cost>100</cost>
        <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0"/>
        <category name="food"/>
        <tag name="shelves"/>
        <usage user="TownVillage"/>
        <weird foo="1"/>
    </type>
</types>

""";

    private static string Write(TestEnv env, string rel, string text, bool bom = false)
    {
        var p = Path.Combine(env.Ctx.MissionDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, text, new UTF8Encoding(bom));
        return p;
    }

    [Fact]
    public void Parses_types_and_skips_comments()
    {
        using var env = new TestEnv();
        var tf = new TypesFile(Write(env, "db/types.xml", Sample));
        Assert.Equal(new[] { "AKM", "Apple" }, tf.Types.Select(t => t.Name));
        var akm = tf.Types[0];
        Assert.Equal((3, 1, 28800, 3600, -1), (akm.Nominal, akm.Min, akm.Lifetime, akm.Restock, akm.QuantMin));
        Assert.Equal(new[] { "Tier3", "user:Tier34" }, akm.Value);
        Assert.Equal(1, akm.Flags!["count_in_map"]);
        var apple = tf.Types[1];
        Assert.Equal(new[] { "user:TownVillage" }, apple.Usage);
        Assert.Equal(new[] { "shelves" }, apple.Tag);
        Assert.Single(apple.Extra);
    }

    [Fact]
    public void No_changes_means_identical_text()
    {
        using var env = new TestEnv();
        var tf = new TypesFile(Write(env, "db/types.xml", Sample));
        Assert.Equal(Sample, tf.Apply(new Dictionary<string, LootType>(), Array.Empty<string>(), Array.Empty<LootType>()));
    }

    [Fact]
    public void Unchanged_type_renders_exactly_like_vanilla()
    {
        using var env = new TestEnv();
        var tf = new TypesFile(Write(env, "db/types.xml", Sample));
        var text = tf.Apply(tf.Types.ToDictionary(t => t.Name, t => t), Array.Empty<string>(), Array.Empty<LootType>());
        Assert.Equal(Sample.Replace("<weird foo=\"1\"/>", "<weird foo=\"1\" />"), text);
    }

    [Fact]
    public void Edit_delete_add_touch_only_their_lines()
    {
        using var env = new TestEnv();
        var path = Write(env, "db/types.xml", Sample.Replace("\n", "\r\n"), bom: true);
        var tf = new TypesFile(path);
        var akm = tf.Types[0].Clone();
        akm.Nominal = 10; akm.Usage.Add("Police"); akm.Value.Remove("user:Tier34");
        var nu = new LootType { Name = "NewThing", Nominal = 2, Min = 1, Lifetime = 3600, Restock = 0, QuantMin = -1, QuantMax = -1, Cost = 100, Category = "tools", Usage = { "Industrial" } };
        var text = tf.Apply(new Dictionary<string, LootType> { ["AKM"] = akm }, new[] { "Apple" }, new[] { nu });
        tf.Write(text);

        var bytes = File.ReadAllBytes(path);
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]);
        var again = new TypesFile(path);
        Assert.Equal(new[] { "AKM", "NewThing" }, again.Types.Select(t => t.Name));
        Assert.Equal(10, again.Types[0].Nominal);
        Assert.Equal(new[] { "Military", "Police" }, again.Types[0].Usage);
        Assert.Equal("tools", again.Types[1].Category);
        Assert.DoesNotContain("\n", again.Text.Replace("\r\n", ""));          // CRLF kept everywhere
        Assert.Contains("<!-- <type name=\"Disabled\">", again.Text);           // comment kept
        Assert.Contains("    <type name=\"NewThing\">\r\n        <nominal>2</nominal>", again.Text);
        Assert.EndsWith("</type>\r\n</types>\r\n", again.Text);
    }

    [Fact]
    public void Unknown_elements_keep_their_place()
    {
        using var env = new TestEnv();
        var text = "<types>\n    <type name=\"X\">\n        <nominal>1</nominal>\n        <foo a=\"1\"/>\n        <bar b=\"2\"/>\n        <category name=\"tools\"/>\n    </type>\n</types>\n";
        var tf = new TypesFile(Write(env, "db/types.xml", text));
        var x = tf.Types[0].Clone(); x.Nominal = 2;
        var outp = tf.Apply(new Dictionary<string, LootType> { ["X"] = x }, Array.Empty<string>(), Array.Empty<LootType>());
        Assert.Equal(text.Replace("<nominal>1<", "<nominal>2<").Replace("<foo a=\"1\"/>", "<foo a=\"1\" />").Replace("<bar b=\"2\"/>", "<bar b=\"2\" />"), outp);
    }

    [Fact]
    public void Added_line_does_not_shift_odd_indents()
    {
        using var env = new TestEnv();
        // tab-indented type: a new usage goes between the old one and the value, the lines after keep their tabs
        var text = "<types>\n\t<type name=\"X\">\n\t\t<nominal>1</nominal>\n\t\t<usage name=\"Town\"/>\n\t\t<value name=\"Tier1\"/>\n\t   <tag name=\"floor\"/>\n\t</type>\n</types>\n";
        var tf = new TypesFile(Write(env, "db/types.xml", text));
        var x = tf.Types[0].Clone(); x.Usage.Add("Village");
        var outp = tf.Apply(new Dictionary<string, LootType> { ["X"] = x }, Array.Empty<string>(), Array.Empty<LootType>());
        Assert.Equal(text.Replace("<usage name=\"Town\"/>\n", "<usage name=\"Town\"/>\n\t\t<usage name=\"Village\"/>\n"), outp);
    }

    [Fact]
    public void LootDb_finds_mod_files_saves_and_detects_conflicts()
    {
        using var env = new TestEnv();
        Write(env, "db/types.xml", Sample);
        Write(env, "custom/types_mymod.xml", "<types>\n    <type name=\"ModGun\">\n        <nominal>1</nominal>\n    </type>\n</types>\n");
        Write(env, "cfgeconomycore.xml", "<economycore>\n<ce folder=\"custom\">\n<file name=\"types_mymod.xml\" type=\"types\" />\n<file name=\"events_mymod.xml\" type=\"events\" />\n</ce>\n</economycore>");
        Write(env, "cfglimitsdefinition.xml", "<lists><categories><category name=\"weapons\"/><category name=\"food\"/></categories><tags><tag name=\"shelves\"/></tags><usageflags><usage name=\"Military\"/></usageflags><valueflags><value name=\"Tier3\"/></valueflags></lists>");
        Write(env, "cfglimitsdefinitionuser.xml", "<user_lists><usageflags><user name=\"TownVillage\"><usage name=\"Town\"/><usage name=\"Village\"/></user></usageflags><valueflags></valueflags></user_lists>");

        var (files, types) = LootDb.Load(env.Ctx);
        Assert.Equal(new[] { "db/types.xml", "custom/types_mymod.xml" }, files.Select(f => f.Rel));
        Assert.Equal(3, types.Count);
        var limits = LootDb.Limits(env.Ctx);
        Assert.Equal(new[] { "weapons", "food" }, limits.Categories);
        Assert.Equal(new[] { "Town", "Village" }, limits.UserUsages["TownVillage"]);

        var gun = types.Single(t => t.Type.Name == "ModGun").Type.Clone();
        gun.Nominal = 7;
        var versions = files.ToDictionary(f => f.Id, f => f.Version);
        Assert.Equal(1, LootDb.Save(env.Ctx, new[] { new LootChange("custom/types_mymod.xml", "ModGun", gun, false, false) }, versions));
        Assert.Equal(7, new TypesFile(files[1].Path).Types[0].Nominal);
        Assert.Single(LootDb.History(env.Ctx));

        // the version the client had is now stale
        Assert.Throws<WardenException>(() => LootDb.Save(env.Ctx, new[] { new LootChange("custom/types_mymod.xml", "ModGun", gun, false, false) }, versions));
        // bad values are refused
        var bad = gun.Clone(); bad.QuantMax = 300;
        Assert.Throws<WardenException>(() => LootDb.Save(env.Ctx, new[] { new LootChange("custom/types_mymod.xml", "ModGun", bad, false, false) }, new Dictionary<string, string>()));

        // restore the copy taken before the save
        LootDb.Restore(env.Ctx, LootDb.History(env.Ctx).Last().Name);
        Assert.Equal(1, new TypesFile(files[1].Path).Types[0].Nominal);
    }

    [Fact]
    public void Vanilla_types_roundtrip_if_available()
    {
        // set WARDEN_VANILLA_TYPES to a vanilla db/types.xml to run this against the real file
        var path = Environment.GetEnvironmentVariable("WARDEN_VANILLA_TYPES");
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;
        using var env = new TestEnv();
        var copy = Path.Combine(env.Root, "types.xml");
        File.Copy(path, copy);
        var tf = new TypesFile(copy);
        Assert.True(tf.Types.Count > 2000);
        Assert.Empty(tf.Errors);
        // re-rendering every type gives the very same file
        var all = tf.Types.ToDictionary(t => t.Name, t => t, StringComparer.OrdinalIgnoreCase);
        Assert.Equal(tf.Text, tf.Apply(all, Array.Empty<string>(), Array.Empty<LootType>()));
        // bulk edit: double every weapon nominal
        var weapons = tf.Types.Where(t => t.Category == "weapons").Select(t => { var c = t.Clone(); c.Nominal *= 2; return c; }).ToDictionary(t => t.Name, t => t);
        tf.Write(tf.Apply(weapons, Array.Empty<string>(), Array.Empty<LootType>()));
        var again = new TypesFile(copy);
        Assert.Equal(tf.Types.Count, again.Types.Count);
        foreach (var w in weapons.Values) Assert.Equal(w.Nominal, again.Types.Single(t => t.Name == w.Name).Nominal);
    }
}

public class MissionTests
{
    private static string T(string name, int nominal) =>
        $"    <type name=\"{name}\">\n        <nominal>{nominal}</nominal>\n        <min>1</min>\n        <category name=\"tools\"/>\n    </type>\n";

    [Fact]
    public void Own_mission_and_vanilla_merge()
    {
        using var env = new TestEnv();
        var van = env.Ctx.MissionDir;   // dayzOffline.chernarusplus
        Directory.CreateDirectory(Path.Combine(van, "db"));
        File.WriteAllText(Path.Combine(van, "db", "types.xml"), "<types>\n" + T("A", 1) + T("B", 1) + T("C", 1) + "</types>\n");
        Assert.True(Missions.IsVanilla(env.Ctx.Template));
        Assert.Null(Missions.VanillaChanges(env.Ctx));

        Assert.Throws<WardenException>(() => Missions.CreateCustom(env.Ctx, "my server", false));
        Assert.Throws<WardenException>(() => Missions.CreateCustom(env.Ctx, "mine", true));
        var tpl = Missions.CreateCustom(env.Ctx, "mine", false);
        Assert.Equal("mine.chernarusplus", tpl);
        Assert.Equal(tpl, env.Ctx.Template);
        Assert.True(File.Exists(Path.Combine(env.Ctx.MissionDir, "storage_1", "data.bin")));   // the world came along
        Assert.Contains("template = \"mine.chernarusplus\"", File.ReadAllText(env.Ctx.ConfigPath));
        Assert.Empty(Missions.VanillaChanges(env.Ctx)!);
        Assert.Throws<WardenException>(() => Missions.CheckName(env.Ctx, "mine"));

        // you change B, then Bohemia changes A and B and adds D
        var mineFile = new TypesFile(Path.Combine(env.Ctx.MissionDir, "db", "types.xml"));
        var b = mineFile.Types.Single(t => t.Name == "B").Clone(); b.Nominal = 50;
        mineFile.Write(mineFile.Apply(new Dictionary<string, LootType> { ["B"] = b }, Array.Empty<string>(), Array.Empty<LootType>()));
        File.WriteAllText(Path.Combine(van, "db", "types.xml"), "<types>\n" + T("A", 5) + T("B", 7) + T("C", 1) + T("D", 3) + "</types>\n");

        var ch = Missions.VanillaChanges(env.Ctx)!;
        Assert.Equal(new[] { ("D", "new"), ("A", "update"), ("B", "conflict") }, ch.Select(c => (c.Name, c.Kind)));

        Assert.Equal(2, Missions.ApplyVanilla(env.Ctx, new[] { "A", "D" }, skip: false));
        var now = new TypesFile(Path.Combine(env.Ctx.MissionDir, "db", "types.xml"));
        Assert.Equal(5, now.Types.Single(t => t.Name == "A").Nominal);
        Assert.Equal(3, now.Types.Single(t => t.Name == "D").Nominal);
        Assert.Equal(50, now.Types.Single(t => t.Name == "B").Nominal);   // yours kept

        Assert.Equal(new[] { "B" }, Missions.VanillaChanges(env.Ctx)!.Select(c => c.Name));
        Missions.ApplyVanilla(env.Ctx, new[] { "B" }, skip: true);
        Assert.Empty(Missions.VanillaChanges(env.Ctx)!);
    }

    [Theory]
    [InlineData("My Server!", "myserver")]
    [InlineData("Сервер", "server")]
    [InlineData("pvp_ua-1", "pvp_ua-1")]
    public void Mission_names_from_hostname(string host, string name) => Assert.Equal(name, Warden.Core.Setup.Installer.MissionName(host));
}
