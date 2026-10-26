using System.IO.Hashing;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Warden.Core.Rcon;

/// <summary>Minimal BattlEye RCon (UDP) client: login, commands with multi-packet responses, server message acks.</summary>
public sealed class BattlEyeRcon
{
    private readonly string _host;
    private readonly int _port;
    private readonly string _password;
    private readonly TimeSpan _timeout;

    public BattlEyeRcon(string host, int port, string password, TimeSpan? timeout = null)
    {
        _host = host; _port = port; _password = password; _timeout = timeout ?? TimeSpan.FromSeconds(3);
    }

    public static byte[] Packet(byte[] payload)
    {
        var crc = Crc32.HashToUInt32(payload);
        var p = new byte[6 + payload.Length];
        p[0] = (byte)'B'; p[1] = (byte)'E';
        BitConverter.GetBytes(crc).CopyTo(p, 2);   // little-endian on all supported platforms
        payload.CopyTo(p, 6);
        return p;
    }

    private static byte[]? Unwrap(byte[] d)
    {
        if (d.Length < 7 || d[0] != 'B' || d[1] != 'E' || d[6] != 0xFF) return null;
        var payload = d[6..];
        return Crc32.HashToUInt32(payload) == BitConverter.ToUInt32(d, 2) ? payload : null;
    }

    public async Task<List<string>> RunAsync(IEnumerable<string> commands, CancellationToken ct = default)
    {
        using var udp = new UdpClient();
        udp.Connect(_host, _port);
        await SendAsync(udp, [0xFF, 0x00, .. Encoding.ASCII.GetBytes(_password)]);
        var login = await ReceiveAsync(udp, p => p[1] == 0x00, ct);
        if (login is null || login.Length < 3 || login[2] != 0x01)
            throw new RconException("RCon login failed (BattlEye off, wrong password or server still starting).");

        var results = new List<string>();
        byte seq = 0;
        foreach (var cmd in commands)
        {
            await SendAsync(udp, [0xFF, 0x01, seq, .. Encoding.UTF8.GetBytes(cmd)]);
            var parts = new Dictionary<int, string>();
            int total = 1; string? text = null;
            var deadline = DateTime.UtcNow + _timeout;
            while (DateTime.UtcNow < deadline && text is null)
            {
                var p = await ReceiveAsync(udp, _ => true, ct, deadline);
                if (p is null) break;
                if (p[1] == 0x02 && p.Length >= 3) { await SendAsync(udp, [0xFF, 0x02, p[2]]); continue; }
                if (p[1] != 0x01 || p.Length < 3 || p[2] != seq) continue;
                if (p.Length >= 6 && p[3] == 0x00)
                {
                    total = p[4];
                    parts[p[5]] = Encoding.UTF8.GetString(p, 6, p.Length - 6);
                    if (parts.Count >= total) text = string.Concat(Enumerable.Range(0, total).Select(i => parts.GetValueOrDefault(i, "")));
                }
                else text = p.Length > 3 ? Encoding.UTF8.GetString(p, 3, p.Length - 3) : "";
            }
            results.Add(text ?? throw new RconException($"RCon: no response to '{cmd}'."));
            seq = unchecked((byte)(seq + 1));
        }
        return results;
    }

    private static Task SendAsync(UdpClient udp, byte[] payload)
    {
        var pkt = Packet(payload);
        return udp.SendAsync(pkt, pkt.Length);
    }

    private async Task<byte[]?> ReceiveAsync(UdpClient udp, Func<byte[], bool> accept, CancellationToken ct, DateTime? deadline = null)
    {
        var end = deadline ?? DateTime.UtcNow + _timeout;
        while (DateTime.UtcNow < end)
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(end - DateTime.UtcNow);
            try
            {
                var r = await udp.ReceiveAsync(cts.Token);
                var p = Unwrap(r.Buffer);
                if (p != null && accept(p)) return p;
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
            catch (SocketException) { return null; }
        }
        return null;
    }

    /// <summary>Parses "players" output: returns player numbers and names.</summary>
    public static List<(string Id, string Name)> ParsePlayers(string text)
    {
        var list = new List<(string, string)>();
        foreach (var line in text.Split('\n'))
        {
            var m = Regex.Match(line, @"^\s*(\d+)\s+\d+\.\d+\.\d+\.\d+:\d+\s+\S+\s+\S+\s+(.*)$");
            if (m.Success) list.Add((m.Groups[1].Value, m.Groups[2].Value.Trim()));
        }
        return list;
    }
}

public sealed class RconException(string message) : Exception(message);

/// <summary>Per-server RCon password + port and the BEServer_x64.cfg writer.</summary>
public static class RconSetup
{
    public static string Password(string stateDir)
    {
        var f = Path.Combine(stateDir, "rcon.json");
        try
        {
            if (File.Exists(f))
            {
                var p = JsonDocument.Parse(File.ReadAllText(f)).RootElement.GetProperty("password").GetString();
                if (!string.IsNullOrEmpty(p)) return p;
            }
        }
        catch { }
        const string chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var pass = new string(Enumerable.Range(0, 20).Select(_ => chars[Random.Shared.Next(chars.Length)]).ToArray());
        File.WriteAllText(f, JsonSerializer.Serialize(new { password = pass }));
        return pass;
    }

    /// <summary>BattlEye reads BEServer_x64.cfg from -BEpath on start (and renames it to *_active_*).</summary>
    public static void WriteBeConfig(string beDir, int port, string password)
    {
        if (!Directory.Exists(beDir)) return;
        foreach (var f in Directory.GetFiles(beDir, "BEServer_x64_active_*.cfg")) try { File.Delete(f); } catch { }
        File.WriteAllText(Path.Combine(beDir, "BEServer_x64.cfg"), $"RConPassword {password}\r\nRConPort {port}\r\nRestrictRCon 0\r\n");
    }
}
