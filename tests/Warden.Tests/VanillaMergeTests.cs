using Warden.Core.Events;
using Warden.Core.Loot;
using Warden.Core.Spawnable;

namespace Warden.Tests;

public class VanillaMergeTests
{
    private static string Ev(string name, int nominal) =>
        $"    <event name=\"{name}\">\n        <nominal>{nominal}</nominal>\n        <min>1</min>\n        <max>2</max>\n        <active>1</active>\n    </event>\n";
    private static string Sp(string name, string chance) =>
        $"\t<type name=\"{name}\">\n\t\t<attachments chance=\"{chance}\">\n\t\t\t<item name=\"Att_{name}\" chance=\"1.00\" />\n\t\t</attachments>\n\t</type>\n";
    private static string Pr(string name, string chance) =>
        $"\t<cargo chance=\"{chance}\" name=\"{name}\">\n\t\t<item name=\"Apple\" chance=\"0.10\" />\n\t</cargo>\n";

    private static void Vanilla(TestEnv env, string van, string events, string sp, string pr)
    {
        Directory.CreateDirectory(Path.Combine(van, "db"));
        File.WriteAllText(Path.Combine(van, "db", "events.xml"), "<events>\n" + events + "</events>\n");
        File.WriteAllText(Path.Combine(van, "cfgspawnabletypes.xml"), "<spawnabletypes>\n" + sp + "</spawnabletypes>\n");
        File.WriteAllText(Path.Combine(van, "cfgrandompresets.xml"), "<randompresets>\n" + pr + "</randompresets>\n");
    }

    [Fact]
    public void Events_from_the_kept_base_new_update_conflict_skip_apply()
    {
        using var env = new TestEnv();
        var van = env.Ctx.MissionDir;
        Vanilla(env, van, Ev("A", 1) + Ev("B", 1) + Ev("C", 1), Sp("X", "0.50"), Pr("p1", "0.10"));
        Assert.Null(VanillaMerge.Changes(env.Ctx, "events"));
        Missions.CreateCustom(env.Ctx, "mine", false);
        Assert.Empty(VanillaMerge.Changes(env.Ctx, "events")!);

        // you change B and delete C; Bohemia changes A, B and C and adds D
        var mine = new EventsFile(Path.Combine(env.Ctx.MissionDir, "db", "events.xml"));
        var b = mine.Events.Single(e => e.Name == "B"); b.Nominal = 50;
        mine.Write(mine.Apply(new Dictionary<string, DzEvent> { ["B"] = b }, new[] { "C" }, Array.Empty<DzEvent>()));
        File.WriteAllText(Path.Combine(van, "db", "events.xml"), "<events>\n" + Ev("A", 5) + Ev("B", 7) + Ev("C", 9) + Ev("D", 3) + "</events>\n");

        var ch = VanillaMerge.Changes(env.Ctx, "events")!;
        Assert.Equal(new[] { ("D", "new"), ("A", "update"), ("B", "conflict") }, ch.Select(c => (c.Name, c.Kind)));
        Assert.Contains("<nominal>50</nominal>", ch.Single(c => c.Name == "B").Mine);
        Assert.Contains("<nominal>7</nominal>", ch.Single(c => c.Name == "B").Vanilla);

        Assert.Equal(1, VanillaMerge.Apply(env.Ctx, "events", new[] { "B" }, skip: true));
        Assert.Equal(2, VanillaMerge.Apply(env.Ctx, "events", new[] { "A", "D" }, skip: false));
        Assert.Empty(VanillaMerge.Changes(env.Ctx, "events")!);
        var after = new EventsFile(Path.Combine(env.Ctx.MissionDir, "db", "events.xml"));
        Assert.Equal(new[] { ("A", 5), ("B", 50), ("D", 3) }, after.Events.Select(e => (e.Name, e.Nominal ?? 0)));
    }

    [Fact]
    public void Item_contents_and_presets_bootstrap_a_base_for_older_missions()
    {
        using var env = new TestEnv();
        var van = env.Ctx.MissionDir;
        Vanilla(env, van, Ev("A", 1), Sp("X", "0.50") + Sp("Y", "0.50"), Pr("p1", "0.10") + Pr("p2", "0.20"));
        Missions.CreateCustom(env.Ctx, "mine", false);
        // a mission made before Warden kept these files in the base
        var baseDir = Path.Combine(env.Ctx.StateDir, "mission-base", env.Ctx.Template);
        File.Delete(Path.Combine(baseDir, "cfgspawnabletypes.xml"));
        File.Delete(Path.Combine(baseDir, "cfgrandompresets.xml"));
        // and the owner removed Y from the own file before Warden ever looked
        var own = new CeXmlFile(Path.Combine(env.Ctx.MissionDir, "cfgspawnabletypes.xml"));
        own.Write(own.Apply(new Dictionary<int, CeNode>(), new[] { 1 }, Array.Empty<CeNode>()));

        // first look: the base is taken now from what the mission has; Y is offered as new (we cannot know it was removed)
        Assert.Equal(new[] { ("Y", "new") }, VanillaMerge.Changes(env.Ctx, "spawnable")!.Select(c => (c.Name, c.Kind)));
        Assert.Empty(VanillaMerge.Changes(env.Ctx, "presets")!);
        Assert.True(File.Exists(Path.Combine(baseDir, "spawnable-base.json")));

        // Bohemia changes X and preset p2, adds Z and p3
        File.WriteAllText(Path.Combine(van, "cfgspawnabletypes.xml"), "<spawnabletypes>\n" + Sp("X", "0.75") + Sp("Y", "0.50") + Sp("Z", "0.30") + "</spawnabletypes>\n");
        File.WriteAllText(Path.Combine(van, "cfgrandompresets.xml"), "<randompresets>\n" + Pr("p1", "0.10") + Pr("p2", "0.40") + Pr("p3", "0.50") + "</randompresets>\n");
        Assert.Equal(new[] { ("Y", "new"), ("Z", "new"), ("X", "update") }, VanillaMerge.Changes(env.Ctx, "spawnable")!.Select(c => (c.Name, c.Kind)));
        Assert.Equal(new[] { ("cargo:p3", "new"), ("cargo:p2", "update") }, VanillaMerge.Changes(env.Ctx, "presets")!.Select(c => (c.Name, c.Kind)));

        Assert.Equal(2, VanillaMerge.Apply(env.Ctx, "spawnable", new[] { "X", "Z" }, false));
        Assert.Equal(2, VanillaMerge.Apply(env.Ctx, "presets", new[] { "cargo:p2", "cargo:p3" }, false));
        var text = File.ReadAllText(Path.Combine(env.Ctx.MissionDir, "cfgspawnabletypes.xml"));
        Assert.Contains("<type name=\"X\">\n\t\t<attachments chance=\"0.75\">", text);
        Assert.Contains("\t<type name=\"Z\">\n\t\t<attachments chance=\"0.30\">\n\t\t\t<item name=\"Att_Z\" chance=\"1.00\" />\n\t\t</attachments>\n\t</type>\n</spawnabletypes>", text);
        Assert.Contains("<cargo chance=\"0.40\" name=\"p2\">", File.ReadAllText(Path.Combine(env.Ctx.MissionDir, "cfgrandompresets.xml")));
        Assert.Equal(new[] { ("Y", "new") }, VanillaMerge.Changes(env.Ctx, "spawnable")!.Select(c => (c.Name, c.Kind)));
        Assert.Empty(VanillaMerge.Changes(env.Ctx, "presets")!);
    }
}
