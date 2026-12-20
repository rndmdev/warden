using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Expansion;

public sealed record ExpansionAiStatus(
    bool Detected,
    bool ModPresent,
    bool ModEnabled,
    bool HasAiSettings,
    bool HasPatrolSettings,
    bool HasLocationSettings,
    List<string> Loadouts,
    string ProfilesDir,
    string MissionDir);

public sealed record ExpansionAiFileData(
    string Kind,
    string File,
    string FullPath,
    bool Exists,
    string Content,
    DateTime? Modified);

/// <summary>
/// Auto-detects @DayZ-Expansion-AI and safely reads/writes its JSON configs and loadouts with history backups.
/// </summary>
public static partial class ExpansionAiStore
{
    public const string WorkshopId = "2792982069";

    private static readonly UTF8Encoding Utf8NoBom = new(false);
    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,64}\.json$", RegexOptions.IgnoreCase)]
    private static partial Regex LoadoutFileRx();

    public static string AiSettingsPath(ServerContext ctx) =>
        Path.Combine(ctx.ProfilesPath, "ExpansionMod", "Settings", "AISettings.json");

    public static string PatrolSettingsPath(ServerContext ctx) =>
        Path.Combine(ctx.MissionDir, "expansion", "settings", "AIPatrolSettings.json");

    public static string LocationSettingsPath(ServerContext ctx) =>
        Path.Combine(ctx.MissionDir, "expansion", "settings", "AILocationSettings.json");

    public static string LoadoutsDir(ServerContext ctx) =>
        Path.Combine(ctx.ProfilesPath, "ExpansionMod", "Loadouts");

    public static string HistoryDir(ServerContext ctx) =>
        Path.Combine(ctx.ProfilesPath, "ExpansionMod", ".warden-history");

    private static bool IsExpansionAiMod(ModEntry m) =>
        string.Equals(m.WorkshopId, WorkshopId, StringComparison.OrdinalIgnoreCase)
        || (m.Name?.Contains("Expansion-AI", StringComparison.OrdinalIgnoreCase) ?? false)
        || (m.Name?.Contains("Expansion_AI", StringComparison.OrdinalIgnoreCase) ?? false);

    public static ExpansionAiStatus Detect(ServerContext ctx)
    {
        var matchingMods = ctx.Profile.Mods.Where(IsExpansionAiMod).ToList();
        var serverFolderExists = !string.IsNullOrWhiteSpace(ctx.ServerDir)
            && Directory.Exists(Path.Combine(ctx.ServerDir, "@DayZ-Expansion-AI"));

        var modPresent = matchingMods.Count > 0 || serverFolderExists;
        var modEnabled = matchingMods.Any(m => m.Enabled);

        var hasAi = !string.IsNullOrWhiteSpace(ctx.ServerDir) && File.Exists(AiSettingsPath(ctx));
        var hasPatrols = !string.IsNullOrWhiteSpace(ctx.ServerDir) && File.Exists(PatrolSettingsPath(ctx));
        var hasLocations = !string.IsNullOrWhiteSpace(ctx.ServerDir) && File.Exists(LocationSettingsPath(ctx));

        var loadouts = new List<string>();
        if (!string.IsNullOrWhiteSpace(ctx.ServerDir))
        {
            var ldir = LoadoutsDir(ctx);
            if (Directory.Exists(ldir))
            {
                try
                {
                    loadouts = Directory.EnumerateFiles(ldir, "*.json", SearchOption.TopDirectoryOnly)
                        .Select(Path.GetFileName)
                        .Where(n => !string.IsNullOrEmpty(n) && !n.StartsWith('.'))
                        .Select(n => n!)
                        .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
                        .ToList();
                }
                catch
                {
                    loadouts = new List<string>();
                }
            }
        }

        var detected = modPresent || hasAi || hasPatrols || hasLocations || loadouts.Count > 0;
        return new ExpansionAiStatus(
            detected,
            modPresent,
            modEnabled,
            hasAi,
            hasPatrols,
            hasLocations,
            loadouts,
            ctx.ProfilesPath,
            ctx.MissionDir);
    }

    public static bool IsDetected(ServerContext ctx) => Detect(ctx).Detected;

    public static (string FullPath, string FileName) ResolvePath(ServerContext ctx, string kind, string? file = null)
    {
        var k = (kind ?? "").Trim().ToLowerInvariant();
        return k switch
        {
            "ai" => (Path.GetFullPath(AiSettingsPath(ctx)), "AISettings.json"),
            "patrols" => (Path.GetFullPath(PatrolSettingsPath(ctx)), "AIPatrolSettings.json"),
            "locations" => (Path.GetFullPath(LocationSettingsPath(ctx)), "AILocationSettings.json"),
            "loadout" => ResolveLoadoutPath(ctx, file),
            _ => throw new WardenException("badValue", "Invalid Expansion AI config kind."),
        };
    }

    private static (string FullPath, string FileName) ResolveLoadoutPath(ServerContext ctx, string? file)
    {
        var f = (file ?? "").Trim();
        if (!LoadoutFileRx().IsMatch(f))
            throw new WardenException("badValue", "Invalid loadout file name.");

        var dir = Path.GetFullPath(LoadoutsDir(ctx));
        var full = Path.GetFullPath(Path.Combine(dir, f));
        if (!full.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new WardenException("badValue", "Path escapes Loadouts directory.");
        return (full, f);
    }

    public static ExpansionAiFileData Read(ServerContext ctx, string kind, string? file = null)
    {
        var k = (kind ?? "").Trim().ToLowerInvariant();
        var (full, name) = ResolvePath(ctx, k, file);
        if (!File.Exists(full))
            return new ExpansionAiFileData(k, name, full, false, "", null);
        return new ExpansionAiFileData(k, name, full, true, File.ReadAllText(full, Utf8NoBom), File.GetLastWriteTimeUtc(full));
    }

    public static ExpansionAiFileData Write(ServerContext ctx, string kind, string? file, string jsonText)
    {
        if (string.IsNullOrWhiteSpace(ctx.ServerDir))
            throw new WardenException("noServerExe", "Server folder is not configured.");

        var k = (kind ?? "").Trim().ToLowerInvariant();
        var (full, name) = ResolvePath(ctx, k, file);

        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(jsonText ?? "", new JsonDocumentOptions
            {
                CommentHandling = JsonCommentHandling.Disallow,
                AllowTrailingCommas = false,
            });
        }
        catch (JsonException ex)
        {
            throw new WardenException("badJson", ex.Message);
        }

        string formatted;
        using (doc)
        {
            formatted = JsonSerializer.Serialize(doc.RootElement, PrettyJson).Replace("\r\n", "\n") + "\n";
        }

        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        if (File.Exists(full))
            SaveHistory(ctx, k, name, full);

        var tmp = full + ".tmp";
        File.WriteAllText(tmp, formatted, Utf8NoBom);
        File.Move(tmp, full, overwrite: true);
        ctx.Log.Ok($"Expansion AI config saved: {k}/{name}");
        return new ExpansionAiFileData(k, name, full, true, formatted, File.GetLastWriteTimeUtc(full));
    }

    public static void DeleteLoadout(ServerContext ctx, string? file)
    {
        if (string.IsNullOrWhiteSpace(ctx.ServerDir))
            throw new WardenException("noServerExe", "Server folder is not configured.");

        var (full, name) = ResolveLoadoutPath(ctx, file);
        if (!File.Exists(full)) return;
        SaveHistory(ctx, "loadout", name, full);
        File.Delete(full);
        ctx.Log.Info($"Expansion AI loadout deleted: {name}");
    }

    private static void SaveHistory(ServerContext ctx, string kind, string name, string sourcePath)
    {
        var hdir = HistoryDir(ctx);
        Directory.CreateDirectory(hdir);
        var prefix = $"{kind}_{name}";
        var dst = Path.Combine(hdir, $"{prefix}.{DateTime.UtcNow:yyyyMMdd-HHmmssfff}");
        File.Copy(sourcePath, dst, overwrite: true);
        foreach (var old in new DirectoryInfo(hdir).GetFiles(prefix + ".*")
            .OrderByDescending(f => f.LastWriteTimeUtc)
            .Skip(20))
        {
            try { old.Delete(); } catch { }
        }
    }
}
