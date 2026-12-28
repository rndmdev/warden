using System.Text;
using System.Text.Json;
using Warden.Core.Config;
using Warden.Core.DayZ;
using Warden.Core.Jobs;
using Warden.Core.Rcon;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Tests;

public class ServerCfgTests
{
    [Fact]
    public void Build_contains_values_and_missions_class()
    {
        var s = new DayZSettings();
        s.Values["hostname"] = "My \"Server\"";
        s.Values["maxPlayers"] = "42";
        var text = ServerCfg.Build(s);
        Assert.Contains("maxPlayers = 42;", text);
        Assert.Contains("class Missions", text);
        Assert.Contains("template = \"dayzOffline.chernarusplus\";", text);
        var back = ServerCfg.Parse(text);
        Assert.Equal("42", back["maxPlayers"]);
    }

    [Fact]
    public void Reset_keeps_identity_fields()
    {
        var s = new DayZSettings();
        s.Values["hostname"] = "Keep me";
        s.Values["passwordAdmin"] = "secret";
        s.Values["maxPlayers"] = "10";
        ServerCfg.Reset(s);
        Assert.Equal("Keep me", s.Values["hostname"]);
        Assert.Equal("secret", s.Values["passwordAdmin"]);
        Assert.False(s.Values.ContainsKey("maxPlayers"));
    }

    [Fact]
    public void Import_puts_unknown_keys_into_extra()
    {
        var s = ServerCfg.Import("hostname = \"X\";\nmaxPlayers = 12;\nsomeNewKey = 5;\nclass Missions { class DayZ { template=\"dayzOffline.enoch\"; }; };");
        Assert.Equal("X", s.Values["hostname"]);
        Assert.Equal("12", s.Values["maxPlayers"]);
        Assert.Contains("someNewKey", s.Extra);
        Assert.Equal("dayzOffline.enoch", ServerCfg.Effective(s)["template"]);
    }

    [Fact]
    public void MakeDev_turns_off_battleye_and_enables_patching()
    {
        var dev = ServerCfg.MakeDev(ServerCfg.Build(new DayZSettings()));
        Assert.Contains("BattlEye = 0;", dev);
        Assert.Contains("allowFilePatching = 1;", dev);
    }
}

public class RestartPlanTests
{
    private static RestartConfig Cfg(params string[] times) => new() { Times = times.ToList(), WarnMinutes = new() { 10, 5, 3 }, KickMinutes = 2 };

    [Fact]
    public void Next_is_the_nearest_fixed_time()
    {
        var now = new DateTime(2026, 10, 26, 5, 0, 0);
        Assert.Equal(new DateTime(2026, 10, 26, 6, 0, 0), RestartPlan.NextTime(Cfg("06:00", "18:00"), now.AddHours(-1), now));
        Assert.Equal(new DateTime(2026, 10, 27, 6, 0, 0), RestartPlan.NextTime(Cfg("06:00"), now.AddHours(1.5), now.AddHours(1.5)));
    }

    [Fact]
    public void Restart_right_after_start_is_moved_to_the_next_day()
    {
        var start = new DateTime(2026, 10, 26, 5, 55, 0);
        Assert.Equal(new DateTime(2026, 10, 27, 6, 0, 0), RestartPlan.NextTime(Cfg("06:00"), start, start));
    }

    [Fact]
    public void Steps_warn_then_kick_then_restart()
    {
        var start = new DateTime(2026, 10, 26, 4, 0, 0);
        var plan = new RestartPlan(Cfg("06:00"), start, start);
        var six = new DateTime(2026, 10, 26, 6, 0, 0);
        Assert.Equal(RestartPlan.Action.None, plan.Step(six.AddMinutes(-11)).Action);
        Assert.Equal((RestartPlan.Action.Warn, 10), plan.Step(six.AddMinutes(-10)));
        Assert.Equal(RestartPlan.Action.None, plan.Step(six.AddMinutes(-9)).Action);
        Assert.Equal((RestartPlan.Action.Warn, 5), plan.Step(six.AddMinutes(-5)));
        Assert.Equal((RestartPlan.Action.Warn, 3), plan.Step(six.AddMinutes(-3)));
        Assert.Equal((RestartPlan.Action.Kick, 2), plan.Step(six.AddMinutes(-2)));
        Assert.Equal(RestartPlan.Action.None, plan.Step(six.AddMinutes(-1)).Action);
        Assert.Equal(RestartPlan.Action.Restart, plan.Step(six).Action);
    }

