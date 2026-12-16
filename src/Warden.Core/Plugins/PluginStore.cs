using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Warden.Core.Bridge;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Plugins;

public sealed record PluginInfo(
    string Id,
    string ModName,
    bool Installed,
    bool Enabled,
    bool Live,
    string? Version,
    List<string> ConfigFiles,
    bool HasConfig);

public sealed record PluginConfigData(string Plugin, string File, bool Exists, string Content, DateTime? Modified);

/// <summary>
/// Discovers Vatra plugins (from configured mods, profiles/Vatra/&lt;Plugin&gt;/ and live @WardenBridge telemetry)
/// and reads/writes their JSON configuration files safely with history backups.
/// </summary>
public static partial class PluginStore
{
    private static readonly UTF8Encoding Utf8NoBom = new(false);
    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private static readonly HashSet<string> ExcludedDirs = new(StringComparer.OrdinalIgnoreCase)
    {
        "Players",
        ".history",
    };

    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,64}$")]
    private static partial Regex PluginIdRx();

    [GeneratedRegex(@"^[A-Za-z0-9_.-]{1,64}$")]
    private static partial Regex SegmentRx();

    public static string RootDir(ServerContext ctx) => Path.Combine(ctx.ProfilesPath, "Vatra");
    public static string HistoryDir(ServerContext ctx) => Path.Combine(RootDir(ctx), ".history");

    public static string NormalizeId(string name)
    {
        var n = (name ?? "").Trim().TrimStart('@');
        if (n.StartsWith("Vatra_", StringComparison.OrdinalIgnoreCase)) n = n[6..];
        return n;
    }

    public static List<PluginInfo> Discover(ServerContext ctx, BridgeService? bridge = null)
    {
        var map = new Dictionary<string, PluginAcc>(StringComparer.OrdinalIgnoreCase);
        PluginAcc GetOrAdd(string id)
        {
            if (!map.TryGetValue(id, out var acc))
            {
                acc = new PluginAcc(id, "@Vatra_" + id);
                map[id] = acc;
            }
            return acc;
        }

        // 1. Mods matching @Vatra_* (skip @Vatra_Items unless it has configs, or include it as mod)
        foreach (var m in ctx.Profile.Mods)
        {
            var raw = m.Name.TrimStart('@');
            if (!raw.StartsWith("Vatra_", StringComparison.OrdinalIgnoreCase)) continue;
            var id = NormalizeId(raw);
            if (!PluginIdRx().IsMatch(id) || ExcludedDirs.Contains(id)) continue;
            var acc = GetOrAdd(id);
            acc.ModName = m.Name;
            acc.Enabled = m.Enabled;
            acc.Installed = m.Kind == ModKind.Project
                ? ServerFiles.ProjectModBuilt(ctx, m) || Directory.Exists(m.Source ?? "")
                : Directory.Exists(Path.Combine(ctx.ModDir(m.Name), "addons"));
        }

        // 2. Existing folders in profiles/Vatra/<Plugin>/
        var root = RootDir(ctx);
        if (Directory.Exists(root))
        {
            foreach (var dir in Directory.GetDirectories(root))
            {
                var name = Path.GetFileName(dir);
                if (name.StartsWith('.') || ExcludedDirs.Contains(name) || !PluginIdRx().IsMatch(name)) continue;
                var acc = GetOrAdd(name);
                acc.ConfigFiles = ListJsonFiles(dir);
            }
        }

        // 3. Live plugins reported by @WardenBridge
        if (bridge != null)
        {
            var snap = bridge.GetSnapshot();
            if (snap.Online)
            {
                foreach (var lp in snap.Plugins)
                {
                    var id = NormalizeId(lp.Id);
                    if (!PluginIdRx().IsMatch(id) || ExcludedDirs.Contains(id)) continue;
                    var acc = GetOrAdd(id);
                    acc.Live = true;
                    acc.Version = string.IsNullOrWhiteSpace(lp.Version) ? acc.Version : lp.Version.Trim();
                }
            }
        }

        // Fill ConfigFiles for mods whose folder exists on disk even if step 2 already scanned
        foreach (var acc in map.Values)
        {
            var dir = Path.Combine(root, acc.Id);
            if (acc.ConfigFiles.Count == 0 && Directory.Exists(dir))
                acc.ConfigFiles = ListJsonFiles(dir);
        }

        return map.Values
            .OrderBy(x => string.Equals(x.Id, "Core", StringComparison.OrdinalIgnoreCase) ? 0 : 1)
            .ThenBy(x => x.Id, StringComparer.OrdinalIgnoreCase)
            .Select(x => new PluginInfo(x.Id, x.ModName, x.Installed, x.Enabled, x.Live, x.Version, x.ConfigFiles, x.ConfigFiles.Count > 0))
            .ToList();
    }

    private static List<string> ListJsonFiles(string dir)
    {
        try
        {
            return Directory.EnumerateFiles(dir, "*.json", SearchOption.AllDirectories)
                .Select(f => Path.GetRelativePath(dir, f).Replace('\\', '/'))
                .Where(rel => !rel.Split('/').Any(seg => seg.StartsWith('.')))
                .OrderBy(rel => rel, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
        catch
        {
            return new List<string>();
        }
    }

    public static string ResolveConfigPath(ServerContext ctx, string pluginId, string file)
    {
        pluginId = (pluginId ?? "").Trim();
        if (!PluginIdRx().IsMatch(pluginId) || ExcludedDirs.Contains(pluginId))
            throw new WardenException("badValue", "Invalid plugin id.");

        file = (file ?? "config.json").Trim().Replace('\\', '/').TrimStart('/');
        if (file.Length == 0 || file.Length > 128 || !file.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
            throw new WardenException("badValue", "Invalid config file name.");

        var segments = file.Split('/');
        foreach (var seg in segments)
        {
            if (seg is "." or ".." || !SegmentRx().IsMatch(seg))
                throw new WardenException("badValue", "Invalid config path.");
        }

        var pluginDir = Path.GetFullPath(Path.Combine(RootDir(ctx), pluginId));
        var full = Path.GetFullPath(Path.Combine(pluginDir, string.Join(Path.DirectorySeparatorChar, segments)));
        if (!full.StartsWith(pluginDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new WardenException("badValue", "Path escapes plugin directory.");
        return full;
    }

    public static PluginConfigData ReadConfig(ServerContext ctx, string pluginId, string file = "config.json")
    {
        var path = ResolveConfigPath(ctx, pluginId, file);
        var normFile = (file ?? "config.json").Trim().Replace('\\', '/').TrimStart('/');
        if (!File.Exists(path))
            return new PluginConfigData(pluginId, normFile, false, "", null);
        return new PluginConfigData(pluginId, normFile, true, File.ReadAllText(path, Utf8NoBom), File.GetLastWriteTimeUtc(path));
    }

    public static PluginConfigData WriteConfig(ServerContext ctx, string pluginId, string file, string jsonText)
    {
        if (string.IsNullOrWhiteSpace(ctx.ServerDir))
            throw new WardenException("noServerExe", "Server folder is not configured.");
        var path = ResolveConfigPath(ctx, pluginId, file);
        var normFile = (file ?? "config.json").Trim().Replace('\\', '/').TrimStart('/');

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

        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        if (File.Exists(path))
            SaveHistory(ctx, pluginId, normFile, path);

        var tmp = path + ".tmp";
        File.WriteAllText(tmp, formatted, Utf8NoBom);
        File.Move(tmp, path, overwrite: true);
        ctx.Log.Ok($"Plugin config saved: {pluginId}/{normFile}");
        return new PluginConfigData(pluginId, normFile, true, formatted, File.GetLastWriteTimeUtc(path));
    }

    public static PluginConfigData EnsureDefaultCoreConfig(ServerContext ctx)
    {
        var cur = ReadConfig(ctx, "Core", "config.json");
        if (cur.Exists) return cur;
        var defaults = new
        {
            schemaVersion = 1,
            debugMode = false,
            autosaveIntervalSec = 300,
            currencyName = "Vatra",
            defaultLanguage = "uk",
            startingBalance = 0,
            enabledModules = Array.Empty<string>(),
        };
        return WriteConfig(ctx, "Core", "config.json", JsonSerializer.Serialize(defaults, ConfigStore.Json));
    }

    private static void SaveHistory(ServerContext ctx, string pluginId, string normFile, string sourcePath)
    {
        var hdir = Path.Combine(HistoryDir(ctx), pluginId);
        Directory.CreateDirectory(hdir);
        var safePrefix = normFile.Replace('/', '_');
        var dst = Path.Combine(hdir, $"{safePrefix}.{DateTime.UtcNow:yyyyMMdd-HHmmssfff}");
        File.Copy(sourcePath, dst, overwrite: true);
        foreach (var old in new DirectoryInfo(hdir).GetFiles(safePrefix + ".*")
            .OrderByDescending(f => f.LastWriteTimeUtc)
            .Skip(20))
        {
            try { old.Delete(); } catch { }
        }
    }

    private sealed class PluginAcc
    {
        public string Id { get; }
        public string ModName { get; set; }
        public bool Installed { get; set; }
        public bool Enabled { get; set; }
        public bool Live { get; set; }
        public string? Version { get; set; }
        public List<string> ConfigFiles { get; set; } = new();

        public PluginAcc(string id, string modName)
        {
            Id = id;
            ModName = modName;
        }
    }
}
