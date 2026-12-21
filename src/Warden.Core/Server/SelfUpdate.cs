using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Warden.Core.Server;

public sealed record WardenRelease(
    string Version,
    string Tag,
    string Name,
    string Url,
    DateTime? Published,
    string? ExeUrl,
    long ExeSize,
    string? Sha256Url,
    string? Notes);

public sealed record WardenUpdateState(
    string Current,
    WardenRelease? Latest,
    DateTime? Checked,
    bool Available,
    bool CanApply,
    bool Busy,
    string Phase,
    double? Progress,
    string? Error);

/// <summary>GitHub self-update helpers: version comparison, release parsing, SHA-256 verification and swap script.</summary>
public static partial class SelfUpdate
{
    public const string LatestApiUrl = "https://api.github.com/repos/rndmdev/warden/releases/latest";

    [GeneratedRegex(@"\b[0-9a-fA-F]{64}\b")]
    private static partial Regex ShaRx();

    private static int[] ParseVersionParts(string? v)
    {
        if (string.IsNullOrWhiteSpace(v)) return Array.Empty<int>();
        var s = v.Trim().TrimStart('v', 'V');
        var cut = s.IndexOfAny(new[] { '+', '-' });
        if (cut >= 0) s = s[..cut];
        var parts = s.Split('.', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var nums = new List<int>(parts.Length);
        foreach (var p in parts)
        {
            if (int.TryParse(p, out var n) && n >= 0) nums.Add(n);
            else break;
        }
        return nums.ToArray();
    }

    public static bool IsNewer(string? latest, string? current)
    {
        var a = ParseVersionParts(latest);
        var b = ParseVersionParts(current);
        if (a.Length == 0 || b.Length == 0) return false;
        var len = Math.Max(a.Length, b.Length);
        for (var i = 0; i < len; i++)
        {
            var av = i < a.Length ? a[i] : 0;
            var bv = i < b.Length ? b[i] : 0;
            if (av != bv) return av > bv;
        }
        return false;
    }

    public static WardenRelease? ParseRelease(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var r = doc.RootElement;
        if (r.ValueKind != JsonValueKind.Object) return null;
        if (r.TryGetProperty("draft", out var dr) && dr.ValueKind == JsonValueKind.True) return null;
        if (r.TryGetProperty("prerelease", out var pr) && pr.ValueKind == JsonValueKind.True) return null;
        if (!r.TryGetProperty("tag_name", out var tn) || tn.ValueKind != JsonValueKind.String) return null;
        var tag = (tn.GetString() ?? "").Trim();
        if (tag.Length == 0) return null;
        var version = tag.TrimStart('v', 'V');
        var cut = version.IndexOf('+');
        if (cut >= 0) version = version[..cut];
        var name = r.TryGetProperty("name", out var nm) && nm.ValueKind == JsonValueKind.String ? nm.GetString() ?? tag : tag;
        var url = r.TryGetProperty("html_url", out var hu) && hu.ValueKind == JsonValueKind.String ? hu.GetString() ?? "" : "";
        DateTime? published = null;
        if (r.TryGetProperty("published_at", out var pa) && pa.ValueKind == JsonValueKind.String && DateTimeOffset.TryParse(pa.GetString(), out var dto))
            published = dto.LocalDateTime;
        var notes = r.TryGetProperty("body", out var bd) && bd.ValueKind == JsonValueKind.String ? bd.GetString() : null;

        string? exeUrl = null, shaUrl = null;
        long exeSize = 0;
        if (r.TryGetProperty("assets", out var assets) && assets.ValueKind == JsonValueKind.Array)
        {
            foreach (var a in assets.EnumerateArray())
            {
                if (!a.TryGetProperty("name", out var an) || an.ValueKind != JsonValueKind.String) continue;
                var file = an.GetString() ?? "";
                var dl = a.TryGetProperty("browser_download_url", out var u) && u.ValueKind == JsonValueKind.String ? u.GetString() : null;
                if (file.Equals("Warden.exe", StringComparison.OrdinalIgnoreCase))
                {
                    exeUrl = dl;
                    if (a.TryGetProperty("size", out var sz) && sz.TryGetInt64(out var s)) exeSize = s;
                }
                else if (file.Equals("Warden.exe.sha256", StringComparison.OrdinalIgnoreCase))
                {
                    shaUrl = dl;
                }
            }
        }
        return new WardenRelease(version, tag, name, url, published, exeUrl, exeSize, shaUrl, notes);
    }

    public static string? ParseSha256(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var m = ShaRx().Match(text);
        return m.Success ? m.Value.ToLowerInvariant() : null;
    }

    public static bool IsAllowedDownloadUrl(string? url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
        if (!uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase)) return false;
        var host = uri.Host.ToLowerInvariant();
        return host is "github.com" or "api.github.com"
            || host.EndsWith(".github.com", StringComparison.Ordinal)
            || host.EndsWith(".githubusercontent.com", StringComparison.Ordinal);
    }

