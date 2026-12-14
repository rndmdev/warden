using System.IO.Hashing;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Warden.Core.Roster;
using Xunit;

namespace Warden.Tests;

public class GameChatTests
{
    [Theory]
    [InlineData("(Global) Taras_UA: hello: world", "chat", "Global", "Taras_UA", "hello: world")]
    [InlineData("(Direct) Name With Spaces: привіт", "chat", "Direct", "Name With Spaces", "привіт")]
    [InlineData("RCon admin #0: (Global) Restart at 06:00", "admin", "Global", "Admin", "Restart at 06:00")]
    [InlineData("RCon admin #0: (To Taras_UA) Привіт", "admin", "To Taras_UA", "Admin", "Привіт")]
    [InlineData("RCon admin #0: (To Player Two) watch out", "admin", "To Player Two", "Admin", "watch out")]
    [InlineData("Player #3 Новачок (178.92.1.3:2306) connected", "join", "", "Новачок", "")]
    [InlineData("Player #2 Survivor disconnected", "leave", "", "Survivor", "")]
    [InlineData("Player #1 Bob (0123456789abcdef0123456789abcdef) has been kicked by BattlEye: Admin Kick (AFK)", "kick", "", "Bob", "Admin Kick (AFK)")]
    public void ParsesBattlEyeMessages(string msg, string kind, string ch, string name, string text) =>
        Assert.Equal((kind, ch, name, text), GameChat.Parse(msg));

    [Theory]
    [InlineData("Verified GUID (0123456789abcdef0123456789abcdef) of player #3 Bob")]
    [InlineData("Player #3 Bob - BE GUID: 0123456789abcdef0123456789abcdef")]
    public void IgnoresTheRest(string msg) => Assert.Null(GameChat.Parse(msg));

    private static byte[] Pkt(params byte[] payload)
    {
        var p = new byte[6 + payload.Length];
        p[0] = (byte)'B'; p[1] = (byte)'E';
        BitConverter.GetBytes(Crc32.HashToUInt32(payload)).CopyTo(p, 2);
        payload.CopyTo(p, 6);
        return p;
    }

    [Fact]
    public async Task Session_ReceivesAcknowledgesAndKeepsLines()
    {
        var dir = Path.Combine(Path.GetTempPath(), "warden-chat-" + Guid.NewGuid().ToString("N"));
        using var server = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        var port = ((IPEndPoint)server.Client.LocalEndPoint!).Port;
        var chat = new GameChat(dir);
        chat.Ensure(("127.0.0.1", port, "pw"));

        var login = await server.ReceiveAsync().WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Equal("pw", Encoding.ASCII.GetString(login.Buffer, 8, login.Buffer.Length - 8));
        await server.SendAsync(Pkt(0xFF, 0x00, 0x01), login.RemoteEndPoint);
        await server.SendAsync(Pkt([0xFF, 0x02, 0x07, .. "(Global) Bob: hi there"u8]), login.RemoteEndPoint);
        var ack = await server.ReceiveAsync().WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Equal(new byte[] { 0xFF, 0x02, 0x07 }, ack.Buffer[6..]);
        for (var i = 0; i < 50 && chat.Since(0).Count == 0; i++) await Task.Delay(50);
        var line = Assert.Single(chat.Since(0));
        Assert.Equal(("chat", "Global", "Bob", "hi there"), (line.Kind, line.Channel, line.Name, line.Text));
        Assert.Equal("ok", chat.State);
        await chat.DisposeAsync();

        // the day's file brings the lines back after a restart
        var again = new GameChat(dir);
        Assert.Equal("hi there", Assert.Single(again.Since(0)).Text);
        Directory.Delete(dir, true);
    }
}