    [Fact]
    public void Missed_warnings_are_skipped()
    {
        var start = new DateTime(2026, 10, 26, 4, 0, 0);
        var plan = new RestartPlan(Cfg("06:00"), start, start);
        // Warden was off until 4 minutes before the restart: the 10 and 5 minute warnings are not sent late
        Assert.Equal((RestartPlan.Action.Warn, 3), plan.Step(new DateTime(2026, 10, 26, 5, 57, 0)));
    }
}

public class RconTests
{
    [Fact]
    public void Packet_has_header_and_crc()
    {
        var p = BattlEyeRcon.Packet(new byte[] { 0xFF, 0x00, (byte)'a' });
        Assert.Equal((byte)'B', p[0]);
        Assert.Equal((byte)'E', p[1]);
        Assert.Equal(System.IO.Hashing.Crc32.HashToUInt32(new byte[] { 0xFF, 0x00, (byte)'a' }), BitConverter.ToUInt32(p, 2));
    }

    [Fact]
    public void ParsePlayers_reads_ids_and_names()
    {
        var text = "Players on server:\n[#] [IP Address]:[Port] [Ping] [GUID] [Name]\n------\n0   10.0.0.5:2304     31   abc123(OK) Player1\n3   10.0.0.9:2304     45   def456(OK) Player Two\n(2 players in total)";
        var pl = BattlEyeRcon.ParsePlayers(text);
        Assert.Equal(2, pl.Count);
        Assert.Equal(("3", "Player Two"), (pl[1].Id, pl[1].Name));
    }

    [Fact]
    public async Task Say_and_kick_against_a_fake_battleye()
    {
        using var fake = new FakeBattlEye("pw");
        var rc = new BattlEyeRcon("127.0.0.1", fake.Port, "pw");
        var res = await rc.RunAsync(new[] { "say -1 Привіт", "players" });
        Assert.Contains("Player1", res[1]);
        Assert.Contains("say -1 Привіт", fake.Commands);
        await Assert.ThrowsAsync<RconException>(() => new BattlEyeRcon("127.0.0.1", fake.Port, "bad").RunAsync(new[] { "players" }));
    }
}

public class WorkshopTests
{
    [Fact]
    public void Search_ids_from_all_page_layouts()
    {
        Assert.Equal(new[] { "1", "2" }, Workshop.ParseSearchIds("<div data-publishedfileid=\"1\"></div><div data-publishedfileid=\"2\"></div><div data-publishedfileid=\"1\">"));
        Assert.Equal(new[] { "5" }, Workshop.ParseSearchIds("<a id=\"sharedfile_5\">"));
        Assert.Equal(new[] { "1828439124", "2968284194" }, Workshop.ParseSearchIds("<a href=\"https://steamcommunity.com/sharedfiles/filedetails/?id=1828439124&searchtext=x\"></a><a href=\"filedetails/?id=2968284194\"></a><a href=\"filedetails/?id=1828439124\">"));
    }

    [Fact]
    public void Details_are_parsed_and_failed_items_skipped()
    {
        var json = """{"response":{"result":1,"resultcount":2,"publishedfiledetails":[{"publishedfileid":"1559212036","result":1,"title":"Community Framework","file_size":"538560","time_updated":1791897978,"subscriptions":1500000,"preview_url":"https://x/y.png","consumer_app_id":221100},{"publishedfileid":"9","result":9}]}}""";
        var list = Workshop.ParseDetails(JsonDocument.Parse(json).RootElement);
        var cf = Assert.Single(list);
        Assert.Equal(("1559212036", "Community Framework", 538560L, 1791897978L, "221100"), (cf.Id, cf.Title, cf.Size, cf.Updated, cf.App));
    }

    [Fact]
    public void Installed_reads_appworkshop_acf()
    {
        var dir = Path.Combine(Path.GetTempPath(), "ws-" + Guid.NewGuid().ToString("N")[..6]);
        Directory.CreateDirectory(Path.Combine(dir, "steamapps", "workshop"));
        File.WriteAllText(Path.Combine(dir, "steamapps", "workshop", "appworkshop_221100.acf"), """
"AppWorkshop"
{
	"appid"		"221100"
	"WorkshopItemsInstalled"
	{
		"1559212036"
		{
			"size"		"538560"
			"timeupdated"		"1791897978"
			"manifest"		"123"
		}
		"1828439124"
		{
			"size"		"1"
			"timeupdated"		"1700000000"
		}
	}
	"WorkshopItemDetails"
	{
		"1559212036"
		{
			"timeupdated"		"5"
		}
	}
}
""");
        var inst = Workshop.Installed(dir);
        Assert.Equal(1791897978L, inst["1559212036"]);
        Assert.Equal(1700000000L, inst["1828439124"]);
        Directory.Delete(dir, true);
    }