    public static bool CanSelfReplace(string? processPath) =>
        OperatingSystem.IsWindows()
        && !string.IsNullOrWhiteSpace(processPath)
        && Path.GetFileName(processPath).Equals("Warden.exe", StringComparison.OrdinalIgnoreCase)
        && File.Exists(processPath);

    /// <summary>Checks minimum size, MZ header and SHA-256 hash. Returns lowercase SHA-256 on success.</summary>
    public static string VerifyDownloadedExe(string filePath, string? expectedSha256, long minBytes = 1024 * 1024)
    {
        var expected = ParseSha256(expectedSha256);
        if (expected is null) throw new WardenException("wuBadHash", "Missing or invalid expected SHA-256 hash.");
        var fi = new FileInfo(filePath);
        if (!fi.Exists || fi.Length < minBytes) throw new WardenException("wuBadHash", $"Downloaded file is too small ({(fi.Exists ? fi.Length : 0)} bytes).");
        using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        var b0 = fs.ReadByte();
        var b1 = fs.ReadByte();
        if (b0 != 'M' || b1 != 'Z') throw new WardenException("wuBadHash", "Downloaded file is not a valid Windows executable.");
        fs.Position = 0;
        var actual = Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(actual), Encoding.ASCII.GetBytes(expected)))
            throw new WardenException("wuBadHash", $"SHA-256 mismatch (expected {expected[..12]}…, got {actual[..12]}…).");
        return actual;
    }

    private static string QuoteCmd(string arg) =>
        arg.Contains(' ') || arg.Contains('\t') || arg.Contains('"') ? "\"" + arg.Replace("\"", "\\\"") + "\"" : arg;

    /// <summary>Builds a Windows batch script that waits for PID to exit, swaps Warden.exe with rollback, restarts it and deletes itself.</summary>
    public static string BuildSwapScript(int pid, string targetExe, string newExe, string bakExe, IReadOnlyList<string> restartArgs)
    {
        var args = new List<string>(restartArgs);
        if (!args.Any(a => a.Equals("--no-browser", StringComparison.OrdinalIgnoreCase)))
            args.Add("--no-browser");
        var argLine = string.Join(' ', args.Select(QuoteCmd));
        var workDir = Path.GetDirectoryName(targetExe) ?? ".";
        var sb = new StringBuilder();
        sb.Append("@echo off\r\n");
        sb.Append("chcp 65001 >nul\r\n");
        sb.Append("set \"TARGET=").Append(targetExe).Append("\"\r\n");
        sb.Append("set \"NEWEXE=").Append(newExe).Append("\"\r\n");
        sb.Append("set \"BAKEXE=").Append(bakExe).Append("\"\r\n");
        sb.Append("set /a TRIES=0\r\n");
        sb.Append(":waitpid\r\n");
        sb.Append("tasklist /FI \"PID eq ").Append(pid).Append("\" /FO CSV /NH 2>nul | findstr /C:\"\\\"").Append(pid).Append("\\\"\" >nul\r\n");
        sb.Append("if %errorlevel%==0 (\r\n");
        sb.Append("  set /a TRIES+=1\r\n");
        sb.Append("  if %TRIES% lss 120 (\r\n");
        sb.Append("    ping -n 1 -w 500 127.0.0.1 >nul\r\n");
        sb.Append("    goto waitpid\r\n");
        sb.Append("  )\r\n");
        sb.Append(")\r\n");
        sb.Append("if not exist \"%NEWEXE%\" goto launch\r\n");
        sb.Append("set /a SWAPS=0\r\n");
        sb.Append(":swap\r\n");
        sb.Append("if exist \"%BAKEXE%\" del /f /q \"%BAKEXE%\" >nul 2>&1\r\n");
        sb.Append("move /y \"%TARGET%\" \"%BAKEXE%\" >nul 2>&1\r\n");
        sb.Append("if errorlevel 1 (\r\n");
        sb.Append("  set /a SWAPS+=1\r\n");
        sb.Append("  if %SWAPS% lss 30 (\r\n");
        sb.Append("    ping -n 1 -w 500 127.0.0.1 >nul\r\n");
        sb.Append("    goto swap\r\n");
        sb.Append("  )\r\n");
        sb.Append("  goto launch\r\n");
        sb.Append(")\r\n");
        sb.Append("move /y \"%NEWEXE%\" \"%TARGET%\" >nul 2>&1\r\n");
        sb.Append("if errorlevel 1 (\r\n");
        sb.Append("  move /y \"%BAKEXE%\" \"%TARGET%\" >nul 2>&1\r\n");
        sb.Append(")\r\n");
        sb.Append(":launch\r\n");
        sb.Append("start \"\" /d \"").Append(workDir).Append("\" \"%TARGET%\"").Append(argLine.Length > 0 ? " " + argLine : "").Append("\r\n");
        sb.Append("(goto) 2>nul & del /f /q \"%~f0\"\r\n");
        return sb.ToString();
    }

    public static void CleanupOldFiles(string? processPath)
    {
        if (string.IsNullOrWhiteSpace(processPath)) return;
        foreach (var suffix in new[] { ".bak", ".new" })
        {
            var f = processPath + suffix;
            try { if (File.Exists(f)) File.Delete(f); } catch { }
        }
    }
}

