using System.Diagnostics;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Dev;

/// <summary>Modder tools: signing keys, PBO build via AddonBuilder, file-patching links, client launch.</summary>
public static class DevTools
{
    private static string Tool(ServerContext ctx, params string[] rel)
    {
        var dir = SteamLocator.DayZToolsDir(ctx) ?? throw new WardenException("dayzToolsMissing", "DayZ Tools not found. Install it from Steam or set its folder.");
        var p = Path.Combine(new[] { dir }.Concat(rel).ToArray());
        if (!File.Exists(p)) throw new WardenException("dayzToolsMissing", "Not found: " + p);
        return p;
    }

    public static string PrivateKey(ServerContext ctx) => Path.Combine(ctx.SigningKeysDir, ctx.Profile.Dev.KeyName + ".biprivatekey");
    public static string PublicKey(ServerContext ctx) => Path.Combine(ctx.SigningKeysDir, ctx.Profile.Dev.KeyName + ".bikey");

    public static async Task CreateKeysAsync(Job job, ServerContext ctx)
    {
        if (File.Exists(PrivateKey(ctx))) { job.Log("Key already exists: " + PrivateKey(ctx)); return; }
        Directory.CreateDirectory(ctx.SigningKeysDir);
        await job.RunProcessAsync(Tool(ctx, "Bin", "DsUtils", "DSCreateKey.exe"), new[] { ctx.Profile.Dev.KeyName }, ctx.SigningKeysDir);
        if (!File.Exists(PrivateKey(ctx))) throw new WardenException("keyFailed", "Key creation failed.");
        ctx.Log.Ok($"Created {ctx.Profile.Dev.KeyName}.biprivatekey (keep it private!) and .bikey in {ctx.SigningKeysDir}");
    }

