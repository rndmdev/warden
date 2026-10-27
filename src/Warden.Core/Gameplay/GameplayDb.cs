using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Warden.Core.DayZ;
using Warden.Core.Server;

namespace Warden.Core.Gameplay;

public sealed record GameplayHistoryItem(string Name, DateTime Time, long Size);

/// <summary>cfggameplay.json of the active mission and the enableCfgGameplayFile switch of the server cfg.</summary>
public static class GameplayDb
{
    public const string FileName = "cfggameplay.json";
    /// <summary>serverDZ.cfg parameters that cfggameplay.json overrides once it is enabled.</summary>
    public static readonly string[] Overridden = { "disablePersonalLight", "lightingConfig", "disableBaseDamage", "disableContainerDamage", "disableRespawnDialog" };
    /// <summary>Lists of mission-relative files the game loads.</summary>
    public static readonly string[] FileLists = { "WorldsData.objectSpawnersArr", "WorldsData.playerRestrictedAreaFiles" };

    public static string FilePath(ServerContext ctx) => Path.Combine(ctx.MissionDir, FileName);

    private static readonly Regex EnableRx = new(@"(?im)^[ \t]*enableCfgGameplayFile[ \t]*=[^;\r\n]*;[^\r\n]*(\r?\n)?");

    /// <summary>Whether the server reads cfggameplay.json (enableCfgGameplayFile = 1 among the extra cfg parameters).</summary>
    public static bool Enabled(ServerContext ctx) =>
        ServerCfg.Parse(ctx.Profile.Settings.Extra ?? "").TryGetValue("enableCfgGameplayFile", out var v)
        && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && d >= 1;

    /// <summary>Sets enableCfgGameplayFile in the extra cfg parameters and regenerates the cfg.</summary>
    public static void SetEnabled(ServerContext ctx, bool on)
    {
        ctx.Store.Update(c =>
        {
            var p = c.Find(ctx.Id) ?? throw new InvalidOperationException("No server profile");
            var extra = EnableRx.Replace(p.Settings.Extra ?? "", "").TrimEnd();
            if (on) extra = (extra.Length > 0 ? extra + "\r\n" : "") + "enableCfgGameplayFile = 1;";
            p.Settings.Extra = extra;
        });
        ServerFiles.WriteConfig(ctx);
        ctx.Log.Info("cfggameplay.json " + (on ? "enabled" : "disabled") + " in the server cfg (enableCfgGameplayFile).");
    }

    /// <summary>Files named in the file lists that are not in the mission folder.</summary>
    public static List<string> MissingFiles(ServerContext ctx, GameplayFile f)
    {
        var missing = new List<string>();
        var root = Path.GetFullPath(ctx.MissionDir);
        foreach (var key in FileLists)
        {
            var leaf = f.Find(key);
            if (leaf == null || leaf.Kind != "array") continue;
            if (JsonNode.Parse(leaf.Literal) is not JsonArray arr) continue;
            foreach (var x in arr)
            {
                if (x is not JsonValue || x.GetValueKind() != System.Text.Json.JsonValueKind.String || x.GetValue<string>() is not string rel || string.IsNullOrWhiteSpace(rel)) continue;
                var full = Path.GetFullPath(Path.Combine(root, rel.Replace('\\', '/').TrimStart('/')));
                if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(full)) missing.Add(rel);
            }
        }
        return missing;
    }

    public static int Save(ServerContext ctx, IReadOnlyDictionary<string, JsonNode?> changes, string? version)
    {
        var path = FilePath(ctx);
        if (!File.Exists(path)) throw new WardenException("lootFileMissing", FileName);
        var f = new GameplayFile(path);
        if (f.Errors.Count > 0) throw new WardenException("badValue", FileName + ": " + string.Join("; ", f.Errors));
        if (version != null && version != f.Version) throw new WardenException("lootFileChanged", $"{FileName} was changed outside the editor. Reload the page.");
        foreach (var (k, v) in changes)
        {
            // file lists: plain relative paths inside the mission
            if (FileLists.Contains(k) && v is JsonArray arr)
                foreach (var x in arr)
                    if (x is not JsonValue || x.GetValueKind() != System.Text.Json.JsonValueKind.String || x.GetValue<string>() is not string s || s.Contains("..") || Path.IsPathRooted(s) || s.IndexOfAny(Path.GetInvalidPathChars()) >= 0)
                        throw new WardenException("badValue", k + ": " + x?.ToJsonString());
        }
        string text;
        try { text = f.Apply(changes); }
        catch (FormatException ex) { throw new WardenException("badValue", ex.Message); }
        if (text == f.Text) return 0;
        SaveHistory(ctx, path);
        f.Write(text);
        ctx.Log.Info($"Gameplay: {FileName} - {changes.Count} value(s) changed.");
        return changes.Count;
    }

    private static string HistoryDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "gameplay-history");

    public static void SaveHistory(ServerContext ctx, string path)
    {
        var dir = HistoryDir(ctx);
        Directory.CreateDirectory(dir);
        File.Copy(path, Path.Combine(dir, $"{DateTime.Now:yyyyMMdd-HHmmss-fff}__{FileName}"), true);
        foreach (var f in new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Skip(50)) try { f.Delete(); } catch { }
    }

    public static List<GameplayHistoryItem> History(ServerContext ctx)
    {
        var dir = HistoryDir(ctx);
        if (!Directory.Exists(dir)) return new();
        return new DirectoryInfo(dir).GetFiles("*__*").OrderByDescending(f => f.Name).Take(100).Select(f =>
        {
            DateTime.TryParseExact(f.Name.Split("__", 2)[0], "yyyyMMdd-HHmmss-fff", null, DateTimeStyles.None, out var t);
            return new GameplayHistoryItem(f.Name, t, f.Length);
        }).ToList();
    }

    public static void Restore(ServerContext ctx, string name)
    {
        var src = Path.Combine(HistoryDir(ctx), Path.GetFileName(name));
        if (!File.Exists(src) || !name.Contains("__")) throw new WardenException("notFound");
        if (new GameplayFile(src).Errors.Count > 0) throw new WardenException("badValue", name);
        var path = FilePath(ctx);
        if (File.Exists(path)) SaveHistory(ctx, path);
        File.Copy(src, path, true);
        ctx.Log.Info($"Gameplay: {FileName} restored from {name}.");
    }
}