/// <summary>Checks GitHub for new Warden releases, downloads and verifies Warden.exe, and launches the swap script.</summary>
public sealed class SelfUpdater
{
    private sealed class CacheModel
    {
        public DateTime Checked { get; set; }
        public WardenRelease? Latest { get; set; }
    }

    private readonly object _lock = new();
    private readonly string _cachePath;
    private readonly string _current;
    private readonly WardenLog _log;
    private readonly HttpClient _http;
    private readonly string? _processPath;
    private readonly bool _allowAnyHost;
    private readonly long _minExeBytes;

    private WardenRelease? _latest;
    private DateTime? _checked;
    private DateTime _lastAutoAttempt = DateTime.MinValue;
    private string _phase = "idle";
    private double? _progress;
    private string? _error;

    public SelfUpdater(
        string stateDir,
        string currentVersion,
        WardenLog log,
        HttpClient? http = null,
        string? processPath = null,
        bool allowAnyHost = false,
        long minExeBytes = 1024 * 1024)
    {
        _cachePath = Path.Combine(stateDir, "warden-update.json");
        _current = string.IsNullOrWhiteSpace(currentVersion) ? "0.0.0" : currentVersion;
        _log = log;
        _http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
        _processPath = processPath ?? Environment.ProcessPath;
        _allowAnyHost = allowAnyHost;
        _minExeBytes = minExeBytes;
        LoadCache();
    }

    public bool CanApply => SelfUpdate.CanSelfReplace(_processPath);

    public bool Busy
    {
        get
        {
            lock (_lock) return _phase is "checking" or "downloading" or "verifying" or "restarting";
        }
    }

    public WardenUpdateState Snapshot()
    {
        lock (_lock)
        {
            var avail = _latest != null && SelfUpdate.IsNewer(_latest.Version, _current);
            var busy = _phase is "checking" or "downloading" or "verifying" or "restarting";
            return new WardenUpdateState(_current, _latest, _checked, avail, CanApply, busy, _phase, _progress, _error);
        }
    }

    private void LoadCache()
    {
        try
        {
            if (!File.Exists(_cachePath)) return;
            var c = JsonSerializer.Deserialize<CacheModel>(File.ReadAllText(_cachePath));
            if (c is null) return;
            _checked = c.Checked == default ? null : c.Checked;
            _latest = c.Latest;
        }
        catch { }
    }

