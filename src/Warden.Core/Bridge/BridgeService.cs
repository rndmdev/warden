using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Warden.Core.Config;
using Warden.Core.Roster;
using Warden.Core.Server;

namespace Warden.Core.Bridge;

/// <summary>
/// Manages the HTTP bridge state for @WardenBridge: per-server secret token, live telemetry,
/// persisted player inventory snapshots, command queue with TTL &amp; acknowledgements,
/// and generating profiles/WardenBridge/config.json.
/// </summary>
public sealed class BridgeService
{
    private const int MaxHistory = 50;
    private static readonly TimeSpan OnlineWindow = TimeSpan.FromSeconds(20);

    private readonly ServerContext _ctx;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();

    private string? _token;
    private DateTime? _lastHeartbeat;
    private string? _bridgeVersion;
    private double? _serverFps;
    private string? _gameTime;
    private int? _entitiesCount;
    private List<BridgePlayer> _players = new();
    private List<BridgePluginTelemetry> _plugins = new();
    private readonly List<BridgeCommand> _commands = new();
    private readonly Dictionary<string, BridgePlayerSnapshot> _snapshots = new(StringComparer.OrdinalIgnoreCase);

    public BridgeService(ServerContext ctx, Func<DateTime>? utcNow = null)
    {
        _ctx = ctx;
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
    }

    public string TokenFilePath => Path.Combine(_ctx.StateDir, "bridge.json");
    public string ModConfigPath => Path.Combine(_ctx.ProfilesPath, "WardenBridge", "config.json");
    public string SnapshotsDir => Path.Combine(_ctx.StateDir, "players", "snapshots");

    private sealed class TokenFile
    {
        public string Token { get; set; } = "";
    }

