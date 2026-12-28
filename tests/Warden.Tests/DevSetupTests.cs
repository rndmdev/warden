using Warden.Core.Config;
using Warden.Core.Dev;
using Warden.Core.Jobs;
using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class DevSetupTests
{
    private static string ToolsWithIni(TestEnv env, string ini)
    {
        var tools = Path.Combine(env.Root, "DayZ Tools");
        Directory.CreateDirectory(Path.Combine(tools, "Bin", "WorkDrive"));
        File.WriteAllText(Path.Combine(tools, "Bin", "WorkDrive", "WorkDrive.exe"), "");
        File.WriteAllText(Path.Combine(tools, "settings.ini"), ini);
        env.Ctx.Update(p => p.Dev.DayZToolsDir = tools);
        return tools;
    }

    [Fact]
    public void ToolsIni_ReadAndWrite_KeepsTheRest()
    {
        using var env = new TestEnv();
        var ini = "[Game]\r\nuser=0\r\npath=C:\\Games\\DayZ\r\n\r\n[ProjectDrive]\r\nuser=0\r\npath=C:\\Work\r\nLetter=P\r\n\r\n[Tools]\r\nHide=0\r\nMount=1\r\n";
        var tools = ToolsWithIni(env, ini);
        var s = WorkDrive.Read(tools);
        Assert.Equal(new ToolsSettings("C:\\Work", "P", "C:\\Games\\DayZ", true), s);

        WorkDrive.Write(tools, workDir: "D:\\Mods", letter: "q:");
        var text = File.ReadAllText(Path.Combine(tools, "settings.ini"));
        Assert.Equal(ini.Replace("path=C:\\Work", "path=D:\\Mods").Replace("Letter=P", "Letter=Q"), text);
        Assert.Equal(ini, File.ReadAllText(Path.Combine(tools, "settings.ini.warden-backup")));   // the original is kept once

        // a fresh install: no file -> sections are created
        File.Delete(Path.Combine(tools, "settings.ini"));
        WorkDrive.Write(tools, workDir: "E:\\P", letter: "P", gameDir: "E:\\DayZ");
        s = WorkDrive.Read(tools);
        Assert.Equal(new ToolsSettings("E:\\P", "P", "E:\\DayZ", false), s);
        // a missing key goes to the end of its section, before the blank line
        File.WriteAllText(Path.Combine(tools, "settings.ini"), "[ProjectDrive]\r\npath=X\r\n\r\n[Tools]\r\nHide=0\r\n");
        WorkDrive.Write(tools, letter: "R");
        Assert.Equal("[ProjectDrive]\r\npath=X\r\nLetter=R\r\n\r\n[Tools]\r\nHide=0\r\n", File.ReadAllText(Path.Combine(tools, "settings.ini")));
    }

    [Fact]
    public void Data_DetectsUnpackedPartialAndOutdated()
    {
        using var env = new TestEnv();
        var wd = Path.Combine(env.Root, "work"); var game = Path.Combine(env.Root, "game");
        Assert.False(WorkDrive.Data(wd, game).Has);
        Directory.CreateDirectory(Path.Combine(game, "dta"));
        var pbo = Path.Combine(game, "dta", "scripts.pbo"); File.WriteAllText(pbo, "");
        File.SetLastWriteTime(pbo, new DateTime(2026, 9, 1));

        // an interrupted run: DZ is there, the scripts are not
        Directory.CreateDirectory(Path.Combine(wd, "DZ"));
        File.WriteAllText(Path.Combine(wd, "DZ", "dz.txt"), "prefix=DZ\\");
        var d = WorkDrive.Data(wd, game);
        Assert.False(d.Has); Assert.True(d.Partial);

        // WorkDrive's markers (scripts.txt next to the scripts folder) give the time
        Directory.CreateDirectory(Path.Combine(wd, "scripts", "3_game"));
        var mk = Path.Combine(wd, "scripts.txt"); File.WriteAllText(mk, "prefix=scripts\\\nproduct=dayz\nversion=127662\n");
        File.SetLastWriteTime(mk, new DateTime(2026, 10, 1));
        d = WorkDrive.Data(wd, game);
        Assert.True(d.Has); Assert.False(d.Partial); Assert.False(d.Outdated); Assert.Equal(new DateTime(2026, 10, 1), d.At);
        File.SetLastWriteTime(pbo, new DateTime(2026, 10, 20));
        Assert.True(WorkDrive.Data(wd, game).Outdated);

        // newer WorkDrive versions put the marker in DZ and leave the old one alone
        var mk2 = Path.Combine(wd, "DZ", "scripts.txt"); File.WriteAllText(mk2, "prefix=scripts\\\nproduct=dayz\nversion=128487\n");
        File.SetLastWriteTime(mk2, new DateTime(2026, 10, 21));
        d = WorkDrive.Data(wd, game);
        Assert.False(d.Outdated); Assert.Equal(new DateTime(2026, 10, 21), d.At);

        // a newer file date alone is not an update: the versions decide when both are known
        void Pbo(string version)
        {
            File.WriteAllText(pbo, "\0sreV" + new string('\0', 16) + "product\0dayz\0prefix\0scripts\0version\0" + version + "\0\0rest");
            File.SetLastWriteTime(pbo, new DateTime(2026, 11, 1));
        }
        Pbo("128487"); Assert.Equal("128487", WorkDrive.PboVersion(pbo)); Assert.False(WorkDrive.Data(wd, game).Outdated);
        Pbo("129000"); Assert.True(WorkDrive.Data(wd, game).Outdated);
        File.Delete(mk2);

        // older unpacks without markers are still recognised by the folders
        File.Delete(mk); File.Delete(Path.Combine(wd, "DZ", "dz.txt"));
        Assert.True(WorkDrive.Data(wd, game).Has);

        // progress counts the game's own PBOs, not Workshop mods
        Directory.CreateDirectory(Path.Combine(game, "Addons")); File.WriteAllText(Path.Combine(game, "Addons", "a.pbo"), "");
        Directory.CreateDirectory(Path.Combine(game, "!Workshop", "@CF", "addons")); File.WriteAllText(Path.Combine(game, "!Workshop", "@CF", "addons", "cf.pbo"), "");
        Assert.Equal(2, WorkDrive.GamePbos(game));
    }

    /// <summary>The fake WorkDrive.exe is an empty file: the test fails if mounting needs it (it would ask for admin rights).</summary>
    [Fact]
    public async Task MountAndUnmount_WorkWithoutWorkDriveExe()
    {
        if (!OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess) return;
        using var env = new TestEnv();
        ToolsWithIni(env, "[ProjectDrive]\r\npath=C:\\Nowhere\r\nLetter=P\r\n");
        var letter = "ZYXWVUTSRQ".Select(c => c.ToString()).First(l => WorkDrive.MountedTo(l) is null && !Directory.Exists(l + ":\\"));
        var folder = Path.Combine(env.Root, "work drive"); Directory.CreateDirectory(folder); File.WriteAllText(Path.Combine(folder, "a.txt"), "x");
        var runner = new JobRunner(env.Ctx.StateDir, env.Ctx.Log);
        async Task Run(Func<Job, Task> work)
        {
            var job = runner.Start("workdrive", "workdrive", work);
            for (var i = 0; i < 100 && job.State == JobState.Running; i++) await Task.Delay(100);
            Assert.True(job.State == JobState.Done, string.Join('\n', job.Lines()));
        }
        try
        {
            await Run(j => WorkDrive.MountAsync(j, env.Ctx, folder, letter));
            Assert.True(WorkDrive.SamePath(folder, WorkDrive.MountedTo(letter)));
            Assert.True(File.Exists(letter + ":\\a.txt"));
            await Run(j => WorkDrive.UnmountAsync(j, env.Ctx));
            Assert.Null(WorkDrive.MountedTo(letter));
        }
        finally
        {
            if (WorkDrive.SamePath(folder, WorkDrive.MountedTo(letter)))
                System.Diagnostics.Process.Start("subst.exe", letter + ": /D").WaitForExit();
        }
    }

    [Fact]
    public void WorkDriveNotice_IsNotAWarning()
    {
        Assert.True(WorkDrive.IsNotice("2026-12-24 14:58:34,275 [WARN]: Warnings disabled, every operations will be performed regardless the recommendations. (no prompt)"));
        Assert.False(WorkDrive.IsNotice("2026-12-24 14:58:34,275 [WARN]: The drive letter is in use"));
    }

    [Fact]
    public void Template_FindOnDrive_AndLinks()
    {
        using var env = new TestEnv();
        var wd = Path.Combine(env.Root, "work");
        Directory.CreateDirectory(wd);
        ToolsWithIni(env, $"[ProjectDrive]\r\npath={wd}\r\nLetter=P\r\n");

        // the vanilla folders and folders without config.cpp are not projects
        foreach (var n in new[] { "DZ", "scripts", "Notes" }) Directory.CreateDirectory(Path.Combine(wd, n));
        File.WriteAllText(Path.Combine(wd, "DZ", "config.cpp"), "");
        Directory.CreateDirectory(Path.Combine(wd, "OldMod")); File.WriteAllText(Path.Combine(wd, "OldMod", "config.cpp"), "class CfgPatches {};");
        Assert.Equal(new[] { "OldMod" }, DevSetup.FindOnDrive(env.Ctx, wd).Select(f => f.Name));

        Assert.Throws<WardenException>(() => DevSetup.CreateFromTemplate(env.Ctx, "1bad name", null));
        var dir = DevSetup.CreateFromTemplate(env.Ctx, "MyMod", "Me \"x\"");
        Assert.Equal(Path.Combine(wd, "MyMod"), dir);
        var cfg = File.ReadAllText(Path.Combine(dir, "config.cpp"));
        Assert.Contains("class MyMod", cfg); Assert.Contains("\"MyMod/scripts/5_Mission\"", cfg); Assert.Contains("author = \"Me x\";", cfg);
        Assert.Contains("\r\n", cfg);
        Assert.True(File.Exists(Path.Combine(dir, "scripts", "5_Mission", "MyMod", "MissionServer.c")));
        Assert.Contains(env.Ctx.Profile.Mods, m => m.Name == "@MyMod" && m.Kind == ModKind.Project && m.Source == dir);
        Assert.Throws<WardenException>(() => DevSetup.CreateFromTemplate(env.Ctx, "MyMod", null));
        Assert.Equal(new[] { "OldMod" }, DevSetup.FindOnDrive(env.Ctx, wd).Select(f => f.Name));   // the new one is known now

        // a project kept elsewhere gets a link on the work drive; a real folder of the same name is left alone
        var src = Path.Combine(env.Root, "elsewhere", "Other");
        Directory.CreateDirectory(src); File.WriteAllText(Path.Combine(src, "config.cpp"), "");
        Warden.Core.Steam.ModManager.AddProject(env.Ctx, "Other", src);
        var log = new List<string>();
        Assert.Equal(1, DevSetup.LinkProjects(env.Ctx, log.Add));
        Assert.True(File.Exists(Path.Combine(wd, "Other", "config.cpp")));
        Assert.Equal(0, DevSetup.LinkProjects(env.Ctx, log.Add));
        Assert.True(DevSetup.OnDrive(wd, env.Ctx.Profile.Mods.First(m => m.Name == "@Other")));
    }

    [Fact]
    public void Workshop_ChecksAndVdf()
    {
        using var env = new TestEnv(p => p.Steam.User = "anonymous");
        var src = Path.Combine(env.Root, "src", "MyMod");
        Directory.CreateDirectory(src); File.WriteAllText(Path.Combine(src, "config.cpp"), "");
        Warden.Core.Steam.ModManager.AddProject(env.Ctx, "MyMod", src);
        var m = WorkshopUpload.Project(env.Ctx, "MyMod");
        var keys = WorkshopUpload.Check(env.Ctx, m).Select(i => i.Key).ToList();
        Assert.Contains("wsNoUser", keys); Assert.Contains("wsNoTitle", keys); Assert.Contains("wsNotBuilt", keys);

        // a built mod: pbo + bisign + bikey, but someone dropped the private key into it
        env.Ctx.Update(p => p.Steam.User = "me");
        var dir = env.Ctx.ModDir("@MyMod");
        Directory.CreateDirectory(Path.Combine(dir, "addons")); Directory.CreateDirectory(Path.Combine(dir, "keys"));
        File.WriteAllText(Path.Combine(dir, "addons", "MyMod.pbo"), "x");
        File.WriteAllText(Path.Combine(dir, "addons", "MyMod.pbo.ME.bisign"), "x");
        File.WriteAllText(Path.Combine(dir, "keys", "ME.bikey"), "x");
        File.WriteAllText(Path.Combine(dir, "keys", "ME.biprivatekey"), "x");
        File.WriteAllText(Path.Combine(src, "preview.png"), "png");
        WorkshopUpload.Save(env.Ctx, "MyMod", new PublishInfo { Title = "My \"Mod\"", Description = "Line 1\nC:\\path", Visibility = 9 });
        m = WorkshopUpload.Project(env.Ctx, "MyMod");
        var issues = WorkshopUpload.Check(env.Ctx, m);
        var pk = Assert.Single(issues, i => i.Blocking);
        Assert.Equal("wsPrivateKey", pk.Key); Assert.Contains("ME.biprivatekey", pk.Detail);
        Assert.Equal(3, m.Publish!.Visibility);
        Assert.Equal(Path.Combine(src, "preview.png"), WorkshopUpload.AutoPreview(m));
        File.Delete(Path.Combine(dir, "keys", "ME.biprivatekey"));
        Assert.DoesNotContain(WorkshopUpload.Check(env.Ctx, m), i => i.Blocking);

        var vdf = WorkshopUpload.Vdf(@"C:\srv\@MyMod", m.Publish!, "fix \"x\"");
        Assert.Contains("\t\"publishedfileid\"\t\"0\"", vdf);
        Assert.Contains("\t\"contentfolder\"\t\"C:\\\\srv\\\\@MyMod\"", vdf);
        Assert.Contains("\t\"title\"\t\"My \\\"Mod\\\"\"", vdf);
        Assert.Contains("\t\"changenote\"\t\"fix \\\"x\\\"\"", vdf);
        Assert.Contains("\t\"appid\"\t\"221100\"", vdf);
        // an update with an empty description doesn't send one (it would wipe the page text)
        var upd = WorkshopUpload.Vdf("d", new PublishInfo { Id = "123", Title = "t" }, "");
        Assert.Contains("\"publishedfileid\"\t\"123\"", upd); Assert.DoesNotContain("description", upd);
    }

    [Fact]
    public void BuildAddonArgs_IncludesToolsDirectoryAndOmitsExclude()
    {
        using var env = new TestEnv();
        var tools = ToolsWithIni(env, "[ProjectDrive]\r\npath=C:\\Work\r\nLetter=P\r\n");
        var args = DevTools.BuildAddonArgs("P:\\WardenBridge", "C:\\Out", tools, "WardenBridge", "C:\\Keys\\K.biprivatekey", clear: false);
        Assert.DoesNotContain("-clear", args);
        Assert.Contains("-clear", DevTools.BuildAddonArgs("P:\\X", "C:\\Out", tools, "X", "K", clear: true));
        Assert.Contains("-toolsDirectory=" + tools, args);
        Assert.Contains("-prefix=WardenBridge", args);
        Assert.Contains("-sign=C:\\Keys\\K.biprivatekey", args);
        Assert.DoesNotContain(args, a => a.StartsWith("-exclude="));
    }

    [Fact]
    public void ResolveBuildSource_UsesWorkDriveLinkWhenRepoFolderDiffers()
    {
        using var env = new TestEnv();
        var wd = Path.Combine(env.Root, "work");
        Directory.CreateDirectory(wd);
        var tools = ToolsWithIni(env, $"[ProjectDrive]\r\npath={wd}\r\nLetter=P\r\n");

        var repo = Path.Combine(env.Root, "warden-bridge");
        Directory.CreateDirectory(repo);
        File.WriteAllText(Path.Combine(repo, "config.cpp"), "class CfgPatches {};");
        Warden.Core.Steam.ModManager.AddProject(env.Ctx, "WardenBridge", repo, serverOnly: true);

        var mod = env.Ctx.Profile.Mods.First(m => m.Name == "@WardenBridge");
        var log = new List<string>();
        var resolved = DevTools.ResolveBuildSource(env.Ctx, mod, tools, log.Add, out var temp);
        Assert.Null(temp);
        Assert.Equal(Path.Combine(wd, "WardenBridge"), resolved);
    }
}

