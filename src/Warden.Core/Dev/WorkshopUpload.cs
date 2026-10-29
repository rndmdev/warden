using System.Text;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Jobs;
using Warden.Core.Server;
using Warden.Core.Steam;

namespace Warden.Core.Dev;

/// <summary>
/// Publishing a project mod to the Steam Workshop with SteamCMD (workshop_build_item), using the Steam account
/// Warden already logs in with. The first upload creates the item; its id is saved and later uploads update it.
/// The uploaded folder is the built mod (@Name: addons, keys, mod.cpp).
/// </summary>
public static partial class WorkshopUpload
{
    public sealed record Issue(string Key, bool Blocking, string? Detail = null);

    public static ModEntry Project(ServerContext ctx, string name) =>
        ctx.Profile.Mods.FirstOrDefault(m => m.Kind == ModKind.Project && string.Equals(m.Name.TrimStart('@'), name.TrimStart('@'), StringComparison.OrdinalIgnoreCase))
        ?? throw new WardenException("modNotFound", name);

    /// <summary>preview.png / .jpg in the mod's source folder, used when no picture is set.</summary>
    public static string? AutoPreview(ModEntry m)
    {
        if (string.IsNullOrEmpty(m.Source)) return null;
        foreach (var n in new[] { "preview.png", "preview.jpg", "preview.jpeg" })
        {
            var f = Path.Combine(m.Source, n);
            if (File.Exists(f)) return f;
        }
        return null;
    }

    private static PublishInfo Effective(ModEntry m)
    {
        var p = m.Publish ?? new PublishInfo();
        if (string.IsNullOrWhiteSpace(p.Preview) && AutoPreview(m) is { } auto)
            p = new PublishInfo { Id = p.Id, Title = p.Title, Description = p.Description, Preview = auto, Visibility = p.Visibility, LastUpload = p.LastUpload };
        return p;
    }

    /// <summary>What would go wrong with an upload right now.</summary>
    public static List<Issue> Check(ServerContext ctx, ModEntry m)
    {
        var list = new List<Issue>();
        var dir = ctx.ModDir(m.Name);
        var p = Effective(m);
        var user = ctx.Profile.Steam.User;
        if (string.IsNullOrWhiteSpace(user) || user == "anonymous") list.Add(new("wsNoUser", true));
        if (string.IsNullOrWhiteSpace(p.Title)) list.Add(new("wsNoTitle", true));
        if (!ServerFiles.ProjectModBuilt(ctx, m)) { list.Add(new("wsNotBuilt", true)); return list; }
        var addons = Path.Combine(dir, "addons");
        if (Directory.GetFiles(addons, "*.pbo").Any(f => !Directory.GetFiles(addons, Path.GetFileName(f) + ".*.bisign").Any()))
            list.Add(new("wsNotSigned", true));
        var keys = Path.Combine(dir, "keys");
        if (!Directory.Exists(keys) || Directory.GetFiles(keys, "*.bikey").Length == 0) list.Add(new("wsNoBikey", true));
        var secret = Directory.GetFiles(dir, "*.biprivatekey", SearchOption.AllDirectories);
        if (secret.Length > 0) list.Add(new("wsPrivateKey", true, string.Join(", ", secret.Select(f => Path.GetRelativePath(dir, f)))));
        if (!File.Exists(Path.Combine(dir, "mod.cpp"))) list.Add(new("wsNoModCpp", false));
        if (!string.IsNullOrWhiteSpace(p.Preview))
        {
            var ext = Path.GetExtension(p.Preview).ToLowerInvariant();
            if (!File.Exists(p.Preview)) list.Add(new("wsNoPreview", true, p.Preview));
            else if (ext is not (".png" or ".jpg" or ".jpeg" or ".gif")) list.Add(new("wsPreviewType", true));
            else if (new FileInfo(p.Preview).Length > 1024 * 1024) list.Add(new("wsPreviewBig", true));
        }
        else if (string.IsNullOrEmpty(p.Id)) list.Add(new("wsNoPreviewYet", false));
        // the uploaded folder should hold the packed mod only, not its source
        if (Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Any(f => f.EndsWith(".c", StringComparison.OrdinalIgnoreCase) || Path.GetFileName(f).Equals("config.cpp", StringComparison.OrdinalIgnoreCase)))
            list.Add(new("wsLooseSource", false));
        return list;
    }

