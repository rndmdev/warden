using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Warden.Core.Bridge;

namespace Warden.Core.Roster;

public sealed class VatraSkillGroup
{
    public string Id { get; set; } = "";
    public int Level { get; set; }
    public double Xp { get; set; }
    public int Points { get; set; }
}

public sealed class VatraPerkInfo
{
    public string Id { get; set; } = "";
    public int Rank { get; set; }
}

public sealed class VatraSkillsSummary
{
    public int TotalLevel { get; set; }
    public int TotalPoints { get; set; }
    public List<VatraSkillGroup> Skills { get; set; } = new();
    public List<VatraPerkInfo> Perks { get; set; } = new();
}

public sealed class VatraActiveQuest
{
    public string QuestId { get; set; } = "";
    public long AcceptedAtEpoch { get; set; }
    public List<int> Progress { get; set; } = new();
}

public sealed class VatraProgressionSummary
{
    public string SeasonId { get; set; } = "";
    public int BpLevel { get; set; }
    public int BpXp { get; set; }
    public bool HasVipPass { get; set; }
    public int WeeklyFishCount { get; set; }
    public List<VatraActiveQuest> ActiveQuests { get; set; } = new();
    public Dictionary<string, long> CompletedQuests { get; set; } = new();
}

public sealed class VatraDiseaseInfo
{
    public string Id { get; set; } = "";
    public int Stage { get; set; }
    public double ElapsedSec { get; set; }
}

public sealed class VatraMedSummary
{
    public List<VatraDiseaseInfo> Diseases { get; set; } = new();
    public int Lacerations { get; set; }
    public int LodgedBullets { get; set; }
}

public sealed class VatraPlayerProfile
{
    public string SteamId { get; set; } = "";
    public string Name { get; set; } = "";
    public long Balance { get; set; }
    public string FirstSeen { get; set; } = "";
    public string LastSeen { get; set; } = "";
    public List<string> Flags { get; set; } = new();
    public VatraSkillsSummary? Skills { get; set; }
    public VatraProgressionSummary? Progression { get; set; }
    public VatraMedSummary? Med { get; set; }
}

public sealed class VatraGarageItemNode
{
    public string Classname { get; set; } = "";
    public double Quantity { get; set; }
    public double Health01 { get; set; } = 1.0;
    public int Slot { get; set; } = -1;
    public List<VatraGarageItemNode> Children { get; set; } = new();
    public List<VatraGarageItemNode> Cargo { get; set; } = new();
}

public sealed class VatraGarageVehicle
{
    public string Id { get; set; } = "";
    public string OwnerId { get; set; } = "";
    public bool Shared { get; set; }
    public string Classname { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public double Health01 { get; set; } = 1.0;
    public double Fuel { get; set; }
    public double Oil { get; set; }
    public double Coolant { get; set; }
    public double Brake { get; set; }
    public long StoredAtEpoch { get; set; }
    public List<VatraGarageItemNode> Attachments { get; set; } = new();
    public List<VatraGarageItemNode> Cargo { get; set; } = new();
}

public sealed class VatraMailItem
{
    public string Id { get; set; } = "";
    public string SenderName { get; set; } = "";
    public string Subject { get; set; } = "";
    public long Money { get; set; }
    public int AttachmentsCount { get; set; }
    public bool Claimed { get; set; }
}

public sealed class VatraMailSummary
{
    public int Count { get; set; }
    public long UnclaimedMoney { get; set; }
    public int UnclaimedAttachments { get; set; }
    public List<VatraMailItem> Recent { get; set; } = new();
}

public sealed class VatraClanMember
{
    public string SteamId { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Online { get; set; }
    public int Rank { get; set; }
}

public sealed class VatraClanInfo
{
    public string PartyId { get; set; } = "";
    public string PartyName { get; set; } = "";
    public string LeaderSteamId { get; set; } = "";
    public bool IsLeader { get; set; }
    public List<VatraClanMember> Members { get; set; } = new();
}

public sealed class VatraRegisteredBase
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string OwnerSteamId { get; set; } = "";
    public string OwnerName { get; set; } = "";
    public string ClanId { get; set; } = "";
    public string ClanName { get; set; } = "";
    public double X { get; set; }
    public double Z { get; set; }
    public double RadiusM { get; set; } = 60.0;
    public string CreatedAt { get; set; } = "";
    public bool HasFlagVerified { get; set; }
}

/// <summary>Safe read-only reader (plus offline balance adjustment) for <c>profiles/Vatra/</c> JSON files.</summary>
public sealed class VatraPlayerReader
{
    private readonly string _vatraDir;

