using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Warden.Core.Jobs;
using Warden.Core.Server;

namespace Warden.Core.Dev;

/// <summary>DayZ Tools settings.ini: the work drive (folder + letter), the game folder and "mount on start".</summary>
public sealed record ToolsSettings(string? WorkDir, string Letter, string? GameDir, bool AutoMount);

/// <summary>
/// The modder's work drive (P:) as DayZ Tools sees it: DayZ Tools\settings.ini, mounting through WorkDrive.exe
/// (no admin rights needed) and the vanilla game data that WorkDrive /ExtractGameData unpacks onto it.
/// Warden never deletes anything here; it only mounts, writes settings.ini values and starts the extraction.
/// </summary>
public static partial class WorkDrive
{
    public static string IniPath(string toolsDir) => Path.Combine(toolsDir, "settings.ini");
    public static string Exe(string toolsDir) => Path.Combine(toolsDir, "Bin", "WorkDrive", "WorkDrive.exe");

    // ------------------------------------------------------------ settings.ini

    public static ToolsSettings Read(string toolsDir)
    {
        var ini = Ini.Load(IniPath(toolsDir));
        var letter = (ini.Get("ProjectDrive", "Letter") ?? "P").Trim().TrimEnd(':');
        if (letter.Length != 1 || !char.IsLetter(letter[0])) letter = "P";
        return new ToolsSettings(Blank(ini.Get("ProjectDrive", "path")), letter.ToUpperInvariant(), Blank(ini.Get("Game", "path")), ini.Get("Tools", "Mount")?.Trim() == "1");
    }

    private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    /// <summary>Writes only the given values; every other line of settings.ini stays as it is.</summary>
    public static void Write(string toolsDir, string? workDir = null, string? letter = null, string? gameDir = null, bool? autoMount = null)
    {
        var path = IniPath(toolsDir);
        // the first time Warden touches DayZ Tools' file, it keeps the original next to it
        try { if (File.Exists(path) && !File.Exists(path + ".warden-backup")) File.Copy(path, path + ".warden-backup"); } catch { }
        var ini = Ini.Load(path);
        if (workDir != null) { ini.Set("ProjectDrive", "user", "0"); ini.Set("ProjectDrive", "path", workDir); }
        if (letter != null) ini.Set("ProjectDrive", "Letter", letter.TrimEnd(':').ToUpperInvariant());
        if (gameDir != null) { ini.Set("Game", "user", "0"); ini.Set("Game", "path", gameDir); }
        if (autoMount != null) ini.Set("Tools", "Mount", autoMount.Value ? "1" : "0");
        ini.Save(path);
    }

    // ------------------------------------------------------------ state of the drive