    public string EnsureToken()
    {
        lock (_lock)
        {
            if (!string.IsNullOrEmpty(_token)) return _token;
            if (File.Exists(TokenFilePath))
            {
                try
                {
                    var loaded = JsonSerializer.Deserialize<TokenFile>(File.ReadAllText(TokenFilePath), ConfigStore.Json);
                    if (loaded != null && !string.IsNullOrWhiteSpace(loaded.Token))
                    {
                        _token = loaded.Token.Trim();
                        return _token;
                    }
                }
                catch { }
            }
            _token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
            Directory.CreateDirectory(Path.GetDirectoryName(TokenFilePath)!);
            var tmp = TokenFilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(new TokenFile { Token = _token }, ConfigStore.Json) + "\n", new UTF8Encoding(false));
            File.Move(tmp, TokenFilePath, overwrite: true);
            return _token;
        }
    }

    public bool VerifyToken(string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate)) return false;
        var expected = EnsureToken();
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(candidate.Trim()),
            Encoding.UTF8.GetBytes(expected));
    }

    public void RecordHeartbeat(BridgeHeartbeat hb)
    {
        lock (_lock)
        {
            _lastHeartbeat = _utcNow();
            _bridgeVersion = string.IsNullOrWhiteSpace(hb.BridgeVersion) ? _bridgeVersion : hb.BridgeVersion.Trim();
            _serverFps = hb.ServerFps;
            _gameTime = hb.GameTime;
            _entitiesCount = hb.EntitiesCount;
            _players = hb.Players != null ? new List<BridgePlayer>(hb.Players) : new List<BridgePlayer>();
            _plugins = hb.Plugins != null ? new List<BridgePluginTelemetry>(hb.Plugins) : new List<BridgePluginTelemetry>();
        }
    }

    public bool RecordPlayerSnapshot(BridgePlayerSnapshot snap)
    {
        if (snap is null || string.IsNullOrWhiteSpace(snap.SteamId)) return false;
        var steamId = snap.SteamId.Trim();
        if (!BeText.IsSteam64(steamId)) return false;

        snap.SteamId = steamId;
        snap.CapturedAtUtc = _utcNow();
        snap.Equipment ??= new List<BridgeItemNode>();

        lock (_lock)
        {
            _snapshots[steamId] = snap;
        }

        try
        {
            Directory.CreateDirectory(SnapshotsDir);
            var path = Path.Combine(SnapshotsDir, steamId + ".json");
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(snap, ConfigStore.Json) + "\n", new UTF8Encoding(false));
            File.Move(tmp, path, overwrite: true);
        }
        catch (Exception ex)
        {
            _ctx.Log.Warn($"Failed to persist player snapshot {steamId}: {ex.Message}");
        }
        return true;
    }

    public BridgePlayerSnapshot? GetPlayerSnapshot(string steam64)
    {
        if (string.IsNullOrWhiteSpace(steam64)) return null;
        steam64 = steam64.Trim();
        if (!BeText.IsSteam64(steam64)) return null;

        lock (_lock)
        {
            if (_snapshots.TryGetValue(steam64, out var cached)) return cached;
        }

        var path = Path.Combine(SnapshotsDir, steam64 + ".json");
        if (!File.Exists(path)) return null;
        try
        {
            var snap = JsonSerializer.Deserialize<BridgePlayerSnapshot>(File.ReadAllText(path), BridgeModelsJson.Options);
            if (snap != null)
            {
                lock (_lock) _snapshots[steam64] = snap;
            }
            return snap;
        }
        catch
        {
            return null;
        }
    }

    public Dictionary<string, BridgePlayerSnapshot> GetAllPlayerSnapshots()
    {
        var result = new Dictionary<string, BridgePlayerSnapshot>(StringComparer.OrdinalIgnoreCase);
        if (Directory.Exists(SnapshotsDir))
        {
            foreach (var file in Directory.GetFiles(SnapshotsDir, "*.json"))
            {
                var id = Path.GetFileNameWithoutExtension(file);
                if (!BeText.IsSteam64(id)) continue;
                var snap = GetPlayerSnapshot(id);
                if (snap != null) result[id] = snap;
            }
        }
        lock (_lock)
        {
            foreach (var kv in _snapshots) result[kv.Key] = kv.Value;
        }
        return result;
    }

    public BridgeCommand Enqueue(string cmd, string plugin = "", string payload = "", int ttlSec = 60)
    {
        cmd = (cmd ?? "").Trim();
        if (cmd.Length == 0) throw new WardenException("badValue", "Command cannot be empty.");
        ttlSec = Math.Clamp(ttlSec, 5, 3600);
        var now = _utcNow();
        var item = new BridgeCommand
        {
            Id = Guid.NewGuid().ToString("N")[..12],
            Cmd = cmd,
            Plugin = (plugin ?? "").Trim(),
            Payload = payload ?? "",
            CreatedAt = now,
            ExpiresAt = now.AddSeconds(ttlSec),
        };
        lock (_lock)
        {
            _commands.Add(item);
            if (_commands.Count > MaxHistory)
                _commands.RemoveRange(0, _commands.Count - MaxHistory);
        }
        return item;
    }

    public async Task<BridgeCommand> EnqueueAndWaitAsync(string cmd, string plugin = "", string payload = "", int waitMs = 3500, CancellationToken ct = default)
    {
        var item = Enqueue(cmd, plugin, payload);
        var deadline = DateTime.UtcNow.AddMilliseconds(Math.Clamp(waitMs, 150, 15000));
        while (DateTime.UtcNow < deadline)
        {
            if (ct.IsCancellationRequested) break;
            lock (_lock)
            {
                var cur = _commands.FirstOrDefault(x => x.Id == item.Id);
                if (cur != null && cur.Acked) return CloneCommand(cur);
            }
            try { await Task.Delay(150, ct); } catch (OperationCanceledException) { break; }
        }
        lock (_lock)
        {
            var cur = _commands.FirstOrDefault(x => x.Id == item.Id);
            if (cur != null && !cur.Acked)
            {
                if (!cur.Dispatched)
                {
                    cur.Cancelled = true;
                    cur.ResultMessage = "Timed out before dispatch (cancelled)";
                }
                else
                {
                    cur.ResultMessage = "Dispatched to server, awaiting confirmation";
                }
            }
            return CloneCommand(cur ?? item);
        }
    }

    private static BridgeCommand CloneCommand(BridgeCommand c) => new()
    {
        Id = c.Id,
        Cmd = c.Cmd,
        Plugin = c.Plugin,
        Payload = c.Payload,
        CreatedAt = c.CreatedAt,
        ExpiresAt = c.ExpiresAt,
        Dispatched = c.Dispatched,
        Cancelled = c.Cancelled,
        Acked = c.Acked,
        Ok = c.Ok,
        ResultMessage = c.ResultMessage,
        AckedAt = c.AckedAt,
    };

    public List<BridgeCommand> PollPending(int max = 10)
    {
        max = Math.Clamp(max, 1, 50);
        var now = _utcNow();
        lock (_lock)
        {
            var pending = new List<BridgeCommand>();
            foreach (var c in _commands)
            {
                if (c.Acked || c.Dispatched || c.Cancelled || c.ExpiresAt <= now) continue;
                c.Dispatched = true;
                pending.Add(new BridgeCommand
                {
                    Id = c.Id,
                    Cmd = c.Cmd,
                    Plugin = c.Plugin,
                    Payload = c.Payload,
                    CreatedAt = c.CreatedAt,
                    ExpiresAt = c.ExpiresAt,
                    Dispatched = true,
                });
                if (pending.Count >= max) break;
            }
            return pending;
        }
    }

    public bool Ack(BridgeAck ack)
    {
        if (string.IsNullOrWhiteSpace(ack.Id)) return false;
        var now = _utcNow();
        lock (_lock)
        {
            var c = _commands.FirstOrDefault(x => string.Equals(x.Id, ack.Id.Trim(), StringComparison.OrdinalIgnoreCase));
            if (c is null) return false;
            c.Acked = true;
            c.Ok = ack.Ok;
            c.ResultMessage = ack.Message;
            c.AckedAt = now;
            return true;
        }
    }

    public BridgeSnapshot GetSnapshot()
    {
        var now = _utcNow();
        lock (_lock)
        {
            var online = _lastHeartbeat != null && (now - _lastHeartbeat.Value) <= OnlineWindow;
            var cmds = _commands.Select(CloneCommand).Reverse().ToList();
            return new BridgeSnapshot(
                online,
                _lastHeartbeat,
                _bridgeVersion,
                _serverFps,
                _gameTime,
                _entitiesCount,
                new List<BridgePlayer>(_players),
                new List<BridgePluginTelemetry>(_plugins),
                cmds);
        }
    }

    public (bool Exists, bool Configured, string Path) ModConfigStatus(int panelPort)
    {
        var path = ModConfigPath;
        if (!File.Exists(path)) return (false, false, path);
        try
        {
            var cfg = JsonSerializer.Deserialize<BridgeModConfig>(File.ReadAllText(path), BridgeModelsJson.Options);
            if (cfg is null) return (true, false, path);
            var expectedEndpoint = $"http://127.0.0.1:{panelPort}/api/bridge";
            var ok = cfg.Enabled
                     && string.Equals(cfg.Endpoint.TrimEnd('/'), expectedEndpoint, StringComparison.OrdinalIgnoreCase)
                     && VerifyToken(cfg.Token);
            return (true, ok, path);
        }
        catch
        {
            return (true, false, path);
        }
    }

    public string WriteModConfig(int panelPort)
    {
        if (string.IsNullOrWhiteSpace(_ctx.ServerDir))
            throw new WardenException("noServerExe", "Server folder is not configured.");
        var token = EnsureToken();
        var path = ModConfigPath;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var cfg = new BridgeModConfig
        {
            SchemaVersion = 1,
            Enabled = true,
            Endpoint = $"http://127.0.0.1:{panelPort}/api/bridge",
            Token = token,
            HeartbeatIntervalSec = 5,
            PollIntervalSec = 2,
            DebugMode = false,
        };
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(cfg, ConfigStore.Json) + "\n", new UTF8Encoding(false));
        File.Move(tmp, path, overwrite: true);
        _ctx.Log.Ok($"WardenBridge config written to {path}");
        return path;
    }
}
