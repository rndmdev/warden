using System.Net;
using System.Security.Cryptography;
using System.Text;
using Warden.Core.Server;

namespace Warden.Tests;

public class SelfUpdateTests
{
    private const string ReleaseJson = """
{
  "tag_name": "v0.24.0",
  "name": "Warden v0.24.0",
  "html_url": "https://github.com/rndmdev/warden/releases/tag/v0.24.0",
  "published_at": "2026-12-21T10:00:00Z",
  "draft": false,
  "prerelease": false,
  "body": "Release notes",
  "assets": [
    {
      "name": "Warden.exe",
      "size": 45000000,
      "browser_download_url": "https://github.com/rndmdev/warden/releases/download/v0.24.0/Warden.exe"
    },
    {
      "name": "Warden.exe.sha256",
      "size": 77,
      "browser_download_url": "https://github.com/rndmdev/warden/releases/download/v0.24.0/Warden.exe.sha256"
    }
  ]
}
""";

    private sealed class FakeHandler(Func<HttpRequestMessage, HttpResponseMessage> handler) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(handler(request));
    }

    [Theory]
    [InlineData("0.24.0", "0.23.1", true)]
    [InlineData("v0.24.0", "0.23.9", true)]
    [InlineData("1.0.0", "0.99.9", true)]
    [InlineData("0.23.1", "0.23.1", false)]
    [InlineData("0.23.0", "0.23.1", false)]
    [InlineData("v0.23.1+abc123", "0.23.1", false)]
    [InlineData("0.23.2-beta", "0.23.1", true)]
    public void IsNewer_compares_versions_accurately(string latest, string current, bool expected)
        => Assert.Equal(expected, SelfUpdate.IsNewer(latest, current));

    [Fact]
    public void ParseRelease_extracts_assets_and_ignores_draft_or_prerelease()
    {
        var r = SelfUpdate.ParseRelease(ReleaseJson);
        Assert.NotNull(r);
        Assert.Equal("0.24.0", r.Version);
        Assert.Equal("v0.24.0", r.Tag);
        Assert.Equal(45000000L, r.ExeSize);
        Assert.EndsWith("/Warden.exe", r.ExeUrl);
        Assert.EndsWith("/Warden.exe.sha256", r.Sha256Url);

        Assert.Null(SelfUpdate.ParseRelease(ReleaseJson.Replace("\"draft\": false", "\"draft\": true")));
        Assert.Null(SelfUpdate.ParseRelease(ReleaseJson.Replace("\"prerelease\": false", "\"prerelease\": true")));
    }

    [Fact]
    public void ParseSha256_extracts_lowercase_hex_or_null()
    {
        var h = "ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789";
        Assert.Equal(h.ToLowerInvariant(), SelfUpdate.ParseSha256($"{h}  Warden.exe\n"));
        Assert.Equal(h.ToLowerInvariant(), SelfUpdate.ParseSha256(h));
        Assert.Null(SelfUpdate.ParseSha256("not a hash"));
        Assert.Null(SelfUpdate.ParseSha256(""));
    }

    [Theory]
    [InlineData("https://github.com/rndmdev/warden/releases/download/v1/Warden.exe", true)]
    [InlineData("https://objects.githubusercontent.com/some/file", true)]
    [InlineData("https://api.github.com/repos/rndmdev/warden/releases/latest", true)]
    [InlineData("http://github.com/rndmdev/warden/releases/download/v1/Warden.exe", false)]
    [InlineData("https://evil.example.com/Warden.exe", false)]
    [InlineData("file:///C:/Warden.exe", false)]
    public void IsAllowedDownloadUrl_enforces_github_https(string url, bool allowed)
        => Assert.Equal(allowed, SelfUpdate.IsAllowedDownloadUrl(url));

    [Fact]
    public void VerifyDownloadedExe_validates_mz_header_size_and_sha256()
    {
        using var env = new TestEnv();
        var f = Path.Combine(env.Root, "Warden.exe.new");
        var bytes = new byte[2048];
        bytes[0] = (byte)'M';
        bytes[1] = (byte)'Z';
        bytes[100] = 42;
        File.WriteAllBytes(f, bytes);
        var sha = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

        Assert.Equal(sha, SelfUpdate.VerifyDownloadedExe(f, sha, minBytes: 1024));
        Assert.Throws<WardenException>(() => SelfUpdate.VerifyDownloadedExe(f, new string('0', 64), minBytes: 1024));
        Assert.Throws<WardenException>(() => SelfUpdate.VerifyDownloadedExe(f, null, minBytes: 1024));
        Assert.Throws<WardenException>(() => SelfUpdate.VerifyDownloadedExe(f, sha, minBytes: 4096));

        bytes[0] = 0;
        File.WriteAllBytes(f, bytes);
        var badHeaderSha = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        Assert.Throws<WardenException>(() => SelfUpdate.VerifyDownloadedExe(f, badHeaderSha, minBytes: 1024));
    }

    [Fact]
    public void BuildSwapScript_waits_swaps_with_rollback_preserves_args_and_deletes_self()
    {
        var script = SelfUpdate.BuildSwapScript(
            1234,
            @"C:\Warden\Warden.exe",
            @"C:\Warden\Warden.exe.new",
            @"C:\Warden\Warden.exe.bak",
            new[] { "--data", @"C:\My Data", "--port", "8080" });
        Assert.Contains("chcp 65001 >nul", script);
        Assert.Contains("PID eq 1234", script);
        Assert.Contains("move /y \"%TARGET%\" \"%BAKEXE%\"", script);
        Assert.Contains("move /y \"%NEWEXE%\" \"%TARGET%\"", script);
        Assert.Contains("move /y \"%BAKEXE%\" \"%TARGET%\"", script);
        Assert.Contains("--data \"C:\\My Data\" --port 8080 --no-browser", script);
        Assert.Contains("del /f /q \"%~f0\"", script);
        Assert.Contains("\r\n", script);
    }

    [Fact]
    public async Task Updater_checks_caches_downloads_verifies_and_cleans_on_bad_hash()
    {
        using var env = new TestEnv();
        var exePath = Path.Combine(env.Root, "Warden.exe");
        File.WriteAllBytes(exePath, new byte[] { (byte)'M', (byte)'Z', 1, 2 });

        var payload = new byte[2048];
        payload[0] = (byte)'M';
        payload[1] = (byte)'Z';
        var goodSha = Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant();
        var returnBadSha = false;

        var http = new HttpClient(new FakeHandler(req =>
        {
            var u = req.RequestUri!.ToString();
            if (u.Contains("releases/latest"))
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(ReleaseJson, Encoding.UTF8, "application/json") };
            if (u.EndsWith(".sha256"))
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent((returnBadSha ? new string('a', 64) : goodSha) + "  Warden.exe\n") };
            if (u.EndsWith("Warden.exe"))
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(payload) };
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }));

        var updater = new SelfUpdater(env.Ctx.StateDir, "0.23.1", env.Ctx.Log, http, exePath, allowAnyHost: false, minExeBytes: 1024);
        var snap = await updater.CheckAsync(force: true);
        Assert.True(snap.Available);
        Assert.Equal("0.24.0", snap.Latest!.Version);
        Assert.True(File.Exists(Path.Combine(env.Ctx.StateDir, "warden-update.json")));

        // cache reload
        var cached = new SelfUpdater(env.Ctx.StateDir, "0.23.1", env.Ctx.Log, http, exePath, minExeBytes: 1024);
        Assert.True(cached.Snapshot().Available);

        if (OperatingSystem.IsWindows())
        {
            var prep = await updater.DownloadAndPrepareAsync();
            Assert.Equal("0.24.0", prep.Version);
            Assert.True(File.Exists(prep.NewExe));
            SelfUpdate.CleanupOldFiles(exePath);
            Assert.False(File.Exists(prep.NewExe));

            returnBadSha = true;
            await Assert.ThrowsAsync<WardenException>(() => updater.DownloadAndPrepareAsync());
            Assert.False(File.Exists(exePath + ".new"));
            Assert.Equal("error", updater.Snapshot().Phase);
        }
    }
}