    public VatraPlayerReader(string profilesPath)
    {
        _vatraDir = Path.Combine(profilesPath ?? "", "Vatra");
    }

    public string VatraDir => _vatraDir;
    public string PlayersDir => Path.Combine(_vatraDir, "Players");
    public string GaragesDir => Path.Combine(_vatraDir, "Economy", ".state", "garages");
    public string MailDir => Path.Combine(_vatraDir, "Economy", ".state", "mail");
    public string ClansPath => Path.Combine(_vatraDir, "Social", ".state", "clans.json");
    public string BasesPath => Path.Combine(_vatraDir, "BaseReg", ".state", "bases.json");
    public string CatalogPath => Path.Combine(_vatraDir, "Economy", "catalog.json");

    public List<string> ListPlayerSteamIds()
    {
        if (!Directory.Exists(PlayersDir)) return new();
        return Directory.GetFiles(PlayersDir, "*.json")
            .Select(Path.GetFileNameWithoutExtension)
            .Where(id => id != null && BeText.IsSteam64(id))
            .Select(id => id!)
            .ToList();
    }

    public VatraPlayerProfile? ReadProfile(string steam64)
    {
        if (!BeText.IsSteam64(steam64)) return null;
        var path = Path.Combine(PlayersDir, steam64 + ".json");
        if (!File.Exists(path)) return null;

        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            var r = doc.RootElement;
            var p = new VatraPlayerProfile
            {
                SteamId = Str(r, "steamId") ?? steam64,
                Name = Str(r, "name") ?? "",
                Balance = Long(r, "balance"),
                FirstSeen = Str(r, "firstSeen") ?? "",
                LastSeen = Str(r, "lastSeen") ?? "",
            };
            if (r.TryGetProperty("flags", out var fl) && fl.ValueKind == JsonValueKind.Array)
                foreach (var f in fl.EnumerateArray())
                    if (f.ValueKind == JsonValueKind.String && f.GetString() is { } fs) p.Flags.Add(fs);

            if (r.TryGetProperty("modules", out var mods) && mods.ValueKind == JsonValueKind.Object)
            {
                if (Str(mods, "Skills") is { Length: > 0 } skJson) p.Skills = ParseSkills(skJson);
                if (Str(mods, "Progression") is { Length: > 0 } prJson) p.Progression = ParseProgression(prJson);
                if (Str(mods, "Med") is { Length: > 0 } mdJson) p.Med = ParseMed(mdJson);
            }
            return p;
        }
        catch
        {
            return null;
        }
    }

