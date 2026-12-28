using System.Text.Json;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Steam;

public sealed record ModUpdate(string Id, string Name, string Title, long Remote, long Local, bool Missing);
public sealed record ModUpdates(DateTime Checked, List<ModUpdate> Updates);

/// <summary>Mod list changes, copying downloaded workshop mods to the server, keys and update checks.</summary>
public static class ModManager
{
    public static ModEntry Add(ServerContext ctx, string id, string name, bool serverOnly)
    {
        id = id.Trim();
        if (!id.All(char.IsDigit) || id.Length == 0) throw new WardenException("badModId");
        name = name.Trim();
        if (!name.StartsWith('@')) name = "@" + name;
        name = "@" + new string(name[1..].Where(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-').ToArray());
        if (name.Length < 2) throw new WardenException("badModName");
        var mods = ctx.Profile.Mods;
        if (mods.Any(m => m.WorkshopId == id || string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase))) throw new WardenException("modExists");
        var entry = new ModEntry { Name = name, WorkshopId = id, Kind = serverOnly ? ModKind.ServerOnly : ModKind.Workshop, Enabled = true };
        ctx.Update(p => p.Mods.Add(entry));
        ctx.Log.Info($"Mod added: {name} ({id}). Run 'Update mods' to download it.");
        return entry;
    }

    public static void AddProject(ServerContext ctx, string name, string source, bool serverOnly = false)
    {
        name = "@" + name.Trim().TrimStart('@');
        if (ctx.Profile.Mods.Any(m => string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase))) throw new WardenException("modExists");
        if (!File.Exists(Path.Combine(source, "config.cpp"))) throw new WardenException("noConfigCpp", "config.cpp not found in " + source);
        ctx.Update(p => p.Mods.Add(new ModEntry { Name = name, Kind = ModKind.Project, Source = source, ServerOnly = serverOnly, Enabled = true }));
        ctx.Log.Info($"Project mod added: {name} <- {source}");
    }

