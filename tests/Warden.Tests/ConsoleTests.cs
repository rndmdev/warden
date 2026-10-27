using Warden.Core.Config;
using Warden.Core.DayZ;
using Warden.Core.Server;

namespace Warden.Tests;

public class ConsoleTests
{
    [Fact]
    public void Cfg_saves_the_console_unless_the_owner_set_own_logFile()
    {
        var s = new DayZSettings();
        Assert.Contains("logFile = \"server_console.log\";", ServerCfg.Build(s));
        Assert.Equal("server_console.log", ServerCfg.ConsoleLogFile(s));
        s.Extra = "logFile = \"my_console.txt\";";
        var text = ServerCfg.Build(s);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(text, "logFile"));
        Assert.Equal("my_console.txt", ServerCfg.ConsoleLogFile(s));
    }

    [Fact]
    public void Server_lines_get_dates_levels_and_rpt_noise_is_dropped()
    {
        var rpt = string.Join("\r\n", new[]
        {
            "=====================================================================",
            "Current time:  2026/10/26 23:58:10",
            "23:58:11.100 ENGINE       : PBO Load 'C:\\DayZServer\\dta\\bin'",
            "23:58:11.101  ENGINE       : Version: 126541",
            "23:59:59.371 Warning Message: No entry 'config.bin/CfgWorlds/DefaultWorld.volFogOffset'.",
            "00:00:02.08  [CE][Hive] :: Initializing OFFLINE",
            "00:00:03.10 SCRIPT    (E): @\"scripts/x.c,12\": NULL pointer to instance",
            "    continuation of the error",
            "00:00:04.00 SCRIPT    (W): something odd",
            "00:00:05.00 Player \"Bob\" is connected",
        });
        var fileTime = new DateTime(2026, 10, 27, 0, 1, 0);
        var masked = ConsoleFeed.ParseServer("\uFEFF00:00:01 BattlEye Server: Config entry: RConPassword s3cret\n", fileTime, false);
        Assert.Equal("BattlEye Server: Config entry: RConPassword ********", masked.Single().Text);
        var lines = ConsoleFeed.ParseServer(rpt, fileTime, true);
        Assert.Equal(new[] { "=====================================================================", "Current time:  2026/10/26 23:58:10", "[CE][Hive] :: Initializing OFFLINE", "SCRIPT    (E): @\"scripts/x.c,12\": NULL pointer to instance", "    continuation of the error", "SCRIPT    (W): something odd", "Player \"Bob\" is connected" }, lines.Select(l => l.Text));
        Assert.Equal(new DateTime(2026, 10, 27, 0, 0, 2), lines[2].Time);
        Assert.Equal(new DateTime(2026, 10, 27, 0, 0, 3), lines[4].Time); // continuation keeps the time of its line
        Assert.Equal(new[] { "info", "error", "error", "warn", "ok" }, lines.Skip(2).Select(l => l.Level));
        // the same text unfiltered keeps the noise, and the lines before midnight are on the previous day
        var all = ConsoleFeed.ParseServer(rpt, fileTime, false);
        Assert.Equal(new DateTime(2026, 10, 26, 23, 58, 11), all.First(l => l.Text.Contains("PBO Load")).Time);
    }

    [Fact]
    public void Feed_merges_server_output_and_warden_events_by_time()
    {
        using var env = new TestEnv();
        var prof = env.Ctx.ProfilesPath;
        Directory.CreateDirectory(prof);
        var today = DateTime.Now.Date;
        File.WriteAllText(Path.Combine(prof, "server_console.log"), "10:00:01 Reading mission ...\n10:00:05 Mission read.\n10:00:09 Player \"Ann\" is connected\n");
        File.SetLastWriteTime(Path.Combine(prof, "server_console.log"), today.AddHours(10).AddSeconds(10));
        Directory.CreateDirectory(Path.GetDirectoryName(env.Ctx.Log.Path)!);
        File.WriteAllText(env.Ctx.Log.Path, $"{today.AddHours(9):yyyy-MM-dd HH:mm:ss} [INFO] long ago\n{today.AddHours(10).AddSeconds(3):yyyy-MM-dd HH:mm:ss} [OK] Server started (pid 42).\n");
        var (source, file, lines) = ConsoleFeed.Read(env.Ctx, 100);
        Assert.Equal("console", source);
        Assert.EndsWith("server_console.log", file);
        Assert.Equal(new[] { "Reading mission ...", "Server started (pid 42).", "Mission read.", "Player \"Ann\" is connected" }, lines.Select(l => l.Text));
        Assert.Equal(new[] { "srv", "warden", "srv", "srv" }, lines.Select(l => l.Src));
        Assert.Contains(Logs.List(env.Ctx), f => f.Type == "console" && f.Name == "server_console.log");

        // no console log yet: the newest RPT without noise
        File.Delete(Path.Combine(prof, "server_console.log"));
        File.WriteAllText(Path.Combine(prof, "DayZServer_x64_1.RPT"), "10:00:01 Localization not present: STR_X\n10:00:02 [CE][Hive] :: Loading map data ...\n");
        File.SetLastWriteTime(Path.Combine(prof, "DayZServer_x64_1.RPT"), today.AddHours(10).AddSeconds(10));
        (source, _, lines) = ConsoleFeed.Read(env.Ctx, 100);
        Assert.Equal("rpt", source);
        Assert.Equal("[CE][Hive] :: Loading map data ...", lines.First(l => l.Src == "srv").Text);
    }
}
