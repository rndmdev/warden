using System.IO.Hashing;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

namespace Warden.Core.Roster;

/// <summary>A line of the in-game chat feed: chat, an admin message, a join / leave / kick.</summary>
public sealed record ChatLine(long Id, DateTime Time, string Kind, string Channel, string Name, string Text);

/// <summary>
/// Keeps a BattlEye RCon session open while the server runs and collects what BattlEye broadcasts:
/// player chat ("(Global) Name: text"), admin messages, connects, disconnects and kicks.
/// Lines are kept in memory and in state dir/chat/chat-yyyy-MM-dd.log.
/// </summary>
public sealed partial class GameChat : IAsyncDisposable
{
    private const int Keep = 600;
    private readonly string _dir;
    private readonly object _lock = new();
    private readonly List<ChatLine> _lines = new();
    private long _nextId = 1;
    private CancellationTokenSource? _cts;
    private Task? _task;
    private (string Host, int Port, string Password)? _target;

    /// <summary>ok | connecting | off</summary>
    public string State { get; private set; } = "off";
    public string? Error { get; private set; }

    public GameChat(string stateDir)
    {
        _dir = Path.Combine(stateDir, "chat");
        LoadToday();
    }

    // ------------------------------------------------------------ lines

    public List<ChatLine> Since(long afterId, int max = 300)
    {
        lock (_lock) return _lines.Where(l => l.Id > afterId).TakeLast(max).ToList();
    }

    public ChatLine? Add(string kind, string channel, string name, string text, DateTime? at = null, bool save = true)
    {
        ChatLine line;
        lock (_lock)
        {
            line = new ChatLine(_nextId++, at ?? DateTime.Now, kind, channel, name, text);
            _lines.Add(line);
            if (_lines.Count > Keep) _lines.RemoveRange(0, _lines.Count - Keep);
        }
        if (save) Save(line);
        return line;
    }

    private void Save(ChatLine l)
    {
        try
        {
            Directory.CreateDirectory(_dir);
            File.AppendAllText(Path.Combine(_dir, $"chat-{l.Time:yyyy-MM-dd}.log"),
                $"{l.Time:HH:mm:ss}\t{l.Kind}\t{l.Channel}\t{l.Name}\t{l.Text.Replace('\t', ' ').Replace('\n', ' ')}\n", new UTF8Encoding(false));
        }
        catch { }
    }

    private void LoadToday()
    {
        try
        {
            var f = Path.Combine(_dir, $"chat-{DateTime.Today:yyyy-MM-dd}.log");
            if (!File.Exists(f)) return;
            foreach (var raw in File.ReadAllLines(f).TakeLast(Keep))
            {
                var p = raw.Split('\t');
                if (p.Length < 5 || !TimeSpan.TryParse(p[0], out var tm)) continue;
                Add(p[1], p[2], p[3], string.Join('\t', p.Skip(4)), DateTime.Today + tm, save: false);
            }
        }
        catch { }
    }

    // ------------------------------------------------------------ BattlEye message text

    [GeneratedRegex(@"^RCon admin #\d+:\s*\(([^)]+)\)\s*(.*)$")] private static partial Regex AdminRx();
    [GeneratedRegex(@"^\((\w+)\)\s+(.+?):\s(.*)$")] private static partial Regex ChatRx();
    [GeneratedRegex(@"^Player #\d+ (.+?) \([^)]*\) connected$")] private static partial Regex JoinRx();
    [GeneratedRegex(@"^Player #\d+ (.+?) disconnected$")] private static partial Regex LeaveRx();
    [GeneratedRegex(@"^Player #\d+ (.+?) \([0-9a-f]{32}\) has been kicked by BattlEye: (.*)$", RegexOptions.IgnoreCase)] private static partial Regex KickRx();

