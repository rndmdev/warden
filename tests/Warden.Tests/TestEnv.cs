using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Tests;

/// <summary>A throwaway Warden data folder + fake server folder.</summary>
public sealed class TestEnv : IDisposable
{
    public string Root { get; } = Path.Combine(Path.GetTempPath(), "warden-test-" + Guid.NewGuid().ToString("N")[..8]);
    public string ServerDir => Path.Combine(Root, "server");
    public ConfigStore Store { get; }
    public ServerContext Ctx { get; }

    public TestEnv(Action<ServerProfile>? setup = null)
    {
        Directory.CreateDirectory(ServerDir);
        Directory.CreateDirectory(Path.Combine(ServerDir, "mpmissions", "dayzOffline.chernarusplus", "storage_1"));
        File.WriteAllText(Path.Combine(ServerDir, "mpmissions", "dayzOffline.chernarusplus", "storage_1", "data.bin"), "world");
        Store = new ConfigStore(Path.Combine(Root, "data"));
        var p = new ServerProfile { Id = "main", ServerDir = ServerDir, Executable = "DayZServer" };
        setup?.Invoke(p);
        Store.Update(c => { c.Servers.Add(p); c.ActiveServer = "main"; });
        Ctx = new ServerContext(Store, "main");
    }

    /// <summary>Writes a fake server: a script that runs until killed (or exits with a code when asked).</summary>
    public void FakeServer(string body = "trap 'exit 0' INT TERM\nwhile true; do sleep 0.2; done")
    {
        var exe = Path.Combine(ServerDir, "DayZServer");
        File.WriteAllText(exe, "#!/bin/bash\n" + body + "\n");
        File.SetUnixFileMode(exe, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
    }

    public void Dispose() { try { Directory.Delete(Root, true); } catch { } }
}
