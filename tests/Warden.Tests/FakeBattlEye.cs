using System.IO.Hashing;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Warden.Tests;

/// <summary>Tiny BattlEye RCon server for tests: login, multi-part "players", unsolicited messages.</summary>
public sealed class FakeBattlEye : IDisposable
{
    private readonly UdpClient _udp = new(new IPEndPoint(IPAddress.Loopback, 0));
    private readonly CancellationTokenSource _cts = new();
    private readonly string _pass;
    public int Port => ((IPEndPoint)_udp.Client.LocalEndPoint!).Port;
    public List<string> Commands { get; } = new();

    public FakeBattlEye(string pass)
    {
        _pass = pass;
        _ = Task.Run(Loop);
    }

    private static byte[] Pkt(params byte[] payload)
    {
        var p = new byte[6 + payload.Length];
        p[0] = (byte)'B'; p[1] = (byte)'E';
        BitConverter.GetBytes(Crc32.HashToUInt32(payload)).CopyTo(p, 2);
        payload.CopyTo(p, 6);
        return p;
    }

    private async Task Loop()
    {
        const string players = "Players on server:\n[#] [IP Address]:[Port] [Ping] [GUID] [Name]\n------\n0   10.0.0.5:2304     31   abc123(OK) Player1\n(1 players in total)";
        while (!_cts.IsCancellationRequested)
        {
            UdpReceiveResult r;
            try { r = await _udp.ReceiveAsync(_cts.Token); } catch { return; }
            var payload = r.Buffer[6..];
            async Task Send(byte[] b) => await _udp.SendAsync(b, r.RemoteEndPoint);
            switch (payload[1])
            {
                case 0:
                    var ok = Encoding.ASCII.GetString(payload, 2, payload.Length - 2) == _pass;
                    await Send(Pkt(0xFF, 0x00, (byte)(ok ? 1 : 0)));
                    break;
                case 1:
                    var seq = payload[2];
                    var cmd = Encoding.UTF8.GetString(payload, 3, payload.Length - 3);
                    lock (Commands) Commands.Add(cmd);
                    await Send(Pkt([0xFF, 0x02, 0x07, .. "Server msg"u8]));
                    if (cmd == "players")
                    {
                        var data = Encoding.UTF8.GetBytes(players);
                        var half = data.Length / 2;
                        await Send(Pkt([0xFF, 0x01, seq, 0x00, 0x02, 0x00, .. data[..half]]));
                        await Send(Pkt([0xFF, 0x01, seq, 0x00, 0x02, 0x01, .. data[half..]]));
                    }
                    else await Send(Pkt(0xFF, 0x01, seq));
                    break;
            }
        }
    }

    public void Dispose() { _cts.Cancel(); _udp.Dispose(); }
}