    [Theory]
    [InlineData("Community Framework", "@CommunityFramework")]
    [InlineData("VPPAdminTools_Plus", "@VPPAdminTools_Plus")]
    [InlineData("Мод", "@Mod")]
    public void Folder_names_are_safe(string title, string folder) => Assert.Equal(folder, Workshop.FolderName(title));

    [Theory]
    [InlineData("Logging in user 'x' to Steam Public...\nSteam Guard code:", "steamguard")]
    [InlineData("Two-factor code:", "steamguard")]
    [InlineData("password: ", "password")]
    [InlineData("Update state (0x61) downloading, progress: 12.5", null)]
    public void SteamCmd_prompts_are_recognised(string tail, string? expected) => Assert.Equal(expected, SteamCmd.DetectPrompt(tail));
}

public class ModManagerTests
{
    [Fact]
    public void Add_validates_and_rejects_duplicates()
    {
        using var env = new TestEnv();
        var m = ModManager.Add(env.Ctx, "1559212036", "CF!", false);
        Assert.Equal("@CF", m.Name);
        Assert.Throws<WardenException>(() => ModManager.Add(env.Ctx, "1559212036", "@Other", false));
        Assert.Throws<WardenException>(() => ModManager.Add(env.Ctx, "abc", "@X", false));
        ModManager.SetEnabled(env.Ctx, "@CF", false);
        Assert.False(env.Ctx.Profile.Mods.Single().Enabled);
        ModManager.Remove(env.Ctx, "1559212036", deleteFiles: false, serverRunning: false);
        Assert.Empty(env.Ctx.Profile.Mods);
    }

    [Fact]
    public void Sync_mirrors_content_and_copies_keys()
    {
        using var env = new TestEnv(p => p.Steam.WorkshopDir = "");
        ModManager.Add(env.Ctx, "1559212036", "@CF", false);
        var src = Workshop.ContentDir(env.Ctx.WorkshopDir, "1559212036");
        Directory.CreateDirectory(Path.Combine(src, "addons"));
        Directory.CreateDirectory(Path.Combine(src, "keys"));
        File.WriteAllText(Path.Combine(src, "addons", "cf.pbo"), "pbo");
        File.WriteAllText(Path.Combine(src, "keys", "CF.bikey"), "key");
        var dst = env.Ctx.ModDir("@CF");
        Directory.CreateDirectory(Path.Combine(dst, "addons"));
        File.WriteAllText(Path.Combine(dst, "addons", "old.pbo"), "stale");

        ModManager.Sync(env.Ctx, _ => { });
        Assert.True(File.Exists(Path.Combine(dst, "addons", "cf.pbo")));
        Assert.False(File.Exists(Path.Combine(dst, "addons", "old.pbo")));
        Assert.True(File.Exists(Path.Combine(env.Ctx.KeysDir, "CF.bikey")));

        Assert.Throws<WardenException>(() => ModManager.Remove(env.Ctx, "@CF", deleteFiles: true, serverRunning: true));
        ModManager.Remove(env.Ctx, "@CF", deleteFiles: true, serverRunning: false);
        Assert.False(Directory.Exists(dst));
        Assert.False(File.Exists(Path.Combine(env.Ctx.KeysDir, "CF.bikey")));
    }

    [Fact]
    public void Move_changes_load_order()
    {
        using var env = new TestEnv();
        ModManager.Add(env.Ctx, "1", "@A", false);
        ModManager.Add(env.Ctx, "2", "@B", false);
        ModManager.Move(env.Ctx, "@B", -1);
        Assert.Equal(new[] { "@B", "@A" }, env.Ctx.Profile.Mods.Select(m => m.Name));
    }
}

