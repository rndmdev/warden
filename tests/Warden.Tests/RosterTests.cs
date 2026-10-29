using Warden.Core.Roster;
using Xunit;

namespace Warden.Tests;

public class RosterTests
{
    private static string Tmp() { var d = Path.Combine(Path.GetTempPath(), "warden-roster-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(d); return d; }

    [Fact]
    public void GuidFromSteam64_MatchesBattlEye()
    {
        // BattlEye GUID of a Steam64 id (checked against a real server log pair)
        Assert.Equal("73eb68a29e351e8fa39841bb17f5cdb9", BeText.GuidFromSteam64("76561198000000042"));
        Assert.Throws<FormatException>(() => BeText.GuidFromSteam64("123"));
    }

    [Fact]
    public void ParsesPlayersList()
    {
        var text = "Players on server:\n[#] [IP Address]:[Port] [Ping] [GUID] [Name]\n--------------------------------------------------\n" +
                   "0   192.168.50.69:64021   15   73eb68a29e351e8fa39841bb17f5cdb9(OK) Bob\n" +
                   "1   10.0.0.2:2304   0    -  Fresh Guy (Lobby)\n" +
                   "2   10.0.0.3:2305   48   0123456789ABCDEF0123456789abcdef(?) Name With  Spaces\n" +
                   "(3 players in total)";
        var l = BeText.ParsePlayers(text);
        Assert.Equal(3, l.Count);
        Assert.Equal(new OnlinePlayer(0, "Bob", "73eb68a29e351e8fa39841bb17f5cdb9", true, "192.168.50.69", 15, false), l[0]);
        Assert.Equal("Fresh Guy", l[1].Name); Assert.True(l[1].Lobby); Assert.Equal("", l[1].Guid);
        Assert.Equal("0123456789abcdef0123456789abcdef", l[2].Guid); Assert.False(l[2].Verified); Assert.Equal("Name With  Spaces", l[2].Name);
    }

    [Fact]
    public void ParsesRconBans()
    {
        var text = "GUID Bans:\n[#] [GUID] [Minutes left] [Reason]\n----------------------------------------\n" +
                   "0  73eb68a29e351e8fa39841bb17f5cdb9 perm Cheating\n1  0123456789abcdef0123456789abcdef 120 Toxic chat\n" +
                   "\nIP Bans:\n[#] [IP Address] [Minutes left] [Reason]\n----------------------------------------------\n2  1.2.3.4  expired  \n";
        var now = new DateTime(2026, 1, 1, 12, 0, 0);
        var b = BeText.ParseRconBans(text, now);
        Assert.Equal(3, b.Count);
        Assert.Null(b[0].Until); Assert.Equal("Cheating", b[0].Reason); Assert.Equal(0, b[0].Index);
        Assert.Equal(now.AddMinutes(120), b[1].Until); Assert.Equal("Toxic chat", b[1].Reason);
        Assert.True(b[2].IsIp); Assert.True(b[2].Expired(now)); Assert.Equal(2, b[2].Index);
    }

    [Fact]
    public void BanFile_AddRemoveKeepsOtherLines()
    {
        var d = Tmp(); var f = Path.Combine(d, "bans.txt");
        File.WriteAllText(f, "// my notes\r\n0123456789abcdef0123456789abcdef -1 old ban\r\nsomething odd\r\n");
        var until = new DateTime(2030, 5, 1, 10, 0, 0);
        BanFile.Add(f, "73eb68a29e351e8fa39841bb17f5cdb9", until, "Cheat\nline");
        BanFile.Add(f, "1.2.3.4", null, "");
        var bans = BanFile.Read(f);
        Assert.Equal(3, bans.Count);
        Assert.Equal(until, bans[1].Until); Assert.Equal("Cheatline", bans[1].Reason);
        Assert.True(bans[2].IsIp); Assert.Null(bans[2].Until);
        Assert.True(BanFile.Remove(f, "0123456789ABCDEF0123456789ABCDEF"));
        Assert.False(BanFile.Remove(f, "0123456789abcdef0123456789abcdef"));
        var text = File.ReadAllText(f);
        Assert.StartsWith("// my notes\r\nsomething odd\r\n", text);
        Assert.DoesNotContain("old ban", text);
        // replacing a ban keeps one line per target
        BanFile.Add(f, "1.2.3.4", null, "again");
        Assert.Single(BanFile.Read(f), x => x.Target == "1.2.3.4");
    }

    [Fact]
    public void Whitelist_AddRemove()
    {
        var d = Tmp(); var f = WhiteList.PathOf(d);
        File.WriteAllText(f, "// friends\n76561198000000001\n");
        Assert.True(WhiteList.Set(f, "76561198000000042", "Bob // x", true));
        Assert.False(WhiteList.Set(f, "76561198000000042", "Bob", true));
        var l = WhiteList.Read(f);
        Assert.Equal(new[] { "76561198000000001", "76561198000000042" }, l.Select(e => e.Id));
        Assert.Equal("Bob / x", l[1].Comment);
        Assert.True(WhiteList.Set(f, "76561198000000001", null, false));
        Assert.Equal("// friends\r\n76561198000000042 // Bob / x\r\n", File.ReadAllText(f));
        Assert.Throws<FormatException>(() => WhiteList.Set(f, "1234", null, true));
    }

    [Fact]
    public void Book_TracksSessionsAndSurvivesRestart()
    {
        var d = Tmp();
        var g = "73eb68a29e351e8fa39841bb17f5cdb9";
        var t0 = new DateTime(2026, 1, 1, 12, 0, 0);
        var book = new PlayerBook(d);
        var p = new OnlinePlayer(0, "Bob", g, true, "1.1.1.1", 10, false);
        book.Track(new[] { p, new OnlinePlayer(1, "Joining", "", false, "2.2.2.2", 0, true) }, true, t0);
        book.Track(null, true, t0.AddMinutes(5));                  // RCon hiccup: nothing changes
        book.Track(new[] { p with { Name = "Bob2" } }, true, t0.AddMinutes(10));
        var r = book.Get(g)!;
        Assert.Single(book.All());                                  // the player without a GUID is not recorded
        Assert.NotNull(r.Open); Assert.Equal(1, r.Sessions); Assert.Equal("Bob2", r.Name);
        Assert.Equal(new[] { "Bob2", "Bob" }, r.Names);
        Assert.Equal(600, r.TotalSec(t0.AddMinutes(10)));
        book.Track(Array.Empty<OnlinePlayer>(), true, t0.AddMinutes(20));
        r = book.Get(g)!;
        Assert.Null(r.Open); Assert.Equal(600, r.PlaySec);              // left after the last look at +10
        book.Track(new[] { p }, true, t0.AddMinutes(30));
        book.Track(new[] { p }, true, t0.AddMinutes(32));
        book.Flush();

        // Warden restarted while the player stayed on: the session goes on
        var again = new PlayerBook(d);
        Assert.NotNull(again.Get(g)!.Open);
        again.Track(new[] { p }, true, t0.AddMinutes(34));
        r = again.Get(g)!;
        Assert.Equal(2, r.Sessions); Assert.Equal(600 + 240, r.TotalSec(t0.AddMinutes(34)));
        again.Track(new[] { p }, true, t0.AddMinutes(35));
        again.Flush();

        // Warden was off for an hour and the player is on again: the old session ended when last seen, a new one starts
        var third = new PlayerBook(d);
        third.Track(new[] { p }, true, t0.AddMinutes(95));
        r = third.Get(g)!;
        Assert.Equal(3, r.Sessions); Assert.Equal(600 + 300, r.PlaySec);
        Assert.Equal(t0.AddMinutes(35), r.Recent[^2].End);
        third.Track(null, false, t0.AddMinutes(100));                   // server stopped
        r = third.Get(g)!;
        Assert.Null(r.Open); Assert.Equal(900, r.PlaySec);

        // added by Steam64 before ever joining: first seen is set on the first join
        var b2 = new PlayerBook(Tmp());
        var pre = b2.AddBySteam("76561198000000042", "B");
        Assert.Equal(default, pre.FirstSeen);
        b2.Track(new[] { p }, true, t0);
        Assert.Equal(t0, b2.Get(g)!.FirstSeen);
    }

    [Fact]
    public void Book_LearnsIdsFromLogs()
    {
        var d = Tmp();
        var book = new PlayerBook(d);
        var g = "73eb68a29e351e8fa39841bb17f5cdb9";
        book.Track(new[] { new OnlinePlayer(0, "Bob", g, true, "1.1.1.1", 10, false) }, true, DateTime.Now);
        var log = "16:04:27 Player Bob (id=Qm9iU3Vydml2b3JJZEZvclRlc3RzT25seTEyMzQ1Njc=) connecting\n" +
                  "16:05:00 Player \"Bob\" (steamID=76561198000000042 pos=<9025.8, 9941.6, 351.6>) is connected\n" +
                  "15:12:58.00  SCRIPT       : Player \"Other\" (steamid=76561198000000001) disconnected from server.\n";
        var ids = PlayerBook.ScanText(log);
        Assert.Contains(("Bob", "76561198000000042"), ids.Steam);
        Assert.Contains(("Bob", "Qm9iU3Vydml2b3JJZEZvclRlc3RzT25seTEyMzQ1Njc="), ids.Uids);
        book.Learn(ids);
        var r = book.Get(g)!;
        Assert.Equal("76561198000000042", r.Steam64);
        Assert.Equal("Qm9iU3Vydml2b3JJZEZvclRlc3RzT25seTEyMzQ1Njc=", r.Uid);
        Assert.Single(book.All());   // "Other" was never seen online: not added from the logs

        var added = book.AddBySteam("76561198000000001", "Other");
        Assert.Equal(BeText.GuidFromSteam64("76561198000000001"), added.Guid);
        Assert.True(book.SetNote(added.Guid, "friend"));
        Assert.Equal("friend", book.Get(added.Guid)!.Note);
        Assert.True(book.Forget(added.Guid));
    }
}