    public static string ResolveBuildSource(ServerContext ctx, ModEntry m, string toolsDir, Action<string> log, out string? tempDirToClean)
    {
        tempDirToClean = null;
        var prefix = m.Name.TrimStart('@');
        var src = Path.GetFullPath((m.Source ?? "").TrimEnd('\\', '/'));
        if (string.Equals(Path.GetFileName(src), prefix, StringComparison.OrdinalIgnoreCase))
            return src;

        // AddonBuilder names the PBO after the source folder's basename, so link under <prefix> if they differ.
        var workDir = WorkDrive.Read(toolsDir).WorkDir;
        if (workDir != null && Directory.Exists(workDir))
        {
            if (!DevSetup.OnDrive(workDir, m)) DevSetup.LinkProjects(ctx, log);
            if (DevSetup.OnDrive(workDir, m)) return Path.Combine(workDir, prefix);
        }

        var tempRoot = Path.Combine(Path.GetTempPath(), "warden-build-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(tempRoot);
        var junction = Path.Combine(tempRoot, prefix);
        MakeLink(junction, src, log);
        tempDirToClean = tempRoot;
        return junction;
    }

    public static string[] BuildAddonArgs(string buildSrc, string addons, string toolsDir, string prefix, string privateKey, bool clear)
    {
        // Note: do NOT pass -exclude=... — AddonBuilder.exe has an inverted IsNullOrWhiteSpace(ExcludeFile) check
        // that leaves ExcludeListFilename null and crashes when -exclude is supplied, while omitting it uses PboUtils\exclude.lst.
        // -clear sends %TEMP%\<prefix> to the Recycle Bin on every build, even an empty one: only when Warden could not clear it itself.
        var args = new List<string>
        {
            buildSrc,
            addons,
            "-packonly",
            "-toolsDirectory=" + toolsDir,
            "-prefix=" + prefix,
            "-sign=" + privateKey,
        };
        if (clear) args.Insert(2, "-clear");
        return args.ToArray();
    }

    /// <summary>
    /// Deletes the copy of the mod that AddonBuilder left in %TEMP%\&lt;prefix&gt;, so old files do not get into the new PBO.
    /// True when nothing is left. A link is left alone: it could lead to the mod source.
    /// </summary>
    public static bool ClearBuilderTemp(string tempRoot, string prefix)
    {
        if (string.IsNullOrWhiteSpace(prefix) || prefix.IndexOfAny(new[] { '/', '\\', ':' }) >= 0 || prefix.Trim('.', ' ') == "") return false;
        var dir = new DirectoryInfo(Path.Combine(tempRoot, prefix));
        if (!dir.Exists) return true;
        if (dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) return false;
        try { DeleteTree(dir); return true; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    // Links are removed, never followed
    private static void DeleteTree(DirectoryInfo dir)
    {
        foreach (var d in dir.GetDirectories())
        {
            if (d.Attributes.HasFlag(FileAttributes.ReparsePoint)) d.Delete();
            else DeleteTree(d);
        }
        foreach (var f in dir.GetFiles())
        {
            if (f.IsReadOnly) f.IsReadOnly = false;
            f.Delete();
        }
        dir.Delete();
    }

    public static async Task BuildAsync(Job job, ServerContext ctx, IEnumerable<string>? names = null)
    {
        var mods = ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project).ToList();
        if (names != null) { var set = names.Select(n => "@" + n.TrimStart('@')).ToHashSet(StringComparer.OrdinalIgnoreCase); mods = mods.Where(m => set.Contains(m.Name)).ToList(); }
        else mods = mods.Where(m => m.Enabled).ToList();
        if (mods.Count == 0) throw new WardenException("noProjectMods", "No project mods to build.");
        if (!File.Exists(PrivateKey(ctx))) await CreateKeysAsync(job, ctx);
        var toolsDir = SteamLocator.DayZToolsDir(ctx) ?? throw new WardenException("dayzToolsMissing", "DayZ Tools not found. Install it from Steam or set its folder.");
        var ab = Tool(ctx, "Bin", "AddonBuilder", "AddonBuilder.exe");

        job.Total = mods.Count;
        foreach (var m in mods)
        {
            job.Index++;
            var prefix = m.Name.TrimStart('@');
            var src = m.Source ?? "";
            if (!File.Exists(Path.Combine(src, "config.cpp"))) throw new WardenException("noConfigCpp", "config.cpp not found in " + src);
            var issues = ModCheck.Check(ctx, m);
            foreach (var i in issues) job.Log($"{(i.Error ? "ERROR" : "WARNING")}: {m.Name}: {CheckText(i)}");
            if (issues.FirstOrDefault(i => i.Error) is { } bad) throw new WardenException("modCheckFailed", $"{m.Name}: {CheckText(bad)}");
            var modDir = ctx.ModDir(m.Name);
            var addons = Path.Combine(modDir, "addons");
            var modKeys = Path.Combine(modDir, "keys");
            Directory.CreateDirectory(addons); Directory.CreateDirectory(modKeys);
            foreach (var f in Directory.GetFiles(addons, prefix + ".pbo*")) File.Delete(f);

            job.Step = m.Name;   // the mod list shows "building" for it: its old PBO is already gone
            job.Log($"Building {m.Name} -> {addons}");
            string? tempDir = null;
            try
            {
                var buildSrc = ResolveBuildSource(ctx, m, toolsDir, job.Log, out tempDir);
                var args = BuildAddonArgs(buildSrc, addons, toolsDir, prefix, PrivateKey(ctx), clear: !ClearBuilderTemp(Path.GetTempPath(), prefix));
                await job.RunProcessAsync(ab, args);
            }
            finally
            {
                if (tempDir != null)
                {
                    try
                    {
                        var junc = Path.Combine(tempDir, prefix);
                        if (Directory.Exists(junc) && new DirectoryInfo(junc).Attributes.HasFlag(FileAttributes.ReparsePoint))
                            new DirectoryInfo(junc).Delete();
                        if (Directory.Exists(tempDir)) Directory.Delete(tempDir, false);
                    }
                    catch { }
                }
            }
            if (!File.Exists(Path.Combine(addons, prefix + ".pbo"))) throw new WardenException("buildFailed", $"Build failed: {prefix}.pbo was not created.");
            if (Directory.GetFiles(addons, prefix + ".pbo.*.bisign").Length == 0) job.Log("WARNING: the PBO is not signed!");

            var pub = PublicKey(ctx);
            File.Copy(pub, Path.Combine(modKeys, Path.GetFileName(pub)), true);
            Directory.CreateDirectory(ctx.KeysDir);
            File.Copy(pub, Path.Combine(ctx.KeysDir, Path.GetFileName(pub)), true);
            var modCpp = Path.Combine(modDir, "mod.cpp");
            if (!File.Exists(modCpp)) File.WriteAllText(modCpp, $"name = \"{prefix}\";\r\nauthor = \"\";\r\noverview = \"Built with Warden\";\r\n");
            ctx.Log.Ok("Built " + m.Name);
        }
    }

    /// <summary>
    /// File patching: with -filePatching the game reads loose files from &lt;game folder&gt;\&lt;prefix&gt;\...,
    /// so &lt;prefix&gt; is linked to the mod source. Edit a .c file, restart, no rebuild needed.
    /// </summary>
    public static void Link(ServerContext ctx, Action<string> log, bool serverOnly)
    {
        foreach (var m in ctx.Profile.Mods.Where(m => m.Kind == ModKind.Project && m.Enabled))
        {
            var prefix = m.Name.TrimStart('@');
            MakeLink(Path.Combine(ctx.ServerDir, prefix), m.Source!, log);
            if (serverOnly || m.ServerOnly) continue;
            var client = SteamLocator.ClientDir(ctx);
            if (client is null) { log("Client link skipped: DayZ client not found."); continue; }
            try { MakeLink(Path.Combine(client, prefix), m.Source!, log); }
            catch (Exception ex) { log("Client link skipped: " + ex.Message); }
        }
    }

    public static void MakeLink(string link, string target, Action<string> log)
    {
        if (Directory.Exists(link) || File.Exists(link))
        {
            if (new DirectoryInfo(link).Attributes.HasFlag(FileAttributes.ReparsePoint)) { log("Link exists: " + link); return; }
            throw new WardenException("linkIsFolder", $"{link} exists and is a real folder, not a link. Remove or rename it first.");
        }
        if (OperatingSystem.IsWindows())
        {
            // a junction needs no admin rights or developer mode (a symlink would)
            var psi = new ProcessStartInfo("cmd.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            foreach (var a in new[] { "/c", "mklink", "/J", link, target }) psi.ArgumentList.Add(a);
            using var p = Process.Start(psi)!;
            p.WaitForExit();
            if (p.ExitCode != 0) throw new WardenException("linkFailed", "mklink failed: " + p.StandardError.ReadToEnd());
        }
        else Directory.CreateSymbolicLink(link, target);
        log($"Linked {link} -> {target}");
    }

    public static Process LaunchClient(ServerContext ctx)
    {
        var dir = SteamLocator.ClientDir(ctx) ?? throw new WardenException("clientMissing", "DayZ client not found.");
        var exe = Path.Combine(dir, "DayZ_x64.exe");
        if (!File.Exists(exe)) throw new WardenException("clientMissing", "Client exe not found: " + exe);
        if (ctx.Profile.Mode != "dev")
            ctx.Log.Warn("Mode is \"normal\" (BattlEye on): start the game via the DayZ launcher instead. A client started directly has no BattlEye.");
        var mods = ctx.Profile.Mods.Where(m => m.Enabled && m.Kind != ModKind.ServerOnly && !(m.Kind == ModKind.Project && m.ServerOnly))
            .Where(m => m.Kind != ModKind.Project || ServerFiles.ProjectModBuilt(ctx, m))
            .Select(m => ctx.ModDir(m.Name)).ToList();
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = dir };
        foreach (var a in new[]
        {
            "-connect=127.0.0.1", $"-port={ctx.Profile.Port}", $"-name={ctx.Profile.Dev.ClientName}",
            "-mod=" + string.Join(';', mods), "-filePatching", "-nosplash", "-noPause", "-noBenchmark", "-world=empty",
        }) psi.ArgumentList.Add(a);
        ctx.Log.Info("Client: DayZ_x64.exe " + string.Join(' ', psi.ArgumentList));
        return Process.Start(psi)!;
    }

    /// <summary>English text of a config.cpp check for the job log (the panel shows its own translation).</summary>
    public static string CheckText(ModCheck.Issue i) => i.Key switch
    {
        "mcNoConfig" => "config.cpp not found",
        "mcNoPatches" => "config.cpp has no class CfgPatches - the game won't load the addon",
        "mcEmptyPatches" => "CfgPatches has no addon class inside",
        "mcNoRequired" => "CfgPatches has no requiredAddons[] - load order is not guaranteed",
        "mcRequiredScripts" => "requiredAddons[] has neither DZ_Data nor DZ_Scripts, so the mod's scripts may load before vanilla",
        "mcPathPrefix" => $"script path \"{i.Detail}\" doesn't start with the mod prefix - it won't be found inside the PBO",
        "mcNoFolder" => $"script folder \"{i.Detail}\" from CfgMods doesn't exist",
        "mcNoCfgMods" => "there is a scripts folder but no class CfgMods - the scripts won't load",
        "mcPboPrefix" => $"$PBOPREFIX$ says \"{i.Detail}\", but the PBO is built with the mod name",
        "mcClash" => $"{i.Detail} has a PBO with the same name",
        _ => i.Key,
    } + (i.Detail != null && i.Key is "mcNoConfig" ? ": " + i.Detail : "");
}