public class ServerFilesTests
{
    [Fact]
    public void Args_skip_disabled_and_unbuilt_mods()
    {
        using var env = new TestEnv(p =>
        {
            p.Mods.Add(new ModEntry { Name = "@CF", WorkshopId = "1" });
            p.Mods.Add(new ModEntry { Name = "@Off", WorkshopId = "2", Enabled = false });
            p.Mods.Add(new ModEntry { Name = "@Srv", WorkshopId = "3", Kind = ModKind.ServerOnly });
            p.Mods.Add(new ModEntry { Name = "@Mine", Kind = ModKind.Project, Source = "/nowhere" });
        });
        var args = ServerFiles.BuildArgs(env.Ctx);
        Assert.Contains("-mod=@CF", args);
        Assert.Contains("-serverMod=@Srv", args);
        Assert.Contains("-config=serverWarden.cfg", args);
        Assert.True(File.Exists(env.Ctx.ConfigPath));

        Directory.CreateDirectory(Path.Combine(env.Ctx.ModDir("@Mine"), "addons"));
        File.WriteAllText(Path.Combine(env.Ctx.ModDir("@Mine"), "addons", "Mine.pbo"), "x");
        Assert.Contains("-mod=@CF;@Mine", ServerFiles.BuildArgs(env.Ctx));

        env.Ctx.Update(p => p.Mode = "dev");
        var dev = ServerFiles.BuildArgs(env.Ctx);
        Assert.Contains("-filePatching", dev);
        Assert.Contains("-config=serverWarden.dev.cfg", dev);
    }

    [Fact]
    public void Config_changes_are_kept_in_history()
    {
        using var env = new TestEnv();
        ServerFiles.WriteConfig(env.Ctx);
        env.Ctx.Update(p => p.Settings.Values["maxPlayers"] = "11");
        ServerFiles.WriteConfig(env.Ctx);
        Assert.Single(Directory.GetFiles(env.Ctx.CfgHistoryDir));
        ServerFiles.WriteConfig(env.Ctx);   // unchanged: no new history entry
        Assert.Single(Directory.GetFiles(env.Ctx.CfgHistoryDir));
    }
}

public class BackupTests
{
    [Fact]
    public void Create_list_restore_roundtrip()
    {
        using var env = new TestEnv(p => p.Settings.Values["maxPlayers"] = "33");
        var storage = Path.Combine(env.Ctx.MissionDir, "storage_1", "data.bin");
        var name = Backups.Create(env.Ctx, "test");
        Assert.Contains(Backups.List(env.Ctx), b => b.Name == name && b.Reason == "test");

        File.WriteAllText(storage, "broken");
        env.Ctx.Update(p => p.Settings.Values["maxPlayers"] = "1");
        Backups.Restore(env.Ctx, name, new[] { "mission", "cfg" });
        Assert.Equal("world", File.ReadAllText(storage));
        Assert.Equal("33", env.Ctx.Profile.Settings.Values["maxPlayers"]);
        Assert.Contains(Backups.List(env.Ctx), b => b.Reason == "pre-restore");
        Assert.Throws<WardenException>(() => Backups.FilePath(env.Ctx, "../warden.json"));
    }
}

public class StatsAndLogsTests
{
    [Fact]
    public void Series_downsamples_to_360_points()
    {
        using var env = new TestEnv();
        var stats = new Stats(env.Ctx.StateDir);
        var now = DateTimeOffset.Now.ToUnixTimeMilliseconds();
        for (var i = 0; i < 3000; i++) stats.Add(new StatSample(now - i * 5000L, i % 10, 1000 + i, i % 7));
        var (_, _, pts) = stats.Series("6h");
        Assert.InRange(pts.Count, 200, 361);   // 4 h of data in a 6 h window: one point per bucket that has data
        stats.Flush();
        var again = new Stats(env.Ctx.StateDir);
        Assert.Equal(3000, again.Last(5000).Count);
    }

    [Fact]
    public void Tail_skips_partial_first_line()
    {
        using var env = new TestEnv();
        var f = Path.Combine(env.Root, "big.log");
        File.WriteAllText(f, string.Join('\n', Enumerable.Range(0, 2000).Select(i => "line " + i)));
        var t = Logs.Tail(f, 100);
        Assert.StartsWith("line ", t);
        Assert.EndsWith("line 1999", t);
    }

    [Fact]
    public void Players_from_adm()
    {
        using var env = new TestEnv();
        Directory.CreateDirectory(env.Ctx.ProfilesPath);
        File.WriteAllText(Path.Combine(env.Ctx.ProfilesPath, "DayZServer_x64.ADM"),
            "AdminLog started\n10:00:01 | Player \"Player1\" (id=AbC=) is connected\n10:00:02 | Player \"Player2\" (id=X=) is connected\n10:00:03 | Player \"Player2\" (id=X=) has been disconnected\n10:01:00 | Player \"Player1\" (DEAD) (id=AbC= pos=<1,2,3>) killed by Zombie\n");
        var (online, events) = Players.Read(env.Ctx, null);
        Assert.Equal("Player1", Assert.Single(online).Name);
        Assert.Equal(new[] { "join", "join", "leave", "death" }, events.Select(e => e.Kind));
    }

