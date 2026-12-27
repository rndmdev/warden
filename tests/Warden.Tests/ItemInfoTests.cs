using System.Net;
using System.Text;
using Warden.Core.GameData;

namespace Warden.Tests;

public class ItemInfoTests
{
    // ---------------------------------------------------------------- tiny rapifier + PBO writer for test data

    private abstract record V;
    private sealed record S(string Val) : V;
    private sealed record I(int Val) : V;
    private sealed record F(float Val) : V;
    private sealed record A(params V[] Items) : V;
    private sealed record C(string Name, string? Parent, params (string Key, object Val)[] Entries);
    private sealed record Ext(string Name);

    private static byte[] Rap(params object[] rootEntries)
    {
        var body = new List<byte>();
        var fixups = new List<(int At, object[] Entries, string? Parent)>();
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        w.Write(new byte[] { 0, (byte)'r', (byte)'a', (byte)'P' }); w.Write(0); w.Write(8); w.Write(0);
        var pending = new Queue<(long Fix, string? Parent, object[] Entries)>();
        void Z(string s) { w.Write(Encoding.UTF8.GetBytes(s)); w.Write((byte)0); }
        void N(int n) { do { var b = (byte)(n & 0x7F); n >>= 7; if (n > 0) b |= 0x80; w.Write(b); } while (n > 0); }
        void Arr(A a) { N(a.Items.Length); foreach (var x in a.Items) switch (x) { case S s: w.Write((byte)0); Z(s.Val); break; case F f: w.Write((byte)1); w.Write(f.Val); break; case I i: w.Write((byte)2); w.Write(i.Val); break; case A aa: w.Write((byte)3); Arr(aa); break; } }
        void Body(string? parent, object[] entries)
        {
            Z(parent ?? "");
            N(entries.Length);
            foreach (var e in entries)
                switch (e)
                {
                    case C c: w.Write((byte)0); Z(c.Name); pending.Enqueue((ms.Position, c.Parent, c.Entries.Select(x => x.Val is C or Ext ? x.Val : (object)x).ToArray())); w.Write(0); break;
                    case Ext x: w.Write((byte)3); Z(x.Name); break;
                    case ValueTuple<string, object> kv:
                        switch (kv.Item2)
                        {
                            case S s: w.Write((byte)1); w.Write((byte)0); Z(kv.Item1); Z(s.Val); break;
                            case F f: w.Write((byte)1); w.Write((byte)1); Z(kv.Item1); w.Write(f.Val); break;
                            case I i: w.Write((byte)1); w.Write((byte)2); Z(kv.Item1); w.Write(i.Val); break;
                            case A a: w.Write((byte)2); Z(kv.Item1); Arr(a); break;
                        }
                        break;
                }
        }
        Body(null, rootEntries);
        while (pending.Count > 0)
        {
            var (fix, parent, entries) = pending.Dequeue();
            var at = (int)ms.Position;
            var save = ms.Position; ms.Position = fix; w.Write(at); ms.Position = save;
            Body(parent, entries);
        }
        w.Flush();
        return ms.ToArray();
    }

    private static (string, object) KV(string k, V v) => (k, v);
    private static (string, object) Sub(C c) => (c.Name, c);

