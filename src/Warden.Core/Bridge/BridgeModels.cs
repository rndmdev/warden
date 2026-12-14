namespace Warden.Core.Bridge;

public sealed record BridgePlayer(
    string SteamId,
    string Name,
    string Pos,
    double Health,
    double Blood,
    bool Alive);

public sealed record BridgePluginTelemetry(
    string Id,
    string Version,
    string ConfigDir);

public sealed class BridgeHeartbeat
{
    public string? BridgeVersion { get; set; }
    public double? ServerFps { get; set; }
    public string? GameTime { get; set; }
    public int? EntitiesCount { get; set; }
    public List<BridgePlayer>? Players { get; set; }
    public List<BridgePluginTelemetry>? Plugins { get; set; }
}

public sealed class BridgeCommand
{
    public string Id { get; set; } = "";
    public string Cmd { get; set; } = "";
    public string Plugin { get; set; } = "";
    public string Payload { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public bool Dispatched { get; set; }
    public bool Acked { get; set; }
    public bool Ok { get; set; }
    public string? ResultMessage { get; set; }
    public DateTime? AckedAt { get; set; }
}

public sealed class BridgeAck
{
    public string Id { get; set; } = "";
    public bool Ok { get; set; }
    public string? Message { get; set; }
}

public sealed class BridgeModConfig
{
    public int SchemaVersion { get; set; } = 1;
    public bool Enabled { get; set; } = true;
    public string Endpoint { get; set; } = "";
    public string Token { get; set; } = "";
    public int HeartbeatIntervalSec { get; set; } = 5;
    public int PollIntervalSec { get; set; } = 2;
    public bool DebugMode { get; set; }
}

public sealed record BridgeSnapshot(
    bool Online,
    DateTime? LastHeartbeat,
    string? BridgeVersion,
    double? ServerFps,
    string? GameTime,
    int? EntitiesCount,
    List<BridgePlayer> Players,
    List<BridgePluginTelemetry> Plugins,
    List<BridgeCommand> Commands);