    /// <summary>Turns a BattlEye server message into a feed line (null = not interesting: GUID checks and the like).</summary>
    public static (string Kind, string Channel, string Name, string Text)? Parse(string msg)
    {
        msg = msg.Trim();
        Match m;
        if ((m = AdminRx().Match(msg)).Success) return ("admin", m.Groups[1].Value, "Admin", m.Groups[2].Value);
        if ((m = ChatRx().Match(msg)).Success) return ("chat", m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value);
        if ((m = KickRx().Match(msg)).Success) return ("kick", "", m.Groups[1].Value, m.Groups[2].Value);
        if ((m = JoinRx().Match(msg)).Success) return ("join", "", m.Groups[1].Value, "");
        if ((m = LeaveRx().Match(msg)).Success) return ("leave", "", m.Groups[1].Value, "");
        return null;
    }

    // ------------------------------------------------------------ the session

    /// <summary>Called by the host loop: target = where BattlEye listens (null = server stopped / BattlEye off).</summary>
    public void Ensure((string Host, int Port, string Password)? target)
    {
        if (target == _target && (target is null || _task is { IsCompleted: false })) return;
        Stop();
        _target = target;
        if (target is null) { State = "off"; Error = null; return; }
        _cts = new CancellationTokenSource();
        var t = target.Value; var ct = _cts.Token;
        _task = Task.Run(() => RunAsync(t.Host, t.Port, t.Password, ct));
    }

    private void Stop()
    {
        try { _cts?.Cancel(); } catch { }
        _cts = null; _task = null;
    }

    private static byte[] Packet(byte[] payload) => Rcon.BattlEyeRcon.Packet(payload);

    private async Task RunAsync(string host, int port, string password, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            State = "connecting";
            try
            {
                using var udp = new UdpClient();
                udp.Connect(host, port);
                async Task Send(byte[] payload) { var b = Packet(payload); await udp.SendAsync(b, b.Length); }
                await Send([0xFF, 0x00, .. Encoding.ASCII.GetBytes(password)]);
                var ok = false;
                using (var login = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    login.CancelAfter(5000);
                    while (!ok)
                    {
                        var r = await udp.ReceiveAsync(login.Token);
                        var d = r.Buffer;
                        if (d.Length >= 9 && d[6] == 0xFF && d[7] == 0x00) { ok = d[8] == 0x01; if (!ok) throw new Exception("RCon login failed"); }
                    }
                }
                State = "ok"; Error = null;
                byte seq = 0;
                var lastSent = DateTime.UtcNow; var lastHeard = DateTime.UtcNow;
                while (!ct.IsCancellationRequested)
                {
                    // BattlEye drops a client that sends nothing for 45 s: an empty command keeps the session alive
                    if ((DateTime.UtcNow - lastSent).TotalSeconds >= 30) { await Send([0xFF, 0x01, seq++]); lastSent = DateTime.UtcNow; }
                    if ((DateTime.UtcNow - lastHeard).TotalSeconds >= 95) throw new Exception("BattlEye stopped answering");
                    using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    wait.CancelAfter(1000);
                    UdpReceiveResult res;
                    try { res = await udp.ReceiveAsync(wait.Token); }
                    catch (OperationCanceledException) when (!ct.IsCancellationRequested) { continue; }
                    var p = res.Buffer;
                    if (p.Length < 8 || p[0] != 'B' || p[1] != 'E' || p[6] != 0xFF) continue;
                    if (Crc32.HashToUInt32(p.AsSpan(6)) != BitConverter.ToUInt32(p, 2)) continue;
                    lastHeard = DateTime.UtcNow;
                    if (p[7] == 0x02 && p.Length >= 9)
                    {
                        await Send([0xFF, 0x02, p[8]]);   // acknowledge, or BattlEye repeats it and finally drops the session
                        var text = Encoding.UTF8.GetString(p, 9, p.Length - 9);
                        if (Parse(text) is { } x) Add(x.Kind, x.Channel, x.Name, x.Text);
                    }
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex) { State = "connecting"; Error = ex.Message; }
            try { await Task.Delay(5000, ct); } catch { break; }
        }
        State = "off";
    }

    public async ValueTask DisposeAsync()
    {
        var t = _task;
        Stop();
        if (t != null) try { await t; } catch { }
    }
}