    [Fact]
    public void Clean_handles_server_and_client_logs_independently()
    {
        using var env = new TestEnv();
        Directory.CreateDirectory(env.Ctx.ProfilesPath);
        var clientDir = Path.Combine(env.Root, "client-dayz");
        Directory.CreateDirectory(clientDir);

        var t0 = DateTime.Now.AddHours(-3);
        string Mk(string dir, string name, DateTime mtime)
        {
            var p = Path.Combine(dir, name);
            File.WriteAllText(p, name);
            File.SetLastWriteTime(p, mtime);
            return p;
        }

        var srvOld = Mk(env.Ctx.ProfilesPath, "script_old.log", t0);
        var srvNew = Mk(env.Ctx.ProfilesPath, "script_new.log", t0.AddHours(1));
        var cliScriptOld = Mk(clientDir, "script_1.log", t0);
        var cliScriptNew = Mk(clientDir, "script_2.log", t0.AddHours(1));
        var cliRptOld = Mk(clientDir, "DayZ_x64_1.RPT", t0);
        var cliRptNew = Mk(clientDir, "DayZ_x64_2.RPT", t0.AddHours(1));
        var cliCfg = Mk(clientDir, "DayZ.cfg", t0);
        env.Ctx.Log.Info("seed");

        // Default: cleans server logs only, leaves client logs intact
        var (r1, _, _) = Logs.Clean(env.Ctx, "old", null, clientLogsDir: clientDir);
        Assert.Equal(1, r1);
        Assert.False(File.Exists(srvOld));
        Assert.True(File.Exists(srvNew));
        Assert.True(File.Exists(cliScriptOld));
        Assert.True(File.Exists(cliRptOld));

        // Client old: keeps newest script and newest RPT, deletes older ones, keeps server & cfg
        var (r2, _, _) = Logs.Clean(env.Ctx, "old", null, includeServer: false, includeClient: true, clientLogsDir: clientDir);
        Assert.Equal(2, r2);
        Assert.False(File.Exists(cliScriptOld));
        Assert.False(File.Exists(cliRptOld));
        Assert.True(File.Exists(cliScriptNew));
        Assert.True(File.Exists(cliRptNew));
        Assert.True(File.Exists(srvNew));
        Assert.True(File.Exists(cliCfg));

        // Both all: deletes remaining server and client logs, keeps cfg and warden.log
        var (r3, _, _) = Logs.Clean(env.Ctx, "all", null, includeServer: true, includeClient: true, clientLogsDir: clientDir);
        Assert.Equal(3, r3);
        Assert.False(File.Exists(srvNew));
        Assert.False(File.Exists(cliScriptNew));
        Assert.False(File.Exists(cliRptNew));
        Assert.True(File.Exists(cliCfg));
        Assert.True(File.Exists(env.Ctx.Log.Path));
    }
}

