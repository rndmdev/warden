using System.Text;

namespace Warden.Core.Server;

public enum LogLevel { Info, Ok, Warn, Error }

/// <summary>Manager log: "yyyy-MM-dd HH:mm:ss [LEVEL] message" lines, thread safe, size-rotated.</summary>
public sealed class WardenLog
{
    private readonly object _lock = new();
    public string Path { get; }
    public event Action<string>? Line;

    public WardenLog(string path) { Path = path; }

    public void Info(string m) => Write(LogLevel.Info, m);
    public void Ok(string m) => Write(LogLevel.Ok, m);
    public void Warn(string m) => Write(LogLevel.Warn, m);
    public void Error(string m) => Write(LogLevel.Error, m);

    public void Write(LogLevel level, string message)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level.ToString().ToUpperInvariant()}] {message}";
        lock (_lock)
        {
            try
            {
                var fi = new FileInfo(Path);
                if (fi.Exists && fi.Length > 5 * 1024 * 1024) File.Move(Path, Path + ".1", overwrite: true);
                File.AppendAllText(Path, line + Environment.NewLine, Encoding.UTF8);
            }
            catch { /* logging must never throw */ }
        }
        try { Line?.Invoke(line); } catch { }
    }
}
