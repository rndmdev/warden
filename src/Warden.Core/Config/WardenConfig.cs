using System.Text.Json.Serialization;

namespace Warden.Core.Config;

/// <summary>Top-level Warden configuration (data/warden.json).</summary>
public sealed class WardenConfig
{
    public int ConfigVersion { get; set; } = 1;
    public string Language { get; set; } = "uk";
    public int PanelPort { get; set; } = 8070;
    public string ActiveServer { get; set; } = "main";
    /// <summary>Item tooltips may download pictures from DayZ Wiki (cached in the data folder).</summary>
    public bool ItemImagesFromWiki { get; set; } = true;
    public List<ServerProfile> Servers { get; set; } = new();

    public ServerProfile? Find(string? id) =>
        Servers.FirstOrDefault(s => string.Equals(s.Id, id ?? ActiveServer, StringComparison.OrdinalIgnoreCase));
}

/// <summary>One DayZ server managed by Warden.</summary>
public sealed class ServerProfile
{
    public string Id { get; set; } = "main";
    public string Name { get; set; } = "DayZ Server";

    /// <summary>Folder with DayZServer_x64.exe.</summary>
    public string ServerDir { get; set; } = "";
    public string Executable { get; set; } = OperatingSystem.IsWindows() ? "DayZServer_x64.exe" : "DayZServer";
    public string ConfigFile { get; set; } = "serverWarden.cfg";
    public string ProfilesDir { get; set; } = "profiles";
    public int Port { get; set; } = 2302;
    /// <summary>Address players connect to (IP or domain, without the port); shown on the dashboard.</summary>
    public string PublicAddress { get; set; } = "";
    public List<string> ExtraArgs { get; set; } = new() { "-dologs", "-adminlog", "-netlog", "-freezecheck" };

    /// <summary>"normal" (BattlEye, signatures) or "dev" (file patching, no BattlEye).</summary>
    public string Mode { get; set; } = "normal";

    /// <summary>The DayZ console window on Windows: "minimized" (default), "hidden" or "normal". Its text is shown in Warden.</summary>
    public string ConsoleWindow { get; set; } = "minimized";

    public int StopTimeoutSec { get; set; } = 60;
    public int CrashRestartDelaySec { get; set; } = 10;
    public int MaxQuickCrashes { get; set; } = 3;

    public SteamConfig Steam { get; set; } = new();
    public List<ModEntry> Mods { get; set; } = new();
    public DayZSettings Settings { get; set; } = new();
    public RestartConfig Restart { get; set; } = new();
    public BackupConfig Backups { get; set; } = new();
    public DevConfig Dev { get; set; } = new();
    public double ModsCheckHours { get; set; } = 1;
}

public sealed class SteamConfig
{
    public string SteamCmdPath { get; set; } = "";
    public string User { get; set; } = "";
    public string ServerAppId { get; set; } = "223350";
    public string WorkshopDir { get; set; } = "";
}

[JsonConverter(typeof(JsonStringEnumConverter<ModKind>))]
public enum ModKind { Workshop, ServerOnly, Project }

public sealed class ModEntry
{
    /// <summary>Folder name on the server, e.g. "@CF".</summary>
    public string Name { get; set; } = "";
    public string? WorkshopId { get; set; }
    public ModKind Kind { get; set; } = ModKind.Workshop;
    public bool Enabled { get; set; } = true;
    /// <summary>Project mods: run as -serverMod only (not sent to clients).</summary>
    public bool ServerOnly { get; set; }
    /// <summary>Project mods: source folder (contains config.cpp).</summary>
    public string? Source { get; set; }
    /// <summary>Project mods: the Steam Workshop item this mod is published as.</summary>
    public PublishInfo? Publish { get; set; }
}

public sealed class PublishInfo
{
    public string? Id { get; set; }
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    /// <summary>Preview picture (png/jpg, under 1 MB).</summary>
    public string? Preview { get; set; }
    /// <summary>0 public, 1 friends only, 2 hidden, 3 unlisted.</summary>
    public int Visibility { get; set; } = 2;
    public DateTime? LastUpload { get; set; }
}

public sealed class RestartConfig
{
    public List<string> Times { get; set; } = new();
    public double EveryHours { get; set; }
    public List<int> WarnMinutes { get; set; } = new() { 10, 5, 3 };
    public int KickMinutes { get; set; } = 2;
    public string Message { get; set; } = "Рестарт сервера через {m} хв.";
    public string KickMessage { get; set; } = "Рестарт сервера. Зайдіть знову за кілька хвилин.";
    public int RconPort { get; set; } = 2310;
}

public sealed class BackupConfig
{
    public string Dir { get; set; } = "";
    public int Keep { get; set; } = 20;
    public double EveryHours { get; set; }
    public bool OnStart { get; set; } = true;
}

public sealed class DevConfig
{
    public string DayZToolsDir { get; set; } = "";
    public string ClientDir { get; set; } = "";
    public string ClientName { get; set; } = "Warden_Dev";
    public string KeyName { get; set; } = "WARDEN";
    public string KeysDir { get; set; } = "";
    /// <summary>The work drive was mounted from Warden: mount it again when Warden starts (subst drives are gone after a reboot).</summary>
    public bool KeepWorkDrive { get; set; }
}

/// <summary>Typed DayZ server settings; serverXXX.cfg is generated from them.</summary>
public sealed class DayZSettings
{
    public Dictionary<string, string> Values { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string Extra { get; set; } = "";
}