public class ModUpdaterTests
{
    private sealed class Api(string json) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) =>
            json == "" ? throw new HttpRequestException("offline") : Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
    }

    private static Workshop Remote(params (string Id, long Size, long Updated)[] items) => new(new HttpClient(new Api(
        "{\"response\":{\"publishedfiledetails\":[" + string.Join(",", items.Select(i => $"{{\"publishedfileid\":\"{i.Id}\",\"result\":1,\"title\":\"m\",\"file_size\":{i.Size},\"time_updated\":{i.Updated}}}")) + "]}}")));

    private static void Library(string lib, string id, long updated, string content, long? size = null)
    {
        var dir = Path.Combine(Workshop.ContentDir(lib, id), "addons");
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "a.pbo"), content);
        File.WriteAllText(Path.Combine(lib, "steamapps", "workshop", "appworkshop_221100.acf"),
            $"\"AppWorkshop\"\n{{\n\"WorkshopItemsInstalled\"\n{{\n\"{id}\"\n{{\n\"size\" \"{size ?? content.Length}\"\n\"timeupdated\" \"{updated}\"\n}}\n}}\n}}\n");
    }

    private static async Task<Job> Run(TestEnv env, Workshop ws, string client, Func<Job, ModEntry, Task<string?>> download)
    {
        var job = new JobRunner(env.Ctx.StateDir, env.Ctx.Log).Start("updateMods", "t", j => new ModUpdater(env.Ctx, ws, new[] { client }, download).RunAsync(j));
        for (var i = 0; i < 200 && job.Finished is null; i++) await Task.Delay(25);
        Assert.NotNull(job.Finished);
        return job;
    }

    private static string Pbo(TestEnv env, string mod) => File.ReadAllText(Path.Combine(env.Ctx.ModDir(mod), "addons", "a.pbo"));

    [Fact]
    public async Task One_failed_mod_does_not_stop_the_rest_and_small_ones_go_first()
    {
        using var env = new TestEnv();
        ModManager.Add(env.Ctx, "1", "@Big", false);
        ModManager.Add(env.Ctx, "2", "@Mid", false);
        ModManager.Add(env.Ctx, "3", "@Small", false);
        var order = new List<string>();
        var job = await Run(env, Remote(("1", 9000, 5), ("2", 500, 5), ("3", 10, 5)), Path.Combine(env.Root, "none"), (_, m) =>
        {
            order.Add(m.Name);
            if (m.Name == "@Mid") return Task.FromResult<string?>("timeout");
            Library(env.Ctx.WorkshopDir, m.WorkshopId!, 5, m.Name);
            return Task.FromResult<string?>(null);
        });
        Assert.Equal(new[] { "@Small", "@Mid", "@Big" }, order);
        Assert.Equal("@Big", Pbo(env, "@Big"));
        Assert.Equal("@Small", Pbo(env, "@Small"));
        Assert.Equal(JobState.Failed, job.State);
        Assert.Equal("modsFailed", job.Error);
        Assert.Equal(new ModFailure("2", "@Mid", "timeout"), Assert.Single(job.FailedMods));
        Assert.Equal((3, 3), (job.Index, job.Total));
    }

    [Fact]
    public async Task Client_copy_is_used_only_when_complete_and_current()
    {
        using var env = new TestEnv();
        ModManager.Add(env.Ctx, "1", "@M", false);
        var client = Path.Combine(env.Root, "steam");
        var ws = Remote(("1", 3, 5));
        var calls = 0;
        Task<string?> Download(Job j, ModEntry m) { calls++; return Task.FromResult<string?>("timeout"); }

        Library(client, "1", 4, "old");
        await Run(env, ws, client, Download);
        Library(client, "1", 5, "new", size: 999);   // still downloading
        await Run(env, ws, client, Download);
        Assert.Equal(2, calls);

        Library(client, "1", 5, "new");
        Library(env.Ctx.WorkshopDir, "1", 4, "old");
        var job = await Run(env, ws, client, Download);
        Assert.Equal(JobState.Done, job.State);
        Assert.Equal(2, calls);
        Assert.Equal("new", Pbo(env, "@M"));

        // the version is remembered: no false update, and the older SteamCMD copy does not come back
        Assert.Empty((await ModManager.CheckAsync(env.Ctx, ws)).Updates);
        ModManager.Sync(env.Ctx, _ => { });
        Assert.Equal("new", Pbo(env, "@M"));
    }

    [Fact]
    public async Task Current_download_is_synced_without_steamcmd_and_offline_falls_back_to_it()
    {
        using var env = new TestEnv();
        ModManager.Add(env.Ctx, "1", "@M", false);
        Library(env.Ctx.WorkshopDir, "1", 5, "abc");
        var calls = 0;
        Task<string?> Download(Job j, ModEntry m) { calls++; return Task.FromResult<string?>(null); }
        await Run(env, Remote(("1", 3, 5)), Path.Combine(env.Root, "none"), Download);
        Assert.Equal(0, calls);
        Assert.Equal("abc", Pbo(env, "@M"));
        var job = await Run(env, new Workshop(new HttpClient(new Api(""))), Path.Combine(env.Root, "none"), Download);
        Assert.Equal((1, JobState.Done), (calls, job.State));
    }

    [Theory]
    [InlineData("Success. Downloaded item 12 to \"c:\\x\" (5 bytes) ", null)]
    [InlineData("ERROR! Timeout downloading item 12Unloading Steam API...", "timeout")]
    [InlineData("ERROR! Download item 12 failed (Access Denied).", "access")]
    [InlineData("ERROR! Download item 12 failed (File Not Found).", "missing")]
    [InlineData("Success. Downloaded item 123 to x", "steam")]
    [InlineData("", "steam")]
    public void SteamCmd_result_is_read(string output, string? reason) => Assert.Equal(reason, ModUpdater.DownloadResult(output, "12"));
}