    public static void Remove(ServerContext ctx, string name, bool deleteFiles, bool serverRunning)
    {
        var m = Find(ctx, name);
        if (deleteFiles && m.Kind != ModKind.Project)
        {
            if (serverRunning) throw new WardenException("stopFirst");
            var dir = ctx.ModDir(m.Name);
            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var o in ctx.Profile.Mods.Where(o => o != m)) foreach (var k in Keys(ctx.ModDir(o.Name))) used.Add(Path.GetFileName(k));
            foreach (var k in Keys(dir))
            {
                var n = Path.GetFileName(k);
                if (!used.Contains(n)) try { File.Delete(Path.Combine(ctx.KeysDir, n)); } catch { }
            }
            if (Directory.Exists(dir)) DeleteTree(dir);
        }
        ctx.Update(p => p.Mods.RemoveAll(x => string.Equals(x.Name, m.Name, StringComparison.OrdinalIgnoreCase)));
        ctx.Log.Info($"Mod removed: {m.Name}{(deleteFiles ? ", files deleted" : "")}.");
    }

    public static void SetEnabled(ServerContext ctx, string name, bool enabled)
    {
        var m = Find(ctx, name);
        ctx.Update(p => p.Mods.First(x => string.Equals(x.Name, m.Name, StringComparison.OrdinalIgnoreCase)).Enabled = enabled);
        ctx.Log.Info($"Mod {m.Name} {(enabled ? "enabled" : "disabled")}. Applies on the next server start.");
    }

    public static void SetServerOnly(ServerContext ctx, string name, bool serverOnly)
    {
        var m = Find(ctx, name);
        if (m.Kind != ModKind.Project) throw new WardenException("badValue", "Only project mods can toggle ServerOnly.");
        ctx.Update(p => p.Mods.First(x => string.Equals(x.Name, m.Name, StringComparison.OrdinalIgnoreCase)).ServerOnly = serverOnly);
        ctx.Log.Info($"Mod {m.Name} marked as {(serverOnly ? "-serverMod" : "-mod")}. Applies on the next server start.");
    }

    /// <summary>Moves a mod up/down in the load order.</summary>
    public static void Move(ServerContext ctx, string name, int delta)
    {
        ctx.Update(p =>
        {
            var i = p.Mods.FindIndex(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase));
            if (i < 0) throw new WardenException("notFound");
            var j = Math.Clamp(i + delta, 0, p.Mods.Count - 1);
            var m = p.Mods[i]; p.Mods.RemoveAt(i); p.Mods.Insert(j, m);
        });
    }

    private static ModEntry Find(ServerContext ctx, string name) =>
        ctx.Profile.Mods.FirstOrDefault(m => string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase) || m.WorkshopId == name)
        ?? throw new WardenException("notFound");

    public static IEnumerable<string> Keys(string dir) =>
        Directory.Exists(dir) ? Directory.EnumerateFiles(dir, "*.bikey", SearchOption.AllDirectories) : Enumerable.Empty<string>();

    /// <summary>Mirrors downloaded workshop content into the server folder and copies the mod keys.</summary>
    public static void Sync(ServerContext ctx, Action<string> log, IEnumerable<ModEntry>? only = null)
    {
        var mods = (only ?? ctx.Profile.Mods).Where(m => m.Kind != ModKind.Project && !string.IsNullOrEmpty(m.WorkshopId)).ToList();
        Directory.CreateDirectory(ctx.KeysDir);
        var downloaded = Workshop.Installed(ctx.WorkshopDir);
        var client = ClientVersions(ctx);
        foreach (var m in mods)
        {
            var src = Workshop.ContentDir(ctx.WorkshopDir, m.WorkshopId!);
            // the server got a newer copy from the Steam client: the old download must not replace it
            if (client.TryGetValue(m.WorkshopId!, out var v) && v > downloaded.GetValueOrDefault(m.WorkshopId!) && Directory.Exists(Path.Combine(ctx.ModDir(m.Name), "addons")))
            { log($"{m.Name}: the server already has a newer copy from the Steam client."); continue; }
            if (!Directory.Exists(src)) { log($"{m.Name}: not downloaded ({src})."); continue; }
            CopyToServer(ctx, log, m, src);
        }
        ctx.Log.Ok("Mods synced.");
    }

    /// <summary>Puts SteamCMD's copy of one mod on the server.</summary>
    public static void SyncDownloaded(ServerContext ctx, Action<string> log, ModEntry m) =>
        CopyToServer(ctx, log, m, Workshop.ContentDir(ctx.WorkshopDir, m.WorkshopId!));

    /// <summary>Puts the Steam client's copy of one mod on the server and remembers its version.</summary>
    public static void SyncFromClient(ServerContext ctx, Action<string> log, ModEntry m, string library)
    {
        CopyToServer(ctx, log, m, Workshop.ContentDir(library, m.WorkshopId!));
        var v = ClientVersions(ctx);
        v[m.WorkshopId!] = Workshop.Installed(library).GetValueOrDefault(m.WorkshopId!);
        File.WriteAllText(ClientVersionsFile(ctx), JsonSerializer.Serialize(v, ConfigStore.Json));
    }

    private static void CopyToServer(ServerContext ctx, Action<string> log, ModEntry m, string src)
    {
        Directory.CreateDirectory(ctx.KeysDir);
        var dst = ctx.ModDir(m.Name);
        var (copied, removed) = Mirror(src, dst);
        log($"Sync {m.Name} <- workshop {m.WorkshopId}: {copied} file(s) copied, {removed} removed");
        foreach (var k in Keys(dst))
        {
            File.Copy(k, Path.Combine(ctx.KeysDir, Path.GetFileName(k)), true);
            log($"  key {Path.GetFileName(k)} -> keys");
        }
    }

    private static string ClientVersionsFile(ServerContext ctx) => Path.Combine(ctx.StateDir, "mods-from-client.json");

    /// <summary>id -> version of the mods copied from the Steam client.</summary>
    private static Dictionary<string, long> ClientVersions(ServerContext ctx)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, long>>(File.ReadAllText(ClientVersionsFile(ctx)), ConfigStore.Json) ?? new(); } catch { return new(); }
    }

    /// <summary>id -> version of the copy the server has, wherever it came from.</summary>
    public static Dictionary<string, long> InstalledVersions(ServerContext ctx)
    {
        var res = Workshop.Installed(ctx.WorkshopDir);
        foreach (var (id, v) in ClientVersions(ctx)) if (v > res.GetValueOrDefault(id)) res[id] = v;
        return res;
    }

    /// <summary>Copies new/changed files and removes files that no longer exist in the source.</summary>
    public static (int Copied, int Removed) Mirror(string src, string dst)
    {
        int copied = 0, removed = 0;
        Directory.CreateDirectory(dst);
        var srcFiles = Directory.EnumerateFiles(src, "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(src, f)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var rel in srcFiles)
        {
            var s = new FileInfo(Path.Combine(src, rel));
            var d = new FileInfo(Path.Combine(dst, rel));
            if (d.Exists && d.Length == s.Length && d.LastWriteTimeUtc == s.LastWriteTimeUtc) continue;
            Directory.CreateDirectory(d.DirectoryName!);
            s.CopyTo(d.FullName, true);
            File.SetLastWriteTimeUtc(d.FullName, s.LastWriteTimeUtc);
            copied++;
        }
        foreach (var f in Directory.EnumerateFiles(dst, "*", SearchOption.AllDirectories).ToList())
            if (!srcFiles.Contains(Path.GetRelativePath(dst, f))) { File.Delete(f); removed++; }
        foreach (var d in Directory.EnumerateDirectories(dst, "*", SearchOption.AllDirectories).OrderByDescending(d => d.Length))
            if (!Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
        return (copied, removed);
    }

    public static void DeleteTree(string dir)
    {
        var info = new DirectoryInfo(dir);
        if (info.Attributes.HasFlag(FileAttributes.ReparsePoint)) { info.Delete(); return; } // link: never follow
        foreach (var f in info.EnumerateFiles("*", SearchOption.AllDirectories)) f.Attributes = FileAttributes.Normal;
        info.Delete(true);
    }

    // ------------------------------------------------------------ update checks

    private static string UpdatesFile(ServerContext ctx) => Path.Combine(ctx.StateDir, "mod-updates.json");

    public static ModUpdates? LastCheck(ServerContext ctx)
    {
        try { return JsonSerializer.Deserialize<ModUpdates>(File.ReadAllText(UpdatesFile(ctx)), ConfigStore.Json); } catch { return null; }
    }

    public static async Task<ModUpdates> CheckAsync(ServerContext ctx, Workshop ws, CancellationToken ct = default)
    {
        var mods = ctx.Profile.Mods.Where(m => m.Kind != ModKind.Project && !string.IsNullOrEmpty(m.WorkshopId)).ToList();
        var installed = InstalledVersions(ctx);
        var det = await ws.DetailsAsync(mods.Select(m => m.WorkshopId!), ct);
        var updates = new List<ModUpdate>();
        foreach (var m in mods)
        {
            var d = det.FirstOrDefault(x => x.Id == m.WorkshopId);
            if (d is null) continue;
            var local = installed.GetValueOrDefault(m.WorkshopId!);
            var missing = !Directory.Exists(Path.Combine(ctx.ModDir(m.Name), "addons"));
            if (d.Updated > local || missing) updates.Add(new ModUpdate(m.WorkshopId!, m.Name, d.Title, d.Updated, local, missing));
        }
        var res = new ModUpdates(DateTime.Now, updates);
        File.WriteAllText(UpdatesFile(ctx), JsonSerializer.Serialize(res, ConfigStore.Json));
        if (updates.Count > 0) ctx.Log.Warn("Mod updates available: " + string.Join(", ", updates.Select(u => u.Name)));
        else ctx.Log.Ok("All mods are up to date.");
        return res;
    }

    public static void ClearUpdates(ServerContext ctx, IEnumerable<string> ids)
    {
        var last = LastCheck(ctx);
        if (last is null) return;
        var set = ids.ToHashSet();
        var res = last with { Updates = last.Updates.Where(u => !set.Contains(u.Id)).ToList() };
        File.WriteAllText(UpdatesFile(ctx), JsonSerializer.Serialize(res, ConfigStore.Json));
    }
}