    /// <summary>Where the drive letter points to now (null = not mounted). For a non-subst drive: the drive root.</summary>
    public static string? MountedTo(string letter)
    {
        var root = letter + ":\\";
        if (!OperatingSystem.IsWindows()) return null;
        try
        {
            var sb = new StringBuilder(1024);
            if (QueryDosDevice(letter + ":", sb, sb.Capacity) == 0) return null;
            var t = sb.ToString();
            if (t.StartsWith(@"\??\")) return t[4..].TrimEnd('\\');
            return Directory.Exists(root) ? root : null;   // a real disk or a network drive
        }
        catch { return Directory.Exists(root) ? root : null; }
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint QueryDosDevice(string lpDeviceName, StringBuilder lpTargetPath, int ucchMax);

    public static bool SamePath(string? a, string? b) =>
        a != null && b != null && string.Equals(Path.GetFullPath(a).TrimEnd('\\', '/'), Path.GetFullPath(b).TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Vanilla data on the work drive. WorkDrive leaves a marker per unpacked PBO next to its folder
    /// (scripts.txt, bin.txt, DZ\dz.txt... with "prefix=", "version="), so those tell what is there and when it was unpacked.
    /// Newer WorkDrive versions put the marker of the scripts in DZ\scripts.txt, so the newest of the two counts.
    /// Partial = some of it is there (for example DZ without scripts after an interrupted run).
    /// </summary>
    public sealed record DataInfo(bool Has, DateTime? At, DateTime? GameAt, bool Outdated, bool Partial = false);

    public static DataInfo Data(string? workDir, string? clientDir)
    {
        if (workDir is null || !Directory.Exists(workDir)) return new(false, null, null, false);
        static DateTime? Marker(string dir, string name)
        {
            var f = Path.Combine(dir, name);
            return File.Exists(f) ? File.GetLastWriteTime(f) : null;
        }
        var scriptsMarker = new[] { Path.Combine(workDir, "scripts.txt"), Path.Combine(workDir, "DZ", "scripts.txt") }
            .Where(File.Exists).OrderByDescending(File.GetLastWriteTime).FirstOrDefault();
        DateTime? scripts = scriptsMarker != null ? File.GetLastWriteTime(scriptsMarker) : null;
        var dz = Marker(Path.Combine(workDir, "DZ"), "dz.txt") ?? Marker(Path.Combine(workDir, "DZ"), "data.txt");
        // older unpacks (or other tools) without markers: the folders themselves
        var scriptsDir = Directory.Exists(Path.Combine(workDir, "scripts", "3_Game")) || Directory.Exists(Path.Combine(workDir, "scripts", "3_game"));
        var dzDir = Directory.Exists(Path.Combine(workDir, "DZ"));
        var hasScripts = scripts != null || scriptsDir;
        var has = hasScripts && (dz != null || dzDir);
        var partial = !has && (hasScripts || dzDir);
        DateTime? at = scripts ?? dz;
        if (at is null && scriptsDir) try { at = Directory.GetLastWriteTime(Path.Combine(workDir, "scripts")); } catch { }
        DateTime? gameAt = null;
        string? gameVersion = null;
        if (clientDir != null)
        {
            var pbo = Path.Combine(clientDir, "dta", "scripts.pbo");
            if (File.Exists(pbo)) { gameAt = File.GetLastWriteTime(pbo); gameVersion = PboVersion(pbo); }
        }
        // a few minutes of slack: the extraction itself writes files right after the game update
        var outdated = has && at != null && gameAt != null && gameAt > at.Value.AddMinutes(5);
        // the same version on both sides: Steam only touched the file, there is nothing to unpack
        if (outdated && scriptsMarker != null && gameVersion != null && MarkerVersion(scriptsMarker) == gameVersion) outdated = false;
        return new(has, at, gameAt, outdated, partial);
    }

    private static string? MarkerVersion(string file)
    {
        try { return Blank(File.ReadLines(file).FirstOrDefault(l => l.StartsWith("version=", StringComparison.OrdinalIgnoreCase))?["version=".Length..]); }
        catch { return null; }
    }

    /// <summary>"version" from the properties at the start of a PBO (null = none or not readable).</summary>
    public static string? PboVersion(string pbo)
    {
        try
        {
            using var fs = new FileStream(pbo, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var buf = new byte[1024];
            var n = fs.ReadAtLeast(buf, buf.Length, throwOnEndOfStream: false);
            // an empty name, "sreV" and 16 more bytes, then key\0value\0 pairs up to an empty key
            if (n < 21 || buf[0] != 0 || Encoding.ASCII.GetString(buf, 1, 4) != "sreV") return null;
            var parts = Encoding.UTF8.GetString(buf, 21, n - 21).Split('\0');
            for (var i = 0; i + 1 < parts.Length && parts[i].Length > 0; i += 2)
                if (parts[i].Equals("version", StringComparison.OrdinalIgnoreCase)) return Blank(parts[i + 1]);
        }
        catch { }
        return null;
    }

    /// <summary>PBOs WorkDrive unpacks from the game (dta, Addons and the map folders, not Workshop mods): for the progress bar.</summary>
    public static int GamePbos(string? clientDir)
    {
        if (clientDir is null || !Directory.Exists(clientDir)) return 0;
        try
        {
            return Directory.EnumerateFiles(clientDir, "*.pbo", SearchOption.AllDirectories)
                .Count(f => !f.Contains("!Workshop", StringComparison.OrdinalIgnoreCase) && !Path.GetRelativePath(clientDir, f).StartsWith('@'));
        }
        catch { return 0; }
    }

    // ------------------------------------------------------------ actions (jobs)

    private static string Tools(ServerContext ctx) =>
        SteamLocator.DayZToolsDir(ctx) ?? throw new WardenException("dayzToolsMissing", "DayZ Tools not found.");

    private static string NeedExe(string toolsDir)
    {
        var exe = Exe(toolsDir);
        if (!File.Exists(exe)) throw new WardenException("dayzToolsMissing", "Not found: " + exe);
        return exe;
    }

    /// <summary>Saves the folder/letter in settings.ini (so DayZ Tools uses the same drive) and mounts it.</summary>
    public static async Task MountAsync(Job job, ServerContext ctx, string folder, string letter)
    {
        var tools = Tools(ctx);
        letter = letter.TrimEnd(':').ToUpperInvariant();
        if (letter.Length != 1 || !char.IsLetter(letter[0])) throw new WardenException("badValue", "Drive letter: " + letter);
        folder = Path.GetFullPath(folder.Trim());
        var now = MountedTo(letter);
        if (now != null && !SamePath(now, folder))
            throw new WardenException("driveBusy", $"{letter}: is already used by {now}. Unmount it first or pick another letter.");
        Directory.CreateDirectory(folder);
        var client = SteamLocator.ClientDir(ctx);
        try
        {
            Write(tools, workDir: folder, letter: letter, gameDir: Read(tools).GameDir is null ? client : null);
            job.Log($"settings.ini: work drive {letter}: = {folder}");
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
        {
            job.Log("WARNING: could not write DayZ Tools settings.ini (" + ex.Message + "). The drive is mounted, but DayZ Tools won't remember it.");
        }
        ctx.Update(p => p.Dev.KeepWorkDrive = true);
        if (now != null) { job.Log($"{letter}: is already mounted from {folder}."); return; }
        await SubstAsync(job, letter + ":", folder);
        if (MountedTo(letter) is null) await RunWorkDrive(job, tools, new[] { "/y", "/Silent", "/nowarnings", "/mount", letter + ":", folder });
        if (MountedTo(letter) is null) throw new WardenException("mountFailed", $"{letter}: did not appear. See the job log.");
        ctx.Log.Ok($"Work drive {letter}: mounted from {folder}.");
    }

    /// <summary>
    /// WorkDrive.exe mounts with subst too, but it also starts an elevated copy of itself, so Windows asks for
    /// permission (UAC) after every reboot. Plain subst needs no rights; WorkDrive stays as the fallback.
    /// </summary>
    private static async Task SubstAsync(Job job, string drive, string arg)
    {
        if (!OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess) return;
        try { await job.RunProcessAsync(Path.Combine(Environment.SystemDirectory, "subst.exe"), new[] { drive, arg }); }
        catch (Exception ex) when (ex is not OperationCanceledException) { job.Log("subst: " + ex.Message); }
    }

    public static async Task UnmountAsync(Job job, ServerContext ctx)
    {
        var tools = Tools(ctx);
        var s = Read(tools);
        var now = MountedTo(s.Letter);
        if (now is null) { job.Log($"{s.Letter}: is not mounted."); return; }
        if (s.WorkDir != null && !SamePath(now, s.WorkDir))
            throw new WardenException("driveNotOurs", $"{s.Letter}: points to {now}, not to the work drive folder. Warden leaves it alone.");
        await SubstAsync(job, s.Letter + ":", "/D");
        if (MountedTo(s.Letter) != null) await RunWorkDrive(job, tools, new[] { "/y", "/Silent", "/nowarnings", "/dismount", s.Letter + ":" });
        ctx.Update(p => p.Dev.KeepWorkDrive = false);
        ctx.Log.Info($"Work drive {s.Letter}: unmounted.");
    }

    /// <summary>WorkDrive /ExtractGameData: unpacks the vanilla PBOs onto the work drive (only what changed after the first run).</summary>
    public static async Task ExtractAsync(Job job, ServerContext ctx)
    {
        var tools = Tools(ctx);
        var s = Read(tools);
        if (s.WorkDir is null) throw new WardenException("noWorkDrive", "Set up the work drive first.");
        var client = SteamLocator.ClientDir(ctx) ?? throw new WardenException("clientMissing", "DayZ (the game) not found.");
        if (s.GameDir is null || !Directory.Exists(s.GameDir))
        {
            try { Write(tools, gameDir: client); job.Log("settings.ini: game folder = " + client); }
            catch (Exception ex) { job.Log("WARNING: could not write DayZ Tools settings.ini: " + ex.Message); }
        }
        if (MountedTo(s.Letter) is null) await MountAsync(job, ctx, s.WorkDir, s.Letter);
        job.Log("Unpacking the game data to " + s.WorkDir + ". The first time takes 20-40 minutes and tens of GB.");
        job.Step = "extract";
        await RunWorkDrive(job, tools, new[] { "/y", "/Silent", "/nowarnings", "/ExtractGameData" }, GamePbos(client));
        var d = Data(s.WorkDir, client);
        if (!d.Has) throw new WardenException("extractFailed", "The game data did not appear on the work drive. See the job log.");
        ctx.Log.Ok("Game data unpacked to the work drive.");
    }

    [GeneratedRegex(@"^\S+ \S+ \d+ \[(\w+)\] \[[^\]]+\]: (.*)$")] private static partial Regex LogLineRx();

    /// <summary>WorkDrive logs a [WARN] line just to say that it got /nowarnings, on every run: not a problem to report.</summary>
    public static bool IsNotice(string line) => line.Contains("Warnings disabled, every operation", StringComparison.OrdinalIgnoreCase);

    /// <summary>WorkDrive writes to its own log file (Bin\Logs\WorkDrive.*.rpt), so the job follows that file while it runs.</summary>
    [GeneratedRegex(@"Unpack .* \[OK\]|is up to date", RegexOptions.IgnoreCase)] private static partial Regex DoneRx();

    private static async Task RunWorkDrive(Job job, string tools, string[] args, int total = 0)
    {
        var done = 0;
        var exe = NeedExe(tools);
        var logs = Path.Combine(tools, "Bin", "Logs");
        var before = DateTime.Now.AddSeconds(-2);
        var seen = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        void Follow()
        {
            if (!Directory.Exists(logs)) return;
            foreach (var f in new DirectoryInfo(logs).GetFiles("WorkDrive.*.rpt").Where(f => f.LastWriteTime >= before))
            {
                try
                {
                    var from = seen.GetValueOrDefault(f.FullName, -1);
                    using var fs = new FileStream(f.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    if (from < 0) from = f.CreationTime >= before ? 0 : Math.Max(0, fs.Length - 64 * 1024);
                    if (fs.Length <= from) { seen[f.FullName] = from; continue; }
                    fs.Seek(from, SeekOrigin.Begin);
                    var text = new StreamReader(fs).ReadToEnd();
                    var cut = text.LastIndexOf('\n');
                    if (cut < 0) continue;
                    seen[f.FullName] = from + Encoding.UTF8.GetByteCount(text[..(cut + 1)]);
                    foreach (var raw in text[..cut].Split('\n'))
                    {
                        var m = LogLineRx().Match(raw.TrimEnd('\r'));
                        if (!m.Success || m.Groups[2].Value.StartsWith("=====") || raw.Contains("LibCommon.Logger")) continue;
                        job.Log((m.Groups[1].Value is "ERROR" or "WARN" ? m.Groups[1].Value + ": " : "") + m.Groups[2].Value);
                        if (total > 0 && DoneRx().IsMatch(m.Groups[2].Value)) job.Progress = Math.Min(99, Math.Round(100.0 * ++done / total, 1));
                    }
                }
                catch { }
            }
        }
        var run = job.RunProcessAsync(exe, args, Path.GetDirectoryName(exe));
        while (!run.IsCompleted) { Follow(); await Task.WhenAny(run, Task.Delay(1500)); }
        // the extraction finishes some work in child processes after the main one exits
        for (var i = 0; i < 4; i++) { await Task.Delay(1000); Follow(); }
        var code = await run;
        if (code != 0) job.Log($"WorkDrive exit code {code}.");
        if (total > 0) job.Progress = 100;
    }

    // ------------------------------------------------------------ tiny ini editor that keeps the file as it is

    private sealed class Ini
    {
        private readonly List<string> _lines;
        private Ini(List<string> lines) { _lines = lines; }
        public static Ini Load(string path) => new(File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>());

        private (int Start, int End) Section(string name)
        {
            var start = -1;
            for (var i = 0; i < _lines.Count; i++)
            {
                var t = _lines[i].Trim();
                if (t.StartsWith('[') && t.EndsWith(']'))
                {
                    if (start >= 0) return (start, i);
                    if (string.Equals(t[1..^1].Trim(), name, StringComparison.OrdinalIgnoreCase)) start = i;
                }
            }
            return start >= 0 ? (start, _lines.Count) : (-1, -1);
        }

        private int Find(string section, string key, out (int Start, int End) sec)
        {
            sec = Section(section);
            if (sec.Start < 0) return -1;
            for (var i = sec.Start + 1; i < sec.End; i++)
            {
                var eq = _lines[i].IndexOf('=');
                if (eq > 0 && string.Equals(_lines[i][..eq].Trim(), key, StringComparison.OrdinalIgnoreCase)) return i;
            }
            return -1;
        }

        public string? Get(string section, string key)
        {
            var i = Find(section, key, out _);
            return i < 0 ? null : _lines[i][(_lines[i].IndexOf('=') + 1)..].Trim();
        }

        public void Set(string section, string key, string value)
        {
            var i = Find(section, key, out var sec);
            if (i >= 0) { var eq = _lines[i].IndexOf('='); _lines[i] = _lines[i][..eq].TrimEnd() + "=" + value; return; }
            if (sec.Start < 0)
            {
                if (_lines.Count > 0 && _lines[^1].Trim().Length > 0) _lines.Add("");
                _lines.Add($"[{section}]"); _lines.Add($"{key}={value}");
                return;
            }
            var at = sec.End;
            while (at > sec.Start + 1 && _lines[at - 1].Trim().Length == 0) at--;
            _lines.Insert(at, $"{key}={value}");
        }

        public void Save(string path)
        {
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, string.Join("\r\n", _lines) + "\r\n", new UTF8Encoding(false));
            File.Move(tmp, path, true);
        }
    }
}
