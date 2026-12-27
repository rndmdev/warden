using System.Text.Json;
using System.Text.Json.Serialization;

namespace Warden.Core.Bridge;

/// <summary>DayZ Enforce JsonSerializer serializes bool as 0/1 instead of true/false.</summary>
public sealed class EnforceBoolConverter : JsonConverter<bool>
{
    public override bool Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) => reader.TokenType switch
    {
        JsonTokenType.True => true,
        JsonTokenType.False => false,
        JsonTokenType.Number => reader.TryGetInt64(out var n) ? n != 0 : reader.GetDouble() != 0,
        JsonTokenType.String => reader.GetString()?.Trim() is { } s && (s == "1" || s.Equals("true", StringComparison.OrdinalIgnoreCase)),
        _ => throw new JsonException($"Cannot convert {reader.TokenType} to bool."),
    };

    public override void Write(Utf8JsonWriter writer, bool value, JsonSerializerOptions options) => writer.WriteBooleanValue(value);
}

public static class BridgeModelsJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        Converters = { new EnforceBoolConverter() },
    };
}

public sealed record BridgePlayer(
    string SteamId,
    string Name,
    string Pos,
    double Health,
    double Blood,
    bool Alive,
    double? Shock = null,
    double? Energy = null,
    double? Water = null,
    double? Temp = null,
    int? BleedCount = null,
    double? Stamina = null,
    bool? Unconscious = null,
    int? BrokenLegs = null,
    bool? InVehicle = null,
    string? VehicleType = null,
    string? HandsItem = null,
    int? HandsAmmo = null,
    double? HeightAboveGround = null);

public sealed class BridgeItemNode
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Slot { get; set; } = "";
    public double Health { get; set; } = 1.0;
    public int HealthLevel { get; set; }
    public double Qty { get; set; }
    public double QtyMax { get; set; }
    public int Ammo { get; set; } = -1;
    public int AmmoMax { get; set; } = -1;
    public double Wet { get; set; }
    public List<BridgeItemNode> Attachments { get; set; } = new();
    public List<BridgeItemNode> Cargo { get; set; } = new();
}

public sealed class BridgePlayerSnapshot
{
    public string SteamId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Reason { get; set; } = "";
    public string Pos { get; set; } = "";
    public double Health { get; set; }
    public double Blood { get; set; }
    public double Shock { get; set; }
    public double Energy { get; set; }
    public double Water { get; set; }
    public double Temp { get; set; }
    public int BleedCount { get; set; }
    public double Stamina { get; set; }
    public bool Alive { get; set; }
    public bool Unconscious { get; set; }
    public int BrokenLegs { get; set; }
    public bool InVehicle { get; set; }
    public string VehicleType { get; set; } = "";
    public BridgeItemNode? Hands { get; set; }
    public List<BridgeItemNode> Equipment { get; set; } = new();
    public int TotalItems { get; set; }
    public int WeaponsCount { get; set; }
    public DateTime CapturedAtUtc { get; set; }
}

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
    public bool Cancelled { get; set; }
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

public sealed class BridgeWorldObject
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Kind { get; set; } = "container";
    public string Pos { get; set; } = "";
    public double Health01 { get; set; } = 1.0;
    public int ItemCount { get; set; }
    public bool Locked { get; set; }
    public double FlagHeight { get; set; } = -1.0;

    public bool TryGetXZ(out double x, out double z)
    {
        x = 0; z = 0;
        if (string.IsNullOrWhiteSpace(Pos)) return false;
        var parts = Pos.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 3) return false;
        return double.TryParse(parts[0], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x)
            && double.TryParse(parts[2], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out z);
    }
}

public sealed class BridgeWorldBasesPayload
{
    public int TotalTracked { get; set; }
    public List<BridgeWorldObject> Objects { get; set; } = new();
    public DateTime CapturedAtUtc { get; set; }
}

public sealed class BridgeContainerSnapshot
{
    public string ContainerId { get; set; } = "";
    public string Type { get; set; } = "";
    public string Pos { get; set; } = "";
    public double Health01 { get; set; } = 1.0;
    public int TotalItems { get; set; }
    public BridgeItemNode? Root { get; set; }
    public DateTime CapturedAtUtc { get; set; }
}

public sealed class BridgeBaseEvent
{
    public string Kind { get; set; } = "";
    public string SteamId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string ObjId { get; set; } = "";
    public string ObjType { get; set; } = "";
    public string ItemType { get; set; } = "";
    public int ItemQty { get; set; } = 1;
    public string Pos { get; set; } = "";
}

public sealed class BridgeBaseEventsBatch
{
    public List<BridgeBaseEvent> Events { get; set; } = new();
}

public sealed class BridgeCombatEvent
{
    public string Kind { get; set; } = "kill";
    public string KillerSteamId { get; set; } = "";
    public string KillerName { get; set; } = "";
    public string VictimSteamId { get; set; } = "";
    public string VictimName { get; set; } = "";
    public string WeaponType { get; set; } = "";
    public double DistanceM { get; set; }
    public string KillerPos { get; set; } = "";
    public string VictimPos { get; set; } = "";
}

public sealed class BridgeCombatBatch
{
    public List<BridgeCombatEvent> Events { get; set; } = new();
}