    private void SaveCache()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_cachePath)!);
            var tmp = _cachePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(new CacheModel { Checked = _checked ?? DateTime.Now, Latest = _latest }), new UTF8Encoding(false));
            File.Move(tmp, _cachePath, true);
        }
        catch { }
    }

    public async Task<WardenUpdateState> CheckAsync(CancellationToken ct = default, bool force = false)
    {
        lock (_lock)
        {
            if (_phase is "downloading" or "verifying" or "restarting") return SnapshotUnlocked();
            if (!force)
            {
                if (_checked != null && (DateTime.Now - _checked.Value).TotalHours < 6) return SnapshotUnlocked();
                if (_lastAutoAttempt != DateTime.MinValue && (DateTime.Now - _lastAutoAttempt).TotalMinutes < 30) return SnapshotUnlocked();
            }
            _lastAutoAttempt = DateTime.Now;
            _phase = "checking";
            _error = null;
        }

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, SelfUpdate.LatestApiUrl);
            req.Headers.Accept.ParseAdd("application/vnd.github+json");
            req.Headers.UserAgent.ParseAdd("Warden/" + _current);
            using var res = await _http.SendAsync(req, ct);
            res.EnsureSuccessStatusCode();
            var json = await res.Content.ReadAsStringAsync(ct);
            var rel = SelfUpdate.ParseRelease(json);
            lock (_lock)
            {
                _latest = rel;
                _checked = DateTime.Now;
                _phase = "idle";
                _error = null;
            }
            SaveCache();
            return Snapshot();
        }
        catch (Exception ex)
        {
            lock (_lock)
            {
                _phase = "idle";
                if (force) _error = ex.Message;
            }
            if (force) throw new WardenException("wuFailed", ex.Message);
            return Snapshot();
        }
    }

    public async Task<(string TargetExe, string NewExe, string BakExe, string Version)> DownloadAndPrepareAsync(CancellationToken ct = default)
    {
        if (!CanApply || string.IsNullOrWhiteSpace(_processPath))
            throw new WardenException("wuNotExe", "Self-update is only available when running Warden.exe on Windows.");

        WardenRelease? rel;
        lock (_lock)
        {
            rel = _latest;
            if (rel is null || !SelfUpdate.IsNewer(rel.Version, _current))
                throw new WardenException("wuNoAsset", "No newer release is available.");
            if (string.IsNullOrWhiteSpace(rel.ExeUrl) || string.IsNullOrWhiteSpace(rel.Sha256Url))
                throw new WardenException("wuNoAsset", "Release does not contain Warden.exe and Warden.exe.sha256.");
            if (!_allowAnyHost && (!SelfUpdate.IsAllowedDownloadUrl(rel.ExeUrl) || !SelfUpdate.IsAllowedDownloadUrl(rel.Sha256Url)))
                throw new WardenException("wuFailed", "Download URL host is not allowed.");
            _phase = "downloading";
            _progress = 0;
            _error = null;
        }

        var targetExe = _processPath;
        var newExe = targetExe + ".new";
        var bakExe = targetExe + ".bak";
        try
        {
            // 1. Download expected SHA-256
            using var shaReq = new HttpRequestMessage(HttpMethod.Get, rel.Sha256Url);
            shaReq.Headers.UserAgent.ParseAdd("Warden/" + _current);
            using var shaRes = await _http.SendAsync(shaReq, ct);
            shaRes.EnsureSuccessStatusCode();
            var expectedHash = SelfUpdate.ParseSha256(await shaRes.Content.ReadAsStringAsync(ct))
                ?? throw new WardenException("wuBadHash", "Could not read SHA-256 checksum from release.");

            // 2. Stream Warden.exe into Warden.exe.new
            using var exeReq = new HttpRequestMessage(HttpMethod.Get, rel.ExeUrl);
            exeReq.Headers.UserAgent.ParseAdd("Warden/" + _current);
            using var exeRes = await _http.SendAsync(exeReq, HttpCompletionOption.ResponseHeadersRead, ct);
            exeRes.EnsureSuccessStatusCode();
            var total = exeRes.Content.Headers.ContentLength ?? rel.ExeSize;
            long done = 0;
            await using (var src = await exeRes.Content.ReadAsStreamAsync(ct))
            await using (var dst = new FileStream(newExe, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                var buf = new byte[81920];
                int n;
                while ((n = await src.ReadAsync(buf, ct)) > 0)
                {
                    await dst.WriteAsync(buf.AsMemory(0, n), ct);
                    done += n;
                    if (total > 0)
                    {
                        var pct = Math.Min(95.0, Math.Round(done * 95.0 / total, 1));
                        lock (_lock) _progress = pct;
                    }
                }
            }

            // 3. Verify MZ header, size and SHA-256
            lock (_lock) { _phase = "verifying"; _progress = 98; }
            var hash = SelfUpdate.VerifyDownloadedExe(newExe, expectedHash, _minExeBytes);
            _log.Ok($"Downloaded and verified Warden v{rel.Version} (SHA-256 {hash[..12]}…).");
            return (targetExe, newExe, bakExe, rel.Version);
        }
        catch (Exception ex)
        {
            try { if (File.Exists(newExe)) File.Delete(newExe); } catch { }
            lock (_lock) { _phase = "error"; _progress = null; _error = ex.Message; }
            throw;
        }
    }

    public string LaunchSwapScript(int pid, string targetExe, string newExe, string bakExe, IReadOnlyList<string> restartArgs)
    {
        lock (_lock) { _phase = "restarting"; _progress = 100; _error = null; }
        var scriptPath = Path.Combine(Path.GetTempPath(), $"warden-update-{pid}.cmd");
        var script = SelfUpdate.BuildSwapScript(pid, targetExe, newExe, bakExe, restartArgs);
        File.WriteAllText(scriptPath, script, new UTF8Encoding(false));
        var psi = new ProcessStartInfo("cmd.exe", $"/c \"{scriptPath}\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetTempPath(),
        };
        Process.Start(psi);
        return scriptPath;
    }

    public void Fail(string message)
    {
        lock (_lock)
        {
            _phase = "error";
            _progress = null;
            _error = message;
        }
    }

    private WardenUpdateState SnapshotUnlocked()
    {
        var avail = _latest != null && SelfUpdate.IsNewer(_latest.Version, _current);
        var busy = _phase is "checking" or "downloading" or "verifying" or "restarting";
        return new WardenUpdateState(_current, _latest, _checked, avail, CanApply, busy, _phase, _progress, _error);
    }
}
