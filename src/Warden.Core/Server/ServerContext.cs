using Warden.Core.Config;

namespace Warden.Core.Server;

/// <summary>Resolved paths and services for one server profile.</summary>
public sealed class ServerContext
{
    private readonly ConfigStore _store;

    public string Id { get; }
    public WardenLog Log { get; }

    public ServerContext(ConfigStore store, string id)
    {
        _store = store;
        Id = id;
        StateDir = store.StateDir(id);
        Log = new WardenLog(Path.Combine(StateDir, "warden.log"));
    }

    public ServerProfile Profile => _store.Current.Find(Id) ?? throw new InvalidOperationException($"Server profile '{Id}' not found.");
    public ConfigStore Store => _store;

    public ServerProfile Update(Action<ServerProfile> change)
    {
        _store.Update(c =>
        {
            var p = c.Find(Id) ?? throw new InvalidOperationException($"Server profile '{Id}' not found.");
            change(p);
        });
        return Profile;
    }

    public string StateDir { get; }
    public string ServerDir => Profile.ServerDir;
    public string ExePath => Path.Combine(ServerDir, Profile.Executable);
    public string ProfilesPath => Rooted(Profile.ProfilesDir, ServerDir);
    public string ConfigPath => Path.Combine(ServerDir, Profile.ConfigFile);
    public string DevConfigName => Path.GetFileNameWithoutExtension(Profile.ConfigFile) + ".dev.cfg";
    public string BattlEyeDir => Path.Combine(ServerDir, "battleye");
    public string MissionsDir => Path.Combine(ServerDir, "mpmissions");
    public string KeysDir => Path.Combine(ServerDir, "keys");
    public string BackupDir => string.IsNullOrWhiteSpace(Profile.Backups.Dir) ? Path.Combine(StateDir, "backups") : Profile.Backups.Dir;
    public string WorkshopDir => string.IsNullOrWhiteSpace(Profile.Steam.WorkshopDir) ? Path.Combine(StateDir, "workshop") : Profile.Steam.WorkshopDir;
    public string SigningKeysDir => string.IsNullOrWhiteSpace(Profile.Dev.KeysDir) ? Path.Combine(StateDir, "keys") : Profile.Dev.KeysDir;
    public string CfgHistoryDir => Path.Combine(StateDir, "cfg-history");
    public string Template => ServerCfgValue("template") ?? "dayzOffline.chernarusplus";
    public string MissionDir => Path.Combine(MissionsDir, Template);

    public string? ServerCfgValue(string key) =>
        DayZ.ServerCfg.Effective(Profile.Settings).TryGetValue(key, out var v) ? v : null;

    public string ModDir(string name) => Path.Combine(ServerDir, name);

    private static string Rooted(string p, string baseDir) => Path.IsPathRooted(p) ? p : Path.Combine(baseDir, p);
}
