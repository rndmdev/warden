using System.Formats.Tar;
using System.IO.Compression;
using System.Net;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Server;
using Warden.Core.Setup;

namespace Warden.Tests;

public class SetupTests
{
    [Fact]
    public void Inspect_finds_cfg_mods_and_launch_args()
    {
        using var env = new TestEnv();
        var d = env.ServerDir;
        File.WriteAllText(Path.Combine(d, "DayZServer_x64.exe"), "");
        File.WriteAllText(Path.Combine(d, "serverDZ.cfg"), "hostname = \"Stock\";\nclass Missions { class DayZ { template=\"dayzOffline.chernarusplus\"; }; };");
        File.WriteAllText(Path.Combine(d, "myserver.cfg"), "hostname = \"Mine\";\nmaxPlayers = 40;\nclass Missions\n{\n class DayZ\n {\n  template = \"dayzOffline.enoch\";\n };\n};");
        Directory.CreateDirectory(Path.Combine(d, "@CF", "keys"));
        File.WriteAllText(Path.Combine(d, "@CF", "meta.cpp"), "protocol = 1;\npublishedid = 1559212036;\nname = \"Community Framework\";");
        File.WriteAllText(Path.Combine(d, "@CF", "keys", "CF.bikey"), "k");
        Directory.CreateDirectory(Path.Combine(d, "@Admin"));
        File.WriteAllText(Path.Combine(d, "@Admin", "meta.cpp"), "publishedid = 1828439124;");
        Directory.CreateDirectory(Path.Combine(d, "@Unused"));
        File.WriteAllText(Path.Combine(d, "@Unused", "meta.cpp"), "publishedid = 0;");
        File.WriteAllText(Path.Combine(d, "start.bat"),
            "@echo off\r\nstart \"DayZ\" DayZServer_x64.exe ^\r\n \"-config=myserver.cfg\" -port=2402 \"-profiles=prof\" \"-mod=@CF\" -serverMod=@Admin -dologs\r\n");

        var r = ServerInspector.Inspect(d);
        Assert.True(r.ExeFound);
        Assert.Equal("myserver.cfg", r.Config);
        Assert.Equal(new[] { "myserver.cfg", "serverDZ.cfg" }, r.Configs);
        Assert.Equal("Mine", r.Hostname);
        Assert.Equal(40, r.MaxPlayers);
        Assert.Equal("dayzOffline.enoch", r.Template);
        Assert.Equal(2402, r.Port);
        Assert.Equal("prof", r.ProfilesDir);
        Assert.Equal("start.bat", r.LaunchScript);
        var cf = r.Mods.Single(m => m.Folder == "@CF");
        Assert.Equal(("1559212036", "Community Framework", true, false, true), (cf.WorkshopId, cf.Title, cf.Enabled, cf.ServerOnly, cf.HasKeys));
        var admin = r.Mods.Single(m => m.Folder == "@Admin");
        Assert.True(admin.ServerOnly && admin.Enabled);
        var unused = r.Mods.Single(m => m.Folder == "@Unused");
        Assert.False(unused.Enabled);
        Assert.Null(unused.WorkshopId);

        var p = new ServerProfile();
        ServerInspector.ApplyTo(p, r, r.Config, r.Mods);
        Assert.Equal("serverWarden.cfg", p.ConfigFile);
        Assert.Equal("Mine", p.Name);
        Assert.Equal("40", p.Settings.Values["maxPlayers"]);
        Assert.Equal(ModKind.ServerOnly, p.Mods.Single(m => m.Name == "@Admin").Kind);
        Assert.Equal(2402, p.Port);
    }

    [Fact]
    public void Inspect_without_launch_script_enables_all_mods()
    {
        using var env = new TestEnv();
        File.WriteAllText(Path.Combine(env.ServerDir, "DayZServer"), "");
        Directory.CreateDirectory(Path.Combine(env.ServerDir, "@A"));
        var r = ServerInspector.Inspect(env.ServerDir);
        Assert.True(r.ExeFound);
        Assert.Null(r.Config);
        Assert.True(Assert.Single(r.Mods).Enabled);
        Assert.Throws<WardenException>(() => ServerInspector.Inspect(Path.Combine(env.Root, "nope")));
    }

