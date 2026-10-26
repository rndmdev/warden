using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Warden.Core.Config;

/// <summary>Loads and saves warden.json atomically. All access goes through one lock.</summary>
public sealed class ConfigStore
{
    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    private readonly object _lock = new();
    private WardenConfig _config;

    public string DataDir { get; }
    public string ConfigPath => Path.Combine(DataDir, "warden.json");

    public ConfigStore(string dataDir)
    {
        DataDir = dataDir;
        Directory.CreateDirectory(dataDir);
        _config = Load();
    }

    public WardenConfig Current { get { lock (_lock) return _config; } }

    private WardenConfig Load()
    {
        if (!File.Exists(ConfigPath)) return new WardenConfig();
        var text = File.ReadAllText(ConfigPath);
        return JsonSerializer.Deserialize<WardenConfig>(text, Json) ?? new WardenConfig();
    }

    /// <summary>Applies a change and saves. Returns the updated config.</summary>
    public WardenConfig Update(Action<WardenConfig> change)
    {
        lock (_lock)
        {
            // work on a deep copy so a failed change leaves the current config untouched
            var copy = JsonSerializer.Deserialize<WardenConfig>(JsonSerializer.Serialize(_config, Json), Json)!;
            change(copy);
            Save(copy);
            _config = copy;
            return copy;
        }
    }

    private void Save(WardenConfig cfg)
    {
        var tmp = ConfigPath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(cfg, Json));
        if (File.Exists(ConfigPath)) File.Copy(ConfigPath, ConfigPath + ".bak", overwrite: true);
        File.Move(tmp, ConfigPath, overwrite: true);
    }

    /// <summary>Per-server state folder (stats, jobs, history...).</summary>
    public string StateDir(string serverId)
    {
        var d = Path.Combine(DataDir, "servers", serverId);
        Directory.CreateDirectory(d);
        return d;
    }
}