    private static void WritePbo(string path, string prefix, params (string Name, byte[] Data)[] files)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var fs = File.Create(path);
        using var w = new BinaryWriter(fs);
        void Z(string s) { w.Write(Encoding.ASCII.GetBytes(s)); w.Write((byte)0); }
        Z(""); w.Write(0x56657273u); w.Write(0); w.Write(0); w.Write(0); w.Write(0);
        Z("prefix"); Z(prefix); Z("");
        foreach (var (n, d) in files) { Z(n); w.Write(0); w.Write(0); w.Write(0); w.Write(0); w.Write(d.Length); }
        Z(""); for (var i = 0; i < 5; i++) w.Write(0);
        foreach (var (_, d) in files) w.Write(d);
        w.Write((byte)0); w.Write(new byte[20]);
    }

    private static string Server(TestEnv env)
    {
        var dir = Path.Combine(env.Root, "server");
        // base classes in one PBO, weapon + magazine in a sub-folder config of another (paths use '\')
        var basics = Rap(
            new C("CfgVehicles", null,
                Sub(new C("Inventory_Base", null, KV("scope", new I(0)), KV("weight", new I(100)), KV("itemSize", new A(new I(1), new I(1))))),
                Sub(new C("Edible_Base", "Inventory_Base", KV("scope", new I(0)))),
                Sub(new C("TunaCan", "Edible_Base", KV("scope", new I(2)), KV("displayName", new S("$STR_TunaCan0")), KV("descriptionShort", new S("$str_tunacan1")), KV("weight", new I(265)), KV("itemSize", new A(new I(2), new I(1))))),
                Sub(new C("Apple", "Edible_Base", KV("scope", new I(2)), KV("displayName", new S("Apple"))))));
        var weapons = Rap(
            new C("cfgWeapons", null,
                ("Rifle_Base", new Ext("Rifle_Base")),
                Sub(new C("AKM", "Rifle_Base", KV("scope", new I(2)), KV("displayName", new S("$STR_cfgWeapons_AKM0")), KV("weight", new F(3100.4f)), KV("itemSize", new A(new I(8), new I(3))),
                    KV("chamberableFrom", new A(new S("Ammo_762x39"), new S("Ammo_762x39"))), KV("magazines", new A(new S("Mag_AKM_30Rnd"), new S("Mag_Unknown")))))),
            new C("CfgMagazines", null,
                Sub(new C("Ammo_762x39", null, KV("scope", new I(2)), KV("displayName", new S("7.62x39mm Rounds")), KV("count", new I(20)))),
                Sub(new C("Mag_AKM_30Rnd", null, KV("scope", new I(2)), KV("displayName", new S("30rd KA-M Mag")), KV("count", new I(30))))));
        var rifleBase = Rap(new C("CfgWeapons", null, Sub(new C("Rifle_Base", null, KV("scope", new I(0)), KV("weight", new I(1)), KV("descriptionShort", new S("A rifle."))))));
        var strings = Encoding.UTF8.GetBytes("\"Language\",\"original\",\"english\",\"czech\",\r\n\"STR_TunaCan0\",\"Tuna\",\"Canned Tuna\",\"Tuňák\",\r\n\"str_tunacan1\",\"A can, \"\"tuna\"\".\",\"\",\"x\",\r\n\"STR_cfgWeapons_AKM0\",\"KA-M\",\"KA-M\",\"\",\r\n");
        WritePbo(Path.Combine(dir, "addons", "gear_food.pbo"), "DZ\\gear\\food", ("config.bin", basics), ("data\\tuna.paa", new byte[100]));
        WritePbo(Path.Combine(dir, "addons", "weapons_firearms.pbo"), "DZ\\weapons\\firearms", ("AKM\\config.bin", weapons), ("config.bin", rifleBase));
        WritePbo(Path.Combine(dir, "dta", "languagecore.pbo"), "languagecore", ("stringtable.csv", strings));
        // a mod that overrides Apple and adds an item
        var mod = Rap(new C("CfgVehicles", null, ("Inventory_Base", new Ext("Inventory_Base")),
            Sub(new C("Apple", "Inventory_Base", KV("scope", new I(2)), KV("displayName", new S("Golden Apple")))),
            Sub(new C("ModBox", "Inventory_Base", KV("scope", new I(2)), KV("displayName", new S("$STR_ModBox"))))));
        WritePbo(Path.Combine(dir, "@MyMod", "Addons", "mymod.pbo"), "mymod", ("config.bin", mod), ("stringtable.csv", Encoding.UTF8.GetBytes("\"Language\",\"original\",\"english\"\n\"STR_ModBox\",\"Box\",\"Mod Box\"\n")));
        return dir;
    }

    [Fact]
    public void Builds_names_inheritance_strings_weapons_and_mod_overrides()
    {
        using var env = new TestEnv();
        var dir = Server(env);
        var pbos = ItemIndex.Pbos(dir, new[] { Path.Combine(dir, "@MyMod") });
        Assert.Equal(4, pbos.Count);
        var errs = new List<string>();
        var items = ItemIndex.Build(pbos, errs);
        Assert.Empty(errs);

        var tuna = items["tunacan"];
        Assert.Equal(("Canned Tuna", "A can, \"tuna\".", 265, 2, 1, "vehicles", "DayZ"), (tuna.Name, tuna.Desc, tuna.Weight, tuna.W, tuna.H, tuna.Kind, tuna.Source));
        var akm = items["AKM"];
        Assert.Equal(("KA-M", "A rifle.", 3100, 8, 3, "weapons"), (akm.Name, akm.Desc, akm.Weight, akm.W, akm.H, akm.Kind));
        Assert.Equal(new[] { "7.62x39mm Rounds" }, akm.Ammo);
        Assert.Equal(new[] { "30rd KA-M Mag", "Mag_Unknown" }, akm.Mags);
        Assert.Equal(30, items["Mag_AKM_30Rnd"].Capacity);
        Assert.Equal(("Golden Apple", "@MyMod", 1, 100), (items["Apple"].Name, items["Apple"].Source, items["Apple"].W, items["Apple"].Weight));
        Assert.Equal("Mod Box", items["ModBox"].Name);
        Assert.False(items.ContainsKey("Inventory_Base")); // scope 0

        // cache: same signature loads, a changed PBO does not
        var sig = ItemIndex.Signature(pbos);
        var cache = Path.Combine(env.Root, "cache.json");
        ItemIndex.SaveCache(cache, sig, items, errs);
        Assert.Equal("KA-M", ItemIndex.LoadCache(cache, sig)!.Value.Items["akm"].Name);
        File.AppendAllText(pbos[0].Pbo, "x");
        Assert.NotEqual(sig, ItemIndex.Signature(pbos));
    }

    [Fact]
    public void Bad_pbo_is_skipped_not_fatal()
    {
        using var env = new TestEnv();
        var dir = Server(env);
        File.WriteAllBytes(Path.Combine(dir, "addons", "broken.pbo"), new byte[] { 1, 2, 3 });
        var errs = new List<string>();
        var items = ItemIndex.Build(ItemIndex.Pbos(dir, Array.Empty<string>()), errs);
        Assert.Single(errs);
        Assert.Equal("KA-M", items["AKM"].Name);
    }

    [Fact]
    public void Lzss_literals_and_back_references()
    {
        // "abcabcabc": 3 literals, then a reference 3 back, length 6
        var src = new byte[] { 0b0000_0111, (byte)'a', (byte)'b', (byte)'c', 3, 6 - 3 };
        Assert.Equal("abcabcabc", Encoding.ASCII.GetString(Pbo.Lzss(src, 9)));
    }

    // ---------------------------------------------------------------- wiki pictures

    private sealed class Stub : HttpMessageHandler
    {
        public readonly List<string> Urls = new();
        public Func<Uri, HttpResponseMessage> Reply = _ => new HttpResponseMessage(HttpStatusCode.NotFound);
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) { Urls.Add(r.RequestUri!.ToString()); return Task.FromResult(Reply(r.RequestUri!)); }
    }

    private static HttpResponseMessage Json(string s) => new(HttpStatusCode.OK) { Content = new StringContent(s, Encoding.UTF8, "application/json") };
    private static HttpResponseMessage Png() { var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(new byte[64]) }; r.Content.Headers.ContentType = new("image/png"); return r; }

    private static HttpResponseMessage WikiGg(Uri u)
    {
        var q = Uri.UnescapeDataString(u.Query);
        if (u.Host != "dayz.wiki.gg") return new HttpResponseMessage(HttpStatusCode.NotFound);
        if (u.AbsolutePath.StartsWith("/images/")) return u.AbsolutePath.Contains("evil") ? new HttpResponseMessage(HttpStatusCode.NotFound) : Png();
        string Missing(string t) => "{\"query\":{\"pages\":{\"-1\":{\"title\":\"" + t + "\",\"missing\":\"\"}}}}";
        // 1. pictures named after the class
        if (q.Contains("titles=File:AKM.png")) return Json("""{"query":{"pages":{"5":{"title":"File:AKM.png","imageinfo":[{"thumburl":"https://dayz.wiki.gg/images/thumb/AKM.png/320px-AKM.png","url":"https://dayz.wiki.gg/images/AKM.png"}]}}}}""");
        if (q.Contains("titles=File:Mag_AKM_30Rnd.png")) return Json("""{"query":{"pages":{"6":{"title":"File:Mag_AKM_30Rnd.png","imageinfo":[{"url":"https://evil.example.com/x.png"}]}}}}""");
        if (q.Contains("titles=File:Apple.jpg")) return Json("""{"query":{"pages":{"9":{"title":"File:Apple.jpg","imageinfo":[{"thumburl":"https://dayz.wiki.gg/images/thumb/Apple.jpg/320px-Apple.jpg"}]}}}}""");
        var m = System.Text.RegularExpressions.Regex.Match(q, "titles=(File:[^&]+)");
        if (m.Success) return Json(Missing(m.Groups[1].Value));
        // 2. item pages: main picture, or pictures on the page
        if (q.Contains("titles=Canned Tuna|TunaCan")) return Json("""{"query":{"pages":{"7":{"title":"Canned Tuna","thumbnail":{"source":"https://dayz.wiki.gg/images/thumb/Tuna.png/320px-Tuna.png"}},"-1":{"title":"TunaCan","missing":""}}}}""");
        if (q.EndsWith("titles=Apple")) return Json("""{"query":{"pages":{"8":{"title":"Apple","images":[{"title":"File:Apple icon.png"},{"title":"File:Apple.jpg"}]}}}}""");
        return Json(Missing("x"));
    }

    [Fact]
    public async Task Wiki_gg_pictures_by_class_file_then_item_page_cached_and_misses_remembered()
    {
        using var env = new TestEnv();
        var stub = new Stub { Reply = WikiGg };
        var svc = new ItemService(new HttpClient(stub));
        env.Ctx.Store.Update(c => c.Find(env.Ctx.Id)!.ServerDir = Server(env));
        for (var i = 0; i < 50 && svc.Index(env.Ctx).State != "ready"; i++) await Task.Delay(100);
        // a cache left by the old source is dropped
        var cache = Path.Combine(env.Ctx.StateDir, "item-images-cache");
        Directory.CreateDirectory(cache);
        File.WriteAllText(Path.Combine(cache, "source.txt"), "dayz.wiki.gg");
        File.WriteAllBytes(Path.Combine(cache, "TunaCan.png"), new byte[32]);

        // the file named after the class
        var (path, from) = await svc.Image(env.Ctx, env.Root, "AKM", true);
        Assert.Equal("wiki", from);
        Assert.EndsWith("AKM.png", path);
        Assert.Equal(ItemService.Source, File.ReadAllText(Path.Combine(cache, "source.txt")));
        Assert.All(stub.Urls, u => Assert.StartsWith("https://dayz.wiki.gg/", u));
        var n = stub.Urls.Count;
        Assert.Equal(path, (await svc.Image(env.Ctx, env.Root, "AKM", true)).Path);
        Assert.Equal(n, stub.Urls.Count);

        // no file: the main picture of the page with the in-game name (the old cached one was not used)
        Assert.EndsWith("TunaCan.png", (await svc.Image(env.Ctx, env.Root, "TunaCan", true)).Path);
        Assert.Contains(stub.Urls, u => u.Contains("320px-Tuna.png"));
        // no main picture: do not fall back to a random image on the page
        Assert.Null((await svc.Image(env.Ctx, env.Root, "Apple", true)).Path);
        Assert.DoesNotContain(stub.Urls, u => Uri.UnescapeDataString(u).Contains("Apple icon"));
        Assert.DoesNotContain(stub.Urls, u => u.Contains("320px-Apple.jpg"));

        // nothing on the wiki: no picture, and not asked again
        Assert.Null((await svc.Image(env.Ctx, env.Root, "ModBox", true)).Path);
        n = stub.Urls.Count;
        Assert.Null((await svc.Image(env.Ctx, env.Root, "ModBox", true)).Path);
        Assert.Equal(n, stub.Urls.Count);

        // a picture on another host is refused
        Assert.Null((await svc.Image(env.Ctx, env.Root, "Mag_AKM_30Rnd", true)).Path);
        Assert.DoesNotContain(stub.Urls, u => u.Contains("evil.example.com"));

        // own picture beats the wiki; wiki off: nothing is asked
        Directory.CreateDirectory(ItemService.UserDir(env.Root));
        File.WriteAllBytes(Path.Combine(ItemService.UserDir(env.Root), "AKM.jpg"), new byte[32]);
        Assert.Equal("own", (await svc.Image(env.Ctx, env.Root, "AKM", true)).From);
        n = stub.Urls.Count;
        Assert.Null((await svc.Image(env.Ctx, env.Root, "Hatchet", false)).Path);
        Assert.Equal(n, stub.Urls.Count);
        Assert.False(ItemService.SafeClass("../x"));
    }

    [Fact]
    public async Task Wiki_offline_backs_off()
    {
        using var env = new TestEnv();
        var stub = new Stub { Reply = _ => throw new HttpRequestException("no network") };
        var svc = new ItemService(new HttpClient(stub));
        Assert.Null((await svc.Image(env.Ctx, env.Root, "AKM", true)).Path);
        var n = stub.Urls.Count;
        Assert.Null((await svc.Image(env.Ctx, env.Root, "TunaCan", true)).Path);
        Assert.Equal(n, stub.Urls.Count);
    }

    [Fact]
    public void Builds_text_config_cpp_items_with_inheritance()
    {
        using var env = new TestEnv();
        var dir = Server(env);
        var cpp = """
            // Sample Vatra_Med text config.cpp
            #define FOO 1
            class CfgPatches
            {
                class Vatra_Med { units[] = { "Vatra_Tab_Antiviral" }; };
            };
            class CfgVehicles
            {
                class VitaminBottle;
                /* base class hidden */
                class Vatra_Tab_Base : VitaminBottle
                {
                    scope = 0;
                    weight = 50;
                    class DamageSystem
                    {
                        class GlobalHealth
                        {
                            class Health
                            {
                                hitpoints = 100;
                                healthLevels[] = { { 1.0, {} }, { 0.0, {} } };
                            };
                        };
                    };
                };
                class Vatra_Tab_Antiviral : Vatra_Tab_Base
                {
                    scope = 2;
                    displayName = "Antiviral Tablets";
                    descriptionShort = "Treats stage 1 ""flu"".";
                    itemSize[] = { 1, 2 };
                };
            };
            """;
        WritePbo(Path.Combine(dir, "@Vatra_Med", "Addons", "Vatra_Med.pbo"), "Vatra_Med", ("config.cpp", Encoding.UTF8.GetBytes(cpp)));

        var pbos = ItemIndex.Pbos(dir, new[] { Path.Combine(dir, "@Vatra_Med") });
        var errs = new List<string>();
        var items = ItemIndex.Build(pbos, errs);
        Assert.Empty(errs);
        Assert.False(items.ContainsKey("Vatra_Tab_Base"));
        Assert.True(items.ContainsKey("Vatra_Tab_Antiviral"));
        var tab = items["Vatra_Tab_Antiviral"];
        Assert.Equal("Antiviral Tablets", tab.Name);
        Assert.Equal("Treats stage 1 \"flu\".", tab.Desc);
        Assert.Equal(50, tab.Weight);
        Assert.Equal((1, 2), (tab.W, tab.H));
        Assert.Equal("@Vatra_Med", tab.Source);
        Assert.Equal(16, ItemIndex.Signature(pbos).Length);
    }
}