    [Fact]
    public void New_server_request_is_validated_and_applied()
    {
        using var env = new TestEnv();
        var dir = Path.Combine(env.Root, "new-server");
        var req = new NewServerRequest(dir, Path.Combine(env.Root, "steamcmd"), "steamuser", "My server", 50, "dayzOffline.enoch", "", "adm1n", 2402,
            new List<WizardMod> { new("1559212036", "@Community Framework!", false), new("1828439124", "VPP", true) });
        Installer.Validate(req);
        Assert.Throws<WardenException>(() => Installer.Validate(req with { SteamUser = "anonymous" }));
        Assert.Throws<WardenException>(() => Installer.Validate(req with { ServerDir = "relative/path" }));
        Assert.Throws<WardenException>(() => Installer.Validate(req with { Map = "dayzOffline.nowhere" }));
        Assert.Throws<WardenException>(() => Installer.Validate(req with { Hostname = " " }));

        var p = new ServerProfile();
        Installer.ApplyTo(p, req);
        Assert.Equal(Path.GetFullPath(dir), p.ServerDir);
        Assert.EndsWith(SteamCmdInstaller.ExeName, p.Steam.SteamCmdPath);
        Assert.Equal("dayzOffline.enoch", p.Settings.Values["template"]);
        Assert.Equal("adm1n", p.Settings.Values["passwordAdmin"]);
        Assert.Equal(new[] { "@CommunityFramework", "@VPP" }, p.Mods.Select(m => m.Name));
        Assert.Equal(ModKind.ServerOnly, p.Mods[1].Kind);

        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, OperatingSystem.IsWindows() ? "DayZServer_x64.exe" : "DayZServer"), "");
        Assert.Throws<WardenException>(() => Installer.Validate(req));
    }

    [Fact]
    public async Task SteamCmd_is_downloaded_and_unpacked()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv();
        // a tar.gz with steamcmd.sh, served by a stub HTTP handler
        var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Fastest, leaveOpen: true))
        using (var tar = new TarWriter(gz, TarEntryFormat.Pax, leaveOpen: true))
        {
            var e = new PaxTarEntry(TarEntryType.RegularFile, "steamcmd.sh") { DataStream = new MemoryStream("#!/bin/bash\necho Logged in OK\n"u8.ToArray()), Mode = UnixFileMode.UserRead | UnixFileMode.UserWrite };
            tar.WriteEntry(e);
        }
        var http = new HttpClient(new Stub(ms.ToArray()));
        var runner = new JobRunner(env.Ctx.StateDir, env.Ctx.Log);
        string? exe = null;
        var job = runner.Start("install", "t", async j =>
        {
            exe = await SteamCmdInstaller.EnsureAsync(j, Path.Combine(env.Root, "steamcmd"), http);
            Assert.True(await SteamCmdInstaller.LoginCachedAsync(j, exe, "steamuser"));
        });
        var end = DateTime.Now.AddSeconds(15);
        while (job.State is JobState.Running or JobState.WaitingInput) { Assert.True(DateTime.Now < end); await Task.Delay(50); }
        Assert.Equal(JobState.Done, job.State);
        Assert.True(File.Exists(exe));
        Assert.True(File.GetUnixFileMode(exe!).HasFlag(UnixFileMode.UserExecute));
    }

    [Fact]
    public async Task Login_check_stops_at_a_password_prompt()
    {
        if (OperatingSystem.IsWindows()) return;
        using var env = new TestEnv();
        var exe = Path.Combine(env.Root, "steamcmd.sh");
        File.WriteAllText(exe, "#!/bin/bash\necho Logging in\nprintf 'password: '\nread p\necho never\n");
        File.SetUnixFileMode(exe, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        var runner = new JobRunner(env.Ctx.StateDir, env.Ctx.Log);
        bool? cached = null;
        var job = runner.Start("steamLogin", "t", async j => cached = await SteamCmdInstaller.LoginCachedAsync(j, exe, "steamuser"));
        var end = DateTime.Now.AddSeconds(15);
        while (job.State is JobState.Running or JobState.WaitingInput) { Assert.True(DateTime.Now < end); await Task.Delay(50); }
        Assert.Equal(JobState.Done, job.State);
        Assert.False(cached);
        Assert.DoesNotContain("never", job.Lines());
    }

    [Fact]
    public void Job_progress_is_parsed_from_steamcmd_lines()
    {
        using var env = new TestEnv();
        var j = new Job { Kind = "x" };
        j.Log(" Update state (0x61) downloading, progress: 42.37 (1 / 2)");
        Assert.Equal(42.37, j.Progress);
        j.Log("Success! App '223350' fully installed.");
        Assert.Equal(100, j.Progress);
    }

    private sealed class Stub(byte[] body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(body) });
    }
}