    public static void Save(ServerContext ctx, string name, PublishInfo info)
    {
        var m = Project(ctx, name);
        ctx.Update(p =>
        {
            var x = p.Mods.First(y => y.Name == m.Name);
            var keep = x.Publish;
            x.Publish = new PublishInfo
            {
                Id = string.IsNullOrWhiteSpace(info.Id) ? keep?.Id : info.Id.Trim(),
                Title = (info.Title ?? "").Trim(), Description = info.Description ?? "",
                Preview = string.IsNullOrWhiteSpace(info.Preview) ? null : info.Preview.Trim(),
                Visibility = Math.Clamp(info.Visibility, 0, 3), LastUpload = keep?.LastUpload,
            };
        });
    }

    /// <summary>A KeyValues string: backslashes and quotes escaped.</summary>
    private static string Q(string s) => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";

    public static string Vdf(string contentDir, PublishInfo p, string changeNote)
    {
        var sb = new StringBuilder();
        sb.Append("\"workshopitem\"\n{\n");
        void Kv(string k, string v) => sb.Append('\t').Append(Q(k)).Append('\t').Append(Q(v)).Append('\n');
        Kv("appid", DevSetup.DayZAppId);
        Kv("publishedfileid", string.IsNullOrWhiteSpace(p.Id) ? "0" : p.Id!);
        Kv("contentfolder", contentDir);
        if (!string.IsNullOrWhiteSpace(p.Preview)) Kv("previewfile", p.Preview!);
        Kv("visibility", p.Visibility.ToString());
        Kv("title", p.Title);
        // on updates an empty description would wipe the page text, so it is sent only when filled in
        if (!string.IsNullOrWhiteSpace(p.Description)) Kv("description", p.Description);
        Kv("changenote", changeNote);
        sb.Append("}\n");
        return sb.ToString();
    }

    [GeneratedRegex(@"PublishFileID\s+(\d+)", RegexOptions.IgnoreCase)] private static partial Regex IdRx();
    [GeneratedRegex(@"""publishedfileid""\s+""(\d+)""", RegexOptions.IgnoreCase)] private static partial Regex VdfIdRx();

    public static async Task UploadAsync(Job job, ServerContext ctx, string name, string? changeNote)
    {
        var m = Project(ctx, name);
        var blocking = Check(ctx, m).Where(i => i.Blocking).ToList();
        if (blocking.Count > 0) throw new WardenException(blocking[0].Key, blocking[0].Detail);
        var p = Effective(m);
        var dir = Path.GetFullPath(ctx.ModDir(m.Name));
        var vdfDir = Path.Combine(ctx.StateDir, "workshop");
        Directory.CreateDirectory(vdfDir);
        var vdf = Path.Combine(vdfDir, m.Name.TrimStart('@') + ".vdf");
        File.WriteAllText(vdf, Vdf(dir, p, (changeNote ?? "").Trim()), new UTF8Encoding(false));
        job.Log(string.IsNullOrEmpty(p.Id) ? $"Creating a new Workshop item for {m.Name} ({VisName(p.Visibility)})." : $"Updating Workshop item {p.Id} ({m.Name}).");
        await SteamCmd.RunAsync(job, ctx, new List<string> { "+login", ctx.Profile.Steam.User, "+workshop_build_item", vdf, "+quit" });
        var tail = string.Join('\n', job.Lines(Math.Max(0, job.LineCount - 300)));
        if (Regex.IsMatch(tail, @"ERROR!|Failed to update workshop item|Item update failed", RegexOptions.IgnoreCase))
            throw new WardenException("wsFailed", "SteamCMD could not upload the item, see the log.");
        var id = IdRx().Matches(tail).Select(x => x.Groups[1].Value).LastOrDefault(x => x != "0");
        if (id is null && File.Exists(vdf)) { var v = VdfIdRx().Match(File.ReadAllText(vdf)); if (v.Success && v.Groups[1].Value != "0") id = v.Groups[1].Value; }
        ctx.Update(pr =>
        {
            var x = pr.Mods.First(y => y.Name == m.Name);
            x.Publish ??= new PublishInfo();
            if (id != null) x.Publish.Id = id;
            x.Publish.LastUpload = DateTime.Now;
        });
        var final = id ?? p.Id;
        job.Log(final != null ? "Workshop page: https://steamcommunity.com/sharedfiles/filedetails/?id=" + final : "Uploaded.");
        ctx.Log.Ok($"{m.Name} uploaded to the Steam Workshop" + (final != null ? $" (id {final})." : "."));
    }

    private static string VisName(int v) => v switch { 0 => "public", 1 => "friends only", 3 => "unlisted", _ => "hidden" };
}
