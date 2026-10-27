using System.Text;
using Warden.Core.Events;
using Warden.Core.Server;

namespace Warden.Tests;

public class EventsTests
{
    private const string Sample = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<events>
    <event name="StaticHeliCrash">
        <nominal>3</nominal>
        <min>1</min>
        <max>3</max>
        <lifetime>2100</lifetime>
        <restock>0</restock>
        <saferadius>1000</saferadius>
        <distanceradius>1000</distanceradius>
        <cleanupradius>1000</cleanupradius>
        <secondary>InfectedArmy</secondary>
        <flags deletable="1" init_random="0" remove_damaged="0"/>
        <position>fixed</position>
        <limit>child</limit>
        <active>1</active>
        <children>
            <child lootmax="15" lootmin="10" max="3" min="1" type="Wreck_UH1Y"/>
        </children>
    </event>
    <!-- <event name="Old"><nominal>1</nominal></event> -->
    <event name="ItemPlanks">
        <nominal>40</nominal>
        <min>0</min>
        <max>0</max>
        <lifetime>14400</lifetime>
        <restock>0</restock>
        <saferadius>0</saferadius>
        <distanceradius>0</distanceradius>
        <cleanupradius>0</cleanupradius>
        <flags deletable="0" init_random="0" remove_damaged="1"/>
        <position>fixed</position>
        <limit>child</limit>
        <active>1</active>
        <children/>
    </event>
</events>

""";

    private static string Write(TestEnv env, string rel, string text, bool bom = false)
    {
        var p = Path.Combine(env.Ctx.MissionDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, text, new UTF8Encoding(bom));
        return p;
    }

    [Fact]
    public void Parses_and_roundtrips()
    {
        using var env = new TestEnv();
        var ef = new EventsFile(Write(env, "db/events.xml", Sample));
        Assert.Equal(new[] { "StaticHeliCrash", "ItemPlanks" }, ef.Events.Select(e => e.Name));
        var heli = ef.Events[0];
        Assert.Equal((3, 1, 3, "InfectedArmy", "fixed", "child", 1), (heli.Nominal, heli.Min, heli.Max, heli.Secondary, heli.Position, heli.Limit, heli.Active));
        var c = Assert.Single(heli.Children!);
        Assert.Equal(("Wreck_UH1Y", 1, 3, 10, 15), (c.Type, c.Min, c.Max, c.LootMin, c.LootMax));
        Assert.Empty(ef.Events[1].Children!);
        // re-rendering every event gives the same text
        Assert.Equal(Sample, ef.Apply(ef.Events.ToDictionary(e => e.Name, e => e), Array.Empty<string>(), Array.Empty<DzEvent>()));
    }

    [Fact]
    public void Edit_children_add_delete()
    {
        using var env = new TestEnv();
        var path = Write(env, "db/events.xml", Sample.Replace("\n", "\r\n"), bom: true);
        var ef = new EventsFile(path);
        var heli = ef.Events[0];
        heli.Nominal = 5; heli.Active = 0;
        heli.Children!.Add(new EventChild { Type = "Wreck_Mi8", Min = 0, Max = 1, LootMin = 5, LootMax = 10 });
        var nu = new DzEvent { Name = "StaticMine", Nominal = 2, Min = 1, Max = 2, Lifetime = 3600, Restock = 0, Flags = new() { ["deletable"] = 1, ["init_random"] = 0, ["remove_damaged"] = 0 }, Position = "fixed", Limit = "child", Active = 1, Children = new() };
        ef.Write(ef.Apply(new Dictionary<string, DzEvent> { ["StaticHeliCrash"] = heli }, new[] { "ItemPlanks" }, new[] { nu }));
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, File.ReadAllBytes(path)[..3]);
        var again = new EventsFile(path);
        Assert.Equal(new[] { "StaticHeliCrash", "StaticMine" }, again.Events.Select(e => e.Name));
        Assert.Equal((5, 0, 2), (again.Events[0].Nominal, again.Events[0].Active, again.Events[0].Children!.Count));
        // the added child is indented like its siblings, and the lines after it keep their indents
        Assert.Contains("\r\n            <child lootmax=\"10\" lootmin=\"5\" max=\"1\" min=\"0\" type=\"Wreck_Mi8\"/>\r\n        </children>\r\n    </event>", again.Text);
        Assert.Contains("<!-- <event name=\"Old\">", again.Text);
        Assert.Contains("        <children/>\r\n", again.Text);
        Assert.DoesNotContain("\n", again.Text.Replace("\r\n", ""));
    }

    [Fact]
    public void Db_finds_files_counts_spawns_saves_and_restores()
    {
        using var env = new TestEnv();
        Write(env, "db/events.xml", Sample);
        Write(env, "custom/events_mod.xml", "<events>\n    <event name=\"ModEvent\">\n        <nominal>1</nominal>\n    </event>\n</events>\n");
        Write(env, "cfgeconomycore.xml", "<economycore>\n<ce folder=\"custom\">\n<file name=\"events_mod.xml\" type=\"events\" />\n<file name=\"types_mod.xml\" type=\"types\" />\n</ce>\n</economycore>");
        Write(env, "cfgeventspawns.xml", "<eventposdef>\n<event name=\"StaticHeliCrash\">\n<pos x=\"1\" z=\"2\" a=\"0\"/>\n<pos x=\"3\" z=\"4\" a=\"0\"/>\n</event>\n</eventposdef>");
        var (files, events) = EventsDb.Load(env.Ctx);
        Assert.Equal(new[] { "db/events.xml", "custom/events_mod.xml" }, files.Select(f => f.Rel));
        Assert.Equal(3, events.Count);
        Assert.Equal(2, EventsDb.SpawnCounts(env.Ctx)["StaticHeliCrash"]);

        var mod = events.Single(e => e.Event.Name == "ModEvent").Event;
        mod.Nominal = 9;
        var versions = files.ToDictionary(f => f.Id, f => f.Version);
        Assert.Equal(1, EventsDb.Save(env.Ctx, new[] { new EventChange("custom/events_mod.xml", "ModEvent", mod, false, false) }, versions));
        Assert.Equal(9, new EventsFile(files[1].Path).Events[0].Nominal);
        Assert.Throws<WardenException>(() => EventsDb.Save(env.Ctx, new[] { new EventChange("custom/events_mod.xml", "ModEvent", mod, false, false) }, versions));
        var bad = new EventsFile(files[1].Path).Events[0]; bad.Children = new() { new EventChild { Type = "bad type" } };
        Assert.Throws<WardenException>(() => EventsDb.Save(env.Ctx, new[] { new EventChange("custom/events_mod.xml", "ModEvent", bad, false, false) }, new Dictionary<string, string>()));
        EventsDb.Restore(env.Ctx, EventsDb.History(env.Ctx).Last().Name);
        Assert.Equal(1, new EventsFile(files[1].Path).Events[0].Nominal);
    }

    [Fact]
    public void Vanilla_files_of_every_map_roundtrip_if_available()
    {
        // WARDEN_VANILLA_TYPES = <DayZ-Central-Economy>/dayzOffline.chernarusplus/db/types.xml; all maps next to it are checked
        var types = Environment.GetEnvironmentVariable("WARDEN_VANILLA_TYPES");
        if (string.IsNullOrEmpty(types) || !File.Exists(types)) return;
        var root = Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(types)!)!)!;
        var checkedFiles = 0;
        using var env = new TestEnv();
        foreach (var db in Directory.GetDirectories(root).Select(d => Path.Combine(d, "db")).Where(Directory.Exists))
        {
            var ev = Path.Combine(db, "events.xml");
            if (File.Exists(ev))
            {
                var copy = Path.Combine(env.Root, Guid.NewGuid() + ".xml"); File.Copy(ev, copy);
                var ef = new EventsFile(copy);
                Assert.True(ef.Errors.Count == 0, ev + ": " + string.Join("; ", ef.Errors));
                Assert.True(ef.Text == ef.Apply(ef.Events.ToDictionary(e => e.Name, e => e, StringComparer.OrdinalIgnoreCase), Array.Empty<string>(), Array.Empty<DzEvent>()), "roundtrip " + ev);
                checkedFiles++;
            }
            var ty = Path.Combine(db, "types.xml");
            if (File.Exists(ty))
            {
                var copy = Path.Combine(env.Root, Guid.NewGuid() + ".xml"); File.Copy(ty, copy);
                var tf = new Warden.Core.Loot.TypesFile(copy);
                var all = new Dictionary<string, Warden.Core.Loot.LootType>(StringComparer.OrdinalIgnoreCase);
                foreach (var t in tf.Types) all[t.Name] = t;
                Assert.True(tf.Text == tf.Apply(all, Array.Empty<string>(), Array.Empty<Warden.Core.Loot.LootType>()), "roundtrip " + ty);
                checkedFiles++;
            }
        }
        Assert.True(checkedFiles >= 4);
    }
}