public class ModCheckTests
{
    private static (TestEnv env, ModEntry m, string src) Mod(string cfg, params string[] dirs)
    {
        var env = new TestEnv();
        var src = Path.Combine(env.Root, "src", "MyMod");
        Directory.CreateDirectory(src);
        File.WriteAllText(Path.Combine(src, "config.cpp"), cfg);
        foreach (var d in dirs) Directory.CreateDirectory(Path.Combine(src, d));
        Warden.Core.Steam.ModManager.AddProject(env.Ctx, "MyMod", src);
        return (env, env.Ctx.Profile.Mods.First(x => x.Name == "@MyMod"), src);
    }

    [Fact]
    public void Template_IsClean()
    {
        var (env, m, src) = Mod("x");
        foreach (var (rel, text) in DevSetup.Template("MyMod", ""))
        {
            var f = Path.Combine(src, rel); Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, text);
        }
        Assert.Empty(ModCheck.Check(env.Ctx, m));
        env.Dispose();
    }

    [Fact]
    public void FindsTheUsualMistakes()
    {
        var (env, m, src) = Mod("""
            // class CfgPatches { class Commented {}; };
            class CfgMods { class MyMod { class defs {
                class gameScriptModule { files[] = { "MyMod/scripts/3_Game" }; };
                class worldScriptModule { files[] = { "OtherName/scripts/4_World" }; };
                class missionScriptModule { files[] = { "MyMod/scripts/5_Mission" }; };
            }; }; };
            """, "scripts/3_Game");
        File.WriteAllText(Path.Combine(src, "$PBOPREFIX$"), "x\\MyMod");
        // a Workshop mod that ships MyMod.pbo too
        env.Ctx.Update(p => p.Mods.Add(new ModEntry { Name = "@Other", Kind = ModKind.Workshop, Enabled = true }));
        Directory.CreateDirectory(Path.Combine(env.Ctx.ModDir("@Other"), "addons"));
        File.WriteAllText(Path.Combine(env.Ctx.ModDir("@Other"), "addons", "MyMod.pbo"), "");
        var keys = ModCheck.Check(env.Ctx, m).Select(i => (i.Key, i.Error, i.Detail)).ToList();
        Assert.Contains(("mcNoPatches", true, (string?)null), keys);
        Assert.Contains(("mcPathPrefix", false, "OtherName/scripts/4_World"), keys);
        Assert.Contains(("mcNoFolder", true, "MyMod/scripts/5_Mission"), keys);
        Assert.DoesNotContain(keys, k => k.Detail == "MyMod/scripts/3_Game");
        Assert.Contains(("mcPboPrefix", false, "x\\MyMod"), keys);
        Assert.Contains(("mcClash", true, "@Other"), keys);
        env.Dispose();
    }

    [Fact]
    public void ImageSetsAreFilesNotFolders()
    {
        var (env, m, src) = Mod("""
            class CfgPatches { class MyMod { requiredAddons[] = { "DZ_Data" }; }; };
            class CfgMods { class MyMod { class defs {
                class imageSets { files[] = { "MyMod/gui/icons.imageset", "MyMod/gui/missing.imageset" }; };
                class gameScriptModule { files[] = { "MyMod/scripts/3_Game" }; };
            }; }; };
            """, "scripts/3_Game");
        Directory.CreateDirectory(Path.Combine(src, "gui"));
        File.WriteAllText(Path.Combine(src, "gui", "icons.imageset"), "");
        var issue = Assert.Single(ModCheck.Check(env.Ctx, m));
        Assert.Equal(("mcNoFolder", true, "MyMod/gui/missing.imageset"), (issue.Key, issue.Error, issue.Detail));
        env.Dispose();
    }

    [Fact]
    public void RequiredAddonsAndCfgMods()
    {
        var (env, m, _) = Mod("class CfgPatches { class MyMod { requiredAddons[] = {\"CF\"}; }; }; class CfgMods { class MyMod {}; };", "scripts");
        Assert.Equal(new[] { "mcRequiredScripts" }, ModCheck.Check(env.Ctx, m).Select(i => i.Key));
        File.WriteAllText(Path.Combine(m.Source!, "config.cpp"), "class CfgPatches { class MyMod { }; };");
        Assert.Equal(new[] { "mcNoRequired", "mcNoCfgMods" }, ModCheck.Check(env.Ctx, m).Select(i => i.Key));
        env.Dispose();
    }

    [Fact]
    public void ClearBuilderTemp_DeletesOnlyTheOldCopy()
    {
        using var env = new TestEnv();
        var temp = Path.Combine(env.Root, "temp");
        var old = Path.Combine(temp, "vatra_x", "scripts");
        Directory.CreateDirectory(old);
        File.WriteAllText(Path.Combine(old, "a.c"), "");
        File.SetAttributes(Path.Combine(old, "a.c"), FileAttributes.ReadOnly);
        Directory.CreateDirectory(Path.Combine(temp, "other"));

        Assert.True(DevTools.ClearBuilderTemp(temp, "vatra_x"));
        Assert.False(Directory.Exists(Path.Combine(temp, "vatra_x")));
        foreach (var bad in new[] { "", " ", ".", "..", "a/b", "..\\temp", "C:" }) Assert.False(DevTools.ClearBuilderTemp(temp, bad));
        Assert.True(DevTools.ClearBuilderTemp(temp, "missing"));
        Assert.True(Directory.Exists(Path.Combine(temp, "other")));

        // a link may lead to the mod source, and a link inside the copy must not be followed
        var src = Path.Combine(env.Root, "src");
        Directory.CreateDirectory(src);
        File.WriteAllText(Path.Combine(src, "config.cpp"), "x");
        DevTools.MakeLink(Path.Combine(temp, "linked"), src, _ => { });
        Assert.False(DevTools.ClearBuilderTemp(temp, "linked"));
        Directory.CreateDirectory(Path.Combine(temp, "copy"));
        DevTools.MakeLink(Path.Combine(temp, "copy", "inner"), src, _ => { });
        DevTools.ClearBuilderTemp(temp, "copy");
        Assert.True(Directory.Exists(Path.Combine(temp, "linked")));
        Assert.False(Directory.Exists(Path.Combine(temp, "copy")));
        Assert.Equal("x", File.ReadAllText(Path.Combine(src, "config.cpp")));
    }

    [Fact]
    public void DiagConfig_KeepsTheRealWorldApart()
    {
        var cfg = "hostname = \"x\";\r\nBattlEye = 1;\r\nverifySignatures = 2;\r\ninstanceId = 1;\r\n";
        var d = Warden.Core.DayZ.ServerCfg.MakeDiag(cfg, 99);
        Assert.Matches(@"(?m)^BattlEye = 0;", d);
        Assert.Matches(@"(?m)^verifySignatures = 0;", d);
        Assert.Matches(@"(?m)^instanceId = 99;", d);
        Assert.Matches(@"(?m)^allowFilePatching = 1;", d);
        Assert.DoesNotMatch(@"(?m)^instanceId = 1;", d);
    }
}
