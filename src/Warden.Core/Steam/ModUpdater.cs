using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Server;

namespace Warden.Core.Steam;

/// <summary>A mod that could not be updated. Reason: timeout, access, missing, disk, copy, steam.</summary>
public sealed record ModFailure(string Id, string Name, string Reason);

/// <summary>
/// Updates Workshop mods one by one, so a single broken or huge mod does not hold back the rest:
/// what is already downloaded is only synced, what the Steam client has is copied, the rest goes through SteamCMD, small mods first.
/// </summary>
public sealed class ModUpdater(ServerContext ctx, Workshop workshop, IReadOnlyList<string> clientLibraries, Func<Job, ModEntry, Task<string?>> download)
{
    private sealed record Item(ModEntry Mod, WorkshopItem? Remote);

    public async Task RunAsync(Job job, IEnumerable<string>? onlyIds = null)
    {
        var mods = ctx.Profile.Mods.Where(m => m.Kind != ModKind.Project && !string.IsNullOrEmpty(m.WorkshopId)).ToList();
        if (onlyIds != null) { var set = onlyIds.ToHashSet(); mods = mods.Where(m => set.Contains(m.WorkshopId!)).ToList(); }
        if (mods.Count == 0) { job.Log("No workshop mods to update."); return; }
        Directory.CreateDirectory(ctx.WorkshopDir);

        var details = new Dictionary<string, WorkshopItem>();
        try { foreach (var d in await workshop.DetailsAsync(mods.Select(m => m.WorkshopId!), job.CancellationToken)) details[d.Id] = d; }
        catch (Exception ex) when (ex is not OperationCanceledException || !job.CancellationToken.IsCancellationRequested)
        { job.Log("WARNING: Workshop details are not available (" + ex.Message + "), every mod goes through SteamCMD."); }

        job.Total = mods.Count;
        var queue = new List<Item>();
        foreach (var m in mods)
        {
            job.CancellationToken.ThrowIfCancellationRequested();
            var remote = details.GetValueOrDefault(m.WorkshopId!);
            if (remote is null || remote.Updated <= 0 || !TryLocal(job, m, remote)) queue.Add(new Item(m, remote));
        }
        foreach (var it in queue.OrderBy(i => i.Remote?.Size ?? long.MaxValue))
        {
            job.CancellationToken.ThrowIfCancellationRequested();
            Begin(job, it.Mod);
            job.Progress = null;
            var reason = await download(job, it.Mod);
            job.CancellationToken.ThrowIfCancellationRequested();
            if (reason is null) Finish(job, it.Mod, () => ModManager.SyncDownloaded(ctx, job.Log, it.Mod));
            else Fail(job, it.Mod, reason);
        }
        job.Progress = null;
        if (job.FailedMods.Count == 0) { ctx.Log.Ok("Mods updated."); return; }
        throw new WardenException("modsFailed", $"{job.FailedMods.Count} of {mods.Count} mod(s) not updated: " + string.Join(", ", job.FailedMods.Select(f => $"{f.Name} ({f.Reason})")));
    }

    /// <summary>True when the mod needed no download (even if copying it failed).</summary>
    private bool TryLocal(Job job, ModEntry m, WorkshopItem remote)
    {
        var id = m.WorkshopId!;
        if (Workshop.Complete(ctx.WorkshopDir, id, remote.Updated))
        {
            Begin(job, m);
            Finish(job, m, () => ModManager.SyncDownloaded(ctx, job.Log, m));
            return true;
        }
        var lib = clientLibraries.FirstOrDefault(l => Workshop.Complete(l, id, remote.Updated));
        if (lib is null) return false;
        Begin(job, m);
        job.Log($"{m.Name}: the Steam client already has this version, copying it.");
        Finish(job, m, () => ModManager.SyncFromClient(ctx, job.Log, m, lib));
        return true;
    }

    private static void Begin(Job job, ModEntry m) { job.Step = m.Name; job.Index++; }

    private void Finish(Job job, ModEntry m, Action sync)
    {
        try { sync(); ModManager.ClearUpdates(ctx, new[] { m.WorkshopId! }); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            job.Log($"{m.Name}: {ex.Message}");
            Fail(job, m, IsDiskFull(ex) ? "disk" : "copy");
        }
    }

    private static bool IsDiskFull(Exception ex) => (ex.HResult & 0xFFFF) is 112 or 39 or 28;

    private static void Fail(Job job, ModEntry m, string reason)
    {
        job.AddFailedMod(new ModFailure(m.WorkshopId!, m.Name, reason));
        job.Log($"ERROR: {m.Name} ({m.WorkshopId}) was not updated: {reason}. https://steamcommunity.com/sharedfiles/filedetails/?id={m.WorkshopId}");
    }

    /// <summary>Reads SteamCMD's output for one workshop item: null = downloaded.</summary>
    public static string? DownloadResult(string output, string id)
    {
        if (Regex.IsMatch(output, $@"Success\. Downloaded item {id}\b")) return null;
        var m = Regex.Match(output, $@"ERROR! (?:(Timeout) downloading item {id}|Download item {id} failed \(([^)]*)\))", RegexOptions.IgnoreCase);
        if (!m.Success) return "steam";
        if (m.Groups[1].Success) return "timeout";
        var why = m.Groups[2].Value.ToLowerInvariant();
        if (why.Contains("timeout")) return "timeout";
        if (why.Contains("access denied")) return "access";
        if (why.Contains("not found") || why.Contains("no match")) return "missing";
        if (why.Contains("disk")) return "disk";
        return "steam";
    }
}