    private static VatraSkillsSummary? ParseSkills(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            var s = new VatraSkillsSummary();
            if (r.TryGetProperty("skills", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in arr.EnumerateArray())
                {
                    var g = new VatraSkillGroup
                    {
                        Id = Str(item, "id") ?? "",
                        Level = Int(item, "level"),
                        Xp = Dbl(item, "xp"),
                        Points = Int(item, "points"),
                    };
                    s.Skills.Add(g);
                    s.TotalLevel += g.Level;
                    s.TotalPoints += g.Points;
                }
            }
            if (r.TryGetProperty("perks", out var parr) && parr.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in parr.EnumerateArray())
                {
                    s.Perks.Add(new VatraPerkInfo
                    {
                        Id = Str(item, "id") ?? "",
                        Rank = Int(item, "rank"),
                    });
                }
            }
            return s;
        }
        catch { return null; }
    }

    private static VatraProgressionSummary? ParseProgression(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            var p = new VatraProgressionSummary
            {
                SeasonId = Str(r, "seasonId") ?? "",
                BpLevel = Int(r, "bpLevel"),
                BpXp = Int(r, "bpXp"),
                HasVipPass = Bool(r, "hasVipPass"),
                WeeklyFishCount = Int(r, "weeklyFishCount"),
            };
            if (r.TryGetProperty("activeQuests", out var aq) && aq.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in aq.EnumerateArray())
                {
                    var q = new VatraActiveQuest
                    {
                        QuestId = Str(item, "questId") ?? "",
                        AcceptedAtEpoch = Long(item, "acceptedAtEpoch"),
                    };
                    if (item.TryGetProperty("progress", out var pr) && pr.ValueKind == JsonValueKind.Array)
                        foreach (var v in pr.EnumerateArray())
                            if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var iv)) q.Progress.Add(iv);
                    p.ActiveQuests.Add(q);
                }
            }
            if (r.TryGetProperty("completedQuests", out var cq) && cq.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in cq.EnumerateObject())
                    p.CompletedQuests[prop.Name] = prop.Value.ValueKind == JsonValueKind.Number && prop.Value.TryGetInt64(out var ep) ? ep : 0;
            }
            return p;
        }
        catch { return null; }
    }

    private static VatraMedSummary? ParseMed(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            var m = new VatraMedSummary
            {
                Lacerations = Int(r, "lacerations"),
                LodgedBullets = Int(r, "lodgedBullets"),
            };
            if (r.TryGetProperty("diseases", out var ds) && ds.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in ds.EnumerateArray())
                {
                    m.Diseases.Add(new VatraDiseaseInfo
                    {
                        Id = Str(item, "id") ?? "",
                        Stage = Int(item, "stage"),
                        ElapsedSec = Dbl(item, "elapsedSec"),
                    });
                }
            }
            return m;
        }
        catch { return null; }
    }

    public List<VatraGarageVehicle> ReadGarage(string steam64, string? clanId = null)
    {
        var result = new List<VatraGarageVehicle>();
        if (!BeText.IsSteam64(steam64) || !Directory.Exists(GaragesDir)) return result;

        var personal = Path.Combine(GaragesDir, steam64 + ".json");
        if (File.Exists(personal)) result.AddRange(ParseGarageFile(personal, shared: false));

        if (!string.IsNullOrWhiteSpace(clanId))
        {
            var clanFile = Path.Combine(GaragesDir, $"_shared_{clanId}.json");
            if (File.Exists(clanFile)) result.AddRange(ParseGarageFile(clanFile, shared: true));
        }

        return result;
    }

    private static List<VatraGarageVehicle> ParseGarageFile(string path, bool shared)
    {
        var list = new List<VatraGarageVehicle>();
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            var r = doc.RootElement;
            var ownerId = Str(r, "steamId") ?? Path.GetFileNameWithoutExtension(path);
            if (!r.TryGetProperty("vehicles", out var vehs) || vehs.ValueKind != JsonValueKind.Array) return list;
            foreach (var v in vehs.EnumerateArray())
            {
                var item = new VatraGarageVehicle
                {
                    Id = Str(v, "id") ?? "",
                    OwnerId = ownerId,
                    Shared = shared,
                    Classname = Str(v, "classname") ?? "",
                    DisplayName = Str(v, "displayName") ?? "",
                    Health01 = v.TryGetProperty("health01", out _) ? Dbl(v, "health01") : 1.0,
                    Fuel = Dbl(v, "fuel"),
                    Oil = Dbl(v, "oil"),
                    Coolant = Dbl(v, "coolant"),
                    Brake = Dbl(v, "brake"),
                    StoredAtEpoch = Long(v, "storedAtEpoch"),
                };
                if (v.TryGetProperty("attachments", out var att) && att.ValueKind == JsonValueKind.Array)
                    foreach (var n in att.EnumerateArray()) item.Attachments.Add(ParseGarageNode(n));
                if (v.TryGetProperty("cargo", out var cg) && cg.ValueKind == JsonValueKind.Array)
                    foreach (var n in cg.EnumerateArray()) item.Cargo.Add(ParseGarageNode(n));
                list.Add(item);
            }
        }
        catch { }
        return list;
    }

    private static VatraGarageItemNode ParseGarageNode(JsonElement el)
    {
        var node = new VatraGarageItemNode
        {
            Classname = Str(el, "classname") ?? "",
            Quantity = Dbl(el, "quantity"),
            Health01 = el.TryGetProperty("health01", out _) ? Dbl(el, "health01") : 1.0,
            Slot = el.TryGetProperty("slot", out _) ? Int(el, "slot") : -1,
        };
        if (el.TryGetProperty("children", out var ch) && ch.ValueKind == JsonValueKind.Array)
            foreach (var c in ch.EnumerateArray()) node.Children.Add(ParseGarageNode(c));
        if (el.TryGetProperty("cargo", out var cg) && cg.ValueKind == JsonValueKind.Array)
            foreach (var c in cg.EnumerateArray()) node.Cargo.Add(ParseGarageNode(c));
        return node;
    }

    public VatraMailSummary ReadMail(string steam64)
    {
        var sum = new VatraMailSummary();
        if (!BeText.IsSteam64(steam64)) return sum;
        var path = Path.Combine(MailDir, steam64 + ".json");
        if (!File.Exists(path)) return sum;

        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            if (!doc.RootElement.TryGetProperty("messages", out var arr) || arr.ValueKind != JsonValueKind.Array) return sum;
            foreach (var m in arr.EnumerateArray())
            {
                sum.Count++;
                var money = Long(m, "money");
                var claimed = Bool(m, "claimed");
                var attCount = 0;
                if (m.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array) attCount = items.GetArrayLength();
                else if (m.TryGetProperty("attachments", out var atts) && atts.ValueKind == JsonValueKind.Array) attCount = atts.GetArrayLength();
                if (!claimed)
                {
                    sum.UnclaimedMoney += money;
                    sum.UnclaimedAttachments += attCount;
                }
                if (sum.Recent.Count < 10)
                {
                    sum.Recent.Add(new VatraMailItem
                    {
                        Id = Str(m, "id") ?? "",
                        SenderName = Str(m, "senderName") ?? Str(m, "fromName") ?? "",
                        Subject = Str(m, "subject") ?? "",
                        Money = money,
                        AttachmentsCount = attCount,
                        Claimed = claimed,
                    });
                }
            }
        }
        catch { }
        return sum;
    }

    public Dictionary<string, VatraClanInfo> ReadClansBySteam()
    {
        var map = new Dictionary<string, VatraClanInfo>(StringComparer.OrdinalIgnoreCase);
        if (!File.Exists(ClansPath)) return map;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(ClansPath));
            if (!doc.RootElement.TryGetProperty("clans", out var arr) || arr.ValueKind != JsonValueKind.Array) return map;
            foreach (var c in arr.EnumerateArray())
            {
                var partyId = Str(c, "partyId") ?? "";
                var partyName = Str(c, "partyName") ?? "";
                var leader = Str(c, "leaderSteamId") ?? "";
                var members = new List<VatraClanMember>();
                if (c.TryGetProperty("members", out var marr) && marr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var m in marr.EnumerateArray())
                    {
                        members.Add(new VatraClanMember
                        {
                            SteamId = Str(m, "steamId") ?? "",
                            Name = Str(m, "name") ?? "",
                            Online = Bool(m, "online"),
                            Rank = Int(m, "rank"),
                        });
                    }
                }
                foreach (var m in members)
                {
                    if (string.IsNullOrWhiteSpace(m.SteamId)) continue;
                    map[m.SteamId] = new VatraClanInfo
                    {
                        PartyId = partyId,
                        PartyName = partyName,
                        LeaderSteamId = leader,
                        IsLeader = string.Equals(m.SteamId, leader, StringComparison.OrdinalIgnoreCase),
                        Members = members,
                    };
                }
            }
        }
        catch { }
        return map;
    }

    public List<VatraRegisteredBase> ReadBases()
    {
        var list = new List<VatraRegisteredBase>();
        if (!File.Exists(BasesPath)) return list;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(BasesPath));
            if (!doc.RootElement.TryGetProperty("bases", out var arr) || arr.ValueKind != JsonValueKind.Array) return list;
            foreach (var b in arr.EnumerateArray())
            {
                list.Add(new VatraRegisteredBase
                {
                    Id = Str(b, "id") ?? "",
                    Name = Str(b, "name") ?? "",
                    OwnerSteamId = Str(b, "ownerSteamId") ?? "",
                    OwnerName = Str(b, "ownerName") ?? "",
                    ClanId = Str(b, "clanId") ?? "",
                    ClanName = Str(b, "clanName") ?? "",
                    X = Dbl(b, "x"),
                    Z = Dbl(b, "z"),
                    RadiusM = b.TryGetProperty("radiusM", out _) ? Dbl(b, "radiusM") : 60.0,
                    CreatedAt = Str(b, "createdAt") ?? "",
                    HasFlagVerified = Bool(b, "hasFlagVerified"),
                });
            }
        }
        catch { }
        return list;
    }

    public Dictionary<string, int> ReadCatalogSellPrices()
    {
        var prices = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        if (!File.Exists(CatalogPath)) return prices;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(CatalogPath));
            if (!doc.RootElement.TryGetProperty("categories", out var cats) || cats.ValueKind != JsonValueKind.Array) return prices;
            foreach (var cat in cats.EnumerateArray())
            {
                if (!cat.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) continue;
                foreach (var it in items.EnumerateArray())
                {
                    var cls = Str(it, "classname");
                    if (string.IsNullOrWhiteSpace(cls)) continue;
                    var sell = Int(it, "sellPrice");
                    var buy = Int(it, "buyPrice");
                    var val = sell > 0 ? sell : (buy > 0 ? buy / 2 : 0);
                    if (val > 0 && (!prices.TryGetValue(cls, out var existing) || val > existing))
                        prices[cls] = val;
                }
            }
        }
        catch { }
        return prices;
    }

    public long ReadMaxPersonalBalance()
    {
        var cfgPath = Path.Combine(_vatraDir, "Economy", "config.json");
        if (!File.Exists(cfgPath)) return 2_000_000L;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(cfgPath, Encoding.UTF8));
            if (doc.RootElement.TryGetProperty("maxPersonalBalance", out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var m) && m > 0)
            {
                return Math.Min(m, int.MaxValue);
            }
        }
        catch { }
        return 2_000_000L;
    }

    public bool AdjustBalanceOffline(string steam64, long delta, out long newBalance, out string error)
    {
        newBalance = 0;
        error = "";
        if (!BeText.IsSteam64(steam64)) { error = "Invalid Steam64"; return false; }
        var path = Path.Combine(PlayersDir, steam64 + ".json");
        if (!File.Exists(path)) { error = "Vatra player profile not found"; return false; }

        try
        {
            var node = JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8)) as JsonObject;
            if (node is null) { error = "Invalid player profile JSON"; return false; }
            var current = node["balance"]?.GetValue<long>() ?? 0L;
            var maxBal = ReadMaxPersonalBalance();
            long updated;
            try { updated = checked(current + delta); }
            catch (OverflowException) { error = "Balance overflow"; return false; }

            if (updated < 0)
            {
                error = $"Insufficient balance (current: {current})";
                return false;
            }
            if (delta > 0 && updated > maxBal)
            {
                error = $"Exceeds maxPersonalBalance ({maxBal})";
                return false;
            }

            node["balance"] = updated;

            File.Copy(path, path + ".bak", overwrite: true);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, node.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n", new UTF8Encoding(false));
            File.Move(tmp, path, overwrite: true);
            newBalance = updated;
            return true;
        }
        catch (Exception ex)
        {
            error = ex.Message;
            return false;
        }
    }

    private static string? Str(JsonElement el, string name) =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static int Int(JsonElement el, string name) =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : 0;

    private static long Long(JsonElement el, string name) =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var l) ? l : 0;

    private static double Dbl(JsonElement el, string name) =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : 0;

    private static bool Bool(JsonElement el, string name)
    {
        if (!el.TryGetProperty(name, out var v)) return false;
        return v.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.Number => v.TryGetInt64(out var n) && n != 0,
            JsonValueKind.String => v.GetString() is { } s && (s == "1" || s.Equals("true", StringComparison.OrdinalIgnoreCase)),
            _ => false,
        };
    }
}
