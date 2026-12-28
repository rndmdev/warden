using System.Globalization;
using System.Text;
using System.Text.Json;
using Warden.Core.Bridge;
using Warden.Core.Config;
using Warden.Core.Server;

namespace Warden.Core.Roster;

public sealed class BaseObjectView
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Kind { get; set; } = "";
    public double X { get; set; }
    public double Z { get; set; }
    public double Health01 { get; set; } = 1.0;
    public int ItemCount { get; set; }
    public bool Locked { get; set; }
    public double FlagHeight { get; set; } = -1.0;
}

public sealed class BaseBuilderStat
{
    public string Steam64 { get; set; } = "";
    public string Name { get; set; } = "";
    public int EventsCount { get; set; }
    public int BuildEvents { get; set; }
    public int CargoEvents { get; set; }
    public DateTime LastAtUtc { get; set; }
}

public sealed class BaseClusterView
{
    public string Id { get; set; } = "";
    public string Category { get; set; } = "unregistered"; // registered | unregistered | stash
    public string Name { get; set; } = "";
    public string? OwnerSteamId { get; set; }
    public string? OwnerName { get; set; }
    public string? ClanId { get; set; }
    public string? ClanName { get; set; }
    public double X { get; set; }
    public double Z { get; set; }
    public double RadiusM { get; set; } = 45.0;
    public bool HasFlagVerified { get; set; }
    public int FlagsCount { get; set; }
    public int WallsCount { get; set; }
    public int GatesCount { get; set; }
    public int TowersCount { get; set; }
    public int TentsCount { get; set; }
    public int ContainersCount { get; set; }
    public int TotalItemsInContainers { get; set; }
    public DateTime? LastActivityAtUtc { get; set; }
    public List<BaseBuilderStat> Builders { get; set; } = new();
    public List<BaseObjectView> Objects { get; set; } = new();
}

public sealed class MapOnlinePlayer
{
    public string Steam64 { get; set; } = "";
    public string Name { get; set; } = "";
    public double X { get; set; }
    public double Z { get; set; }
}

public sealed class BaseScanSummary
{
    public bool BridgeOnline { get; set; }
    public DateTime? LastScanAtUtc { get; set; }
    public int TotalTracked { get; set; }
    public string MapName { get; set; } = "chernarusplus";
    public int MapSize { get; set; } = 15360;
    public List<BaseClusterView> Registered { get; set; } = new();
    public List<BaseClusterView> Unregistered { get; set; } = new();
    public List<BaseClusterView> Stashes { get; set; } = new();
    public List<MapOnlinePlayer> OnlinePlayers { get; set; } = new();
    public int RecentEventsCount { get; set; }
}

/// <summary>
/// Clusters world base objects from @WardenBridge against registered BaseReg territories,
/// links build/container audit events, and caches live container inspection snapshots.
/// </summary>
public sealed class BaseScannerService
{
    private const double ClusterRadiusM = 45.0;
    private const double RegisteredMarginM = 15.0;

    private readonly ServerContext _ctx;
    private readonly PlayersService _roster;
    private readonly BridgeService _bridge;
    private readonly Func<DateTime> _utcNow;
    private readonly object _lock = new();

    private BridgeWorldBasesPayload? _lastScan;
    private readonly Dictionary<string, BridgeContainerSnapshot> _containers = new(StringComparer.OrdinalIgnoreCase);

    public BaseAuditStore Audit { get; }

    public BaseScannerService(ServerContext ctx, PlayersService roster, BridgeService bridge, Func<DateTime>? utcNow = null)
    {
        _ctx = ctx;
        _roster = roster;
        _bridge = bridge;
        _utcNow = utcNow ?? (() => DateTime.UtcNow);
        Audit = new BaseAuditStore(ctx.StateDir, _utcNow);
        LoadScanFromDisk();
    }

    public string ScanFilePath => Path.Combine(_ctx.StateDir, "bases", "world_scan.json");

    private void LoadScanFromDisk()
    {
        if (!File.Exists(ScanFilePath)) return;
        try
        {
            var loaded = JsonSerializer.Deserialize<BridgeWorldBasesPayload>(File.ReadAllText(ScanFilePath), BridgeModelsJson.Options);
            if (loaded != null) _lastScan = loaded;
        }
        catch { }
    }

    public void RecordWorldScan(BridgeWorldBasesPayload payload)
    {
        payload.Objects ??= new();
        payload.CapturedAtUtc = _utcNow();
        lock (_lock)
        {
            _lastScan = payload;
        }
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ScanFilePath)!);
            var tmp = ScanFilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(payload, ConfigStore.Json) + "\n", new UTF8Encoding(false));
            File.Move(tmp, ScanFilePath, overwrite: true);
        }
        catch (Exception ex)
        {
            _ctx.Log.Warn($"Failed to persist world base scan: {ex.Message}");
        }
    }

    public void RecordContainerSnapshot(BridgeContainerSnapshot snap)
    {
        if (string.IsNullOrWhiteSpace(snap.ContainerId)) return;
        snap.CapturedAtUtc = _utcNow();
        lock (_lock)
        {
            _containers[snap.ContainerId.Trim()] = snap;
        }
    }

    public BridgeContainerSnapshot? GetContainerSnapshot(string containerId)
    {
        if (string.IsNullOrWhiteSpace(containerId)) return null;
        lock (_lock)
        {
            return _containers.TryGetValue(containerId.Trim(), out var s) ? s : null;
        }
    }

    public int RecordBaseEvents(BridgeBaseEventsBatch batch)
    {
        if (batch?.Events is null || batch.Events.Count == 0) return 0;

        var summary = BuildClustersOnly();
        var allClusters = summary.Registered.Concat(summary.Unregistered).Concat(summary.Stashes).ToList();
        var now = _utcNow();
        var entries = new List<BaseAuditEntry>(batch.Events.Count);

        foreach (var ev in batch.Events)
        {
            if (string.IsNullOrWhiteSpace(ev.Kind)) continue;
            var (x, z) = ParseXZ(ev.Pos);
            var name = ev.PlayerName ?? "";
            if (string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(ev.SteamId) && BeText.IsSteam64(ev.SteamId))
            {
                name = _roster.Book.BySteam(ev.SteamId)?.Name ?? ev.SteamId;
            }

            // Match event to nearest known base/cluster
            BaseClusterView? hit = null;
            var bestDist = double.MaxValue;
            foreach (var c in allClusters)
            {
                var d = Dist2D(x, z, c.X, c.Z);
                var maxR = Math.Max(c.RadiusM + RegisteredMarginM, ClusterRadiusM);
                if (d <= maxR && d < bestDist)
                {
                    bestDist = d;
                    hit = c;
                }
            }

            entries.Add(new BaseAuditEntry
            {
                TimestampUtc = now,
                Kind = ev.Kind.Trim().ToLowerInvariant(),
                Steam64 = (ev.SteamId ?? "").Trim(),
                PlayerName = name,
                ObjId = ev.ObjId ?? "",
                ObjType = ev.ObjType ?? "",
                ItemType = ev.ItemType ?? "",
                ItemQty = Math.Max(1, ev.ItemQty),
                X = Math.Round(x, 1),
                Z = Math.Round(z, 1),
                BaseId = hit?.Id ?? "",
                BaseName = hit?.Name ?? "",
            });
        }

        Audit.AddRange(entries);
        return entries.Count;
    }

    public BaseScanSummary BuildSummary()
    {
        var summary = BuildClustersOnly();
        var recentEvents = Audit.Query(1000);
        summary.RecentEventsCount = recentEvents.Count;

        var allClusters = summary.Registered.Concat(summary.Unregistered).Concat(summary.Stashes).ToList();
        AttachBuilders(allClusters, recentEvents);

        var bridgeSnap = _bridge.GetSnapshot();
        summary.BridgeOnline = bridgeSnap.Online;
        if (bridgeSnap.Online)
        {
            foreach (var p in bridgeSnap.Players)
            {
                var (px, pz) = ParseXZ(p.Pos);
                if (px <= 0 && pz <= 0) continue;
                summary.OnlinePlayers.Add(new MapOnlinePlayer
                {
                    Steam64 = p.SteamId,
                    Name = p.Name,
                    X = Math.Round(px, 1),
                    Z = Math.Round(pz, 1),
                });
            }
        }

        return summary;
    }

    public object? GetBaseDetail(string baseId)
    {
        if (string.IsNullOrWhiteSpace(baseId)) return null;
        var summary = BuildSummary();
        var hit = summary.Registered.Concat(summary.Unregistered).Concat(summary.Stashes)
            .FirstOrDefault(b => string.Equals(b.Id, baseId.Trim(), StringComparison.OrdinalIgnoreCase));
        if (hit is null) return null;

        var events = Audit.Query(150, baseId: hit.Id);
        // Also pick up events located inside the base radius even if recorded before the cluster formed
        if (events.Count < 150)
        {
            var seen = events.Select(e => e.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var maxR = Math.Max(hit.RadiusM + RegisteredMarginM, ClusterRadiusM);
            foreach (var e in Audit.Query(300))
            {
                if (seen.Contains(e.Id)) continue;
                if (Dist2D(e.X, e.Z, hit.X, hit.Z) <= maxR)
                {
                    events.Add(e);
                    if (events.Count >= 150) break;
                }
            }
            events = events.OrderByDescending(e => e.TimestampUtc).ToList();
        }

        return new
        {
            @base = hit,
            events,
            bridgeOnline = summary.BridgeOnline,
        };
    }

    private BaseScanSummary BuildClustersOnly()
    {
        var (mapName, mapSize) = DetectMap(_ctx.Template);
        var reader = new VatraPlayerReader(_ctx.ProfilesPath);
        var regBases = reader.ReadBases();

        BridgeWorldBasesPayload? scan;
        lock (_lock) scan = _lastScan;

        var summary = new BaseScanSummary
        {
            LastScanAtUtc = scan?.CapturedAtUtc,
            TotalTracked = scan?.TotalTracked ?? 0,
            MapName = mapName,
            MapSize = mapSize,
        };

        var registeredViews = regBases.Select(b => new BaseClusterView
        {
            Id = b.Id,
            Category = "registered",
            Name = string.IsNullOrWhiteSpace(b.Name) ? b.Id : b.Name,
            OwnerSteamId = b.OwnerSteamId,
            OwnerName = b.OwnerName,
            ClanId = string.IsNullOrWhiteSpace(b.ClanId) ? null : b.ClanId,
            ClanName = string.IsNullOrWhiteSpace(b.ClanName) ? null : b.ClanName,
            X = b.X,
            Z = b.Z,
            RadiusM = b.RadiusM > 0 ? b.RadiusM : 60.0,
            HasFlagVerified = b.HasFlagVerified,
        }).ToList();

        var staticExclusions = ReadStaticStationExclusions();
        var unassigned = new List<BaseObjectView>();
        if (scan?.Objects != null)
        {
            foreach (var o in scan.Objects)
            {
                if (!o.TryGetXZ(out var ox, out var oz)) continue;
                var kind = string.IsNullOrWhiteSpace(o.Kind) ? "container" : o.Kind;
                if (kind == "station" && staticExclusions.Any(ex => Dist2D(ox, oz, ex.X, ex.Z) <= ex.Radius))
                    continue;
                var ov = new BaseObjectView
                {
                    Id = o.Id,
                    Type = o.Type,
                    Kind = kind,
                    X = Math.Round(ox, 1),
                    Z = Math.Round(oz, 1),
                    Health01 = o.Health01,
                    ItemCount = o.ItemCount,
                    Locked = o.Locked,
                    FlagHeight = o.FlagHeight,
                };

                BaseClusterView? hit = null;
                var bestDist = double.MaxValue;
                foreach (var rb in registeredViews)
                {
                    var d = Dist2D(ox, oz, rb.X, rb.Z);
                    if (d <= rb.RadiusM + RegisteredMarginM && d < bestDist)
                    {
                        bestDist = d;
                        hit = rb;
                    }
                }
                if (hit != null) hit.Objects.Add(ov);
                else unassigned.Add(ov);
            }
        }

        // Greedy 2D clustering for unregistered bases & stashes
        var clusters = new List<(double X, double Z, List<BaseObjectView> Objs)>();
        foreach (var ov in unassigned)
        {
            var matched = -1;
            var bestDist = double.MaxValue;
            for (var i = 0; i < clusters.Count; i++)
            {
                var d = Dist2D(ov.X, ov.Z, clusters[i].X, clusters[i].Z);
                if (d <= ClusterRadiusM && d < bestDist)
                {
                    bestDist = d;
                    matched = i;
                }
            }
            if (matched >= 0)
            {
                var c = clusters[matched];
                c.Objs.Add(ov);
                clusters[matched] = (c.Objs.Average(x => x.X), c.Objs.Average(x => x.Z), c.Objs);
            }
            else
            {
                clusters.Add((ov.X, ov.Z, new List<BaseObjectView> { ov }));
            }
        }

        foreach (var rb in registeredViews)
        {
            ComputeCounts(rb);
            summary.Registered.Add(rb);
        }

        foreach (var c in clusters)
        {
            var gx = (int)Math.Floor(c.X / 50.0);
            var gz = (int)Math.Floor(c.Z / 50.0);
            var hasFlag = c.Objs.Any(o => o.Kind == "flag");
            var hasStation = c.Objs.Any(o => o.Kind == "station");
            var buildCount = c.Objs.Count(o => o.Kind is "wall" or "gate" or "tower" or "flag");
            var tentCount = c.Objs.Count(o => o.Kind == "tent");
            var contCount = c.Objs.Count(o => o.Kind == "container");

            var isBase = hasFlag || hasStation || (buildCount + tentCount >= 2) || (contCount >= 2) || (buildCount >= 1 && contCount >= 1);
            var view = new BaseClusterView
            {
                Id = (isBase ? "unreg_" : "stash_") + $"{gx}_{gz}",
                Category = isBase ? "unregistered" : "stash",
                Name = isBase
                    ? $"Unregistered ({Math.Round(c.X)} / {Math.Round(c.Z)})"
                    : (c.Objs[0].Type),
                X = Math.Round(c.X, 1),
                Z = Math.Round(c.Z, 1),
                RadiusM = isBase ? ClusterRadiusM : 15.0,
                HasFlagVerified = hasFlag,
                Objects = c.Objs,
            };
            ComputeCounts(view);
            if (isBase) summary.Unregistered.Add(view);
            else summary.Stashes.Add(view);
        }

        summary.Unregistered = summary.Unregistered.OrderByDescending(b => b.Objects.Count).ToList();
        summary.Stashes = summary.Stashes.OrderByDescending(b => b.TotalItemsInContainers).ToList();
        return summary;
    }

    private static void ComputeCounts(BaseClusterView view)
    {
        view.FlagsCount = view.Objects.Count(o => o.Kind == "flag");
        view.WallsCount = view.Objects.Count(o => o.Kind == "wall");
        view.GatesCount = view.Objects.Count(o => o.Kind == "gate");
        view.TowersCount = view.Objects.Count(o => o.Kind == "tower");
        view.TentsCount = view.Objects.Count(o => o.Kind == "tent");
        view.ContainersCount = view.Objects.Count(o => o.Kind is "container" or "station");
        view.TotalItemsInContainers = view.Objects.Sum(o => o.ItemCount);
        if (view.FlagsCount > 0) view.HasFlagVerified = true;
    }

    private static void AttachBuilders(List<BaseClusterView> clusters, List<BaseAuditEntry> events)
    {
        if (events.Count == 0) return;
        foreach (var c in clusters)
        {
            var maxR = Math.Max(c.RadiusM + RegisteredMarginM, ClusterRadiusM);
            var matching = events.Where(e =>
                string.Equals(e.BaseId, c.Id, StringComparison.OrdinalIgnoreCase) ||
                Dist2D(e.X, e.Z, c.X, c.Z) <= maxR).ToList();
            if (matching.Count == 0) continue;

            c.LastActivityAtUtc = matching.Max(e => e.TimestampUtc);
            c.Builders = matching
                .Where(e => !string.IsNullOrWhiteSpace(e.Steam64))
                .GroupBy(e => e.Steam64, StringComparer.OrdinalIgnoreCase)
                .Select(g => new BaseBuilderStat
                {
                    Steam64 = g.Key,
                    Name = g.Select(x => x.PlayerName).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n)) ?? g.Key,
                    EventsCount = g.Count(),
                    BuildEvents = g.Count(x => x.Kind is "place" or "build" or "dismantle" or "destroy"),
                    CargoEvents = g.Count(x => x.Kind is "cargo_in" or "cargo_out"),
                    LastAtUtc = g.Max(x => x.TimestampUtc),
                })
                .OrderByDescending(b => b.EventsCount)
                .Take(10)
                .ToList();
        }
    }

    public static (string Name, int Size) DetectMap(string? template)
    {
        var t = (template ?? "").ToLowerInvariant();
        if (t.Contains("enoch") || t.Contains("livonia")) return ("enoch", 12800);
        if (t.Contains("sakhal")) return ("sakhal", 15360);
        return ("chernarusplus", 15360);
    }

    public static bool ValidateTeleportCoords(double x, double y, double z, int mapSize, out string error)
    {
        if (!double.IsFinite(x) || !double.IsFinite(y) || !double.IsFinite(z))
        {
            error = "Coordinates must be finite numbers.";
            return false;
        }
        if (x <= 0 || z <= 0 || x > mapSize || z > mapSize)
        {
            error = $"Coordinates out of map bounds (1..{mapSize}).";
            return false;
        }
        if (y < 0 || y > 2000)
        {
            error = "Invalid height Y (use 0 for auto ground level).";
            return false;
        }
        error = "";
        return true;
    }

    private List<(double X, double Z, double Radius)> ReadStaticStationExclusions()
    {
        var list = new List<(double X, double Z, double Radius)>();
        var ecoDir = Path.Combine(_ctx.ProfilesPath, "Vatra", "Economy");

        try
        {
            var szPath = Path.Combine(ecoDir, "safezones.json");
            if (File.Exists(szPath))
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(szPath, Encoding.UTF8));
                if (doc.RootElement.TryGetProperty("zones", out var zones) && zones.ValueKind == JsonValueKind.Array)
                {
                    foreach (var zEl in zones.EnumerateArray())
                    {
                        var x = zEl.TryGetProperty("x", out var xv) && xv.TryGetDouble(out var xd) ? xd : 0;
                        var z = zEl.TryGetProperty("z", out var zv) && zv.TryGetDouble(out var zd) ? zd : 0;
                        var r = zEl.TryGetProperty("radiusM", out var rv) && rv.TryGetDouble(out var rd) ? rd : 0;
                        if (x > 0 && z > 0 && r > 0) list.Add((x, z, r + 25.0));
                    }
                }
            }
        }
        catch { }

        void AddPositionsFromArray(string fileName, string arrayProp, double radius)
        {
            try
            {
                var p = Path.Combine(ecoDir, fileName);
                if (!File.Exists(p)) return;
                using var doc = JsonDocument.Parse(File.ReadAllText(p, Encoding.UTF8));
                if (doc.RootElement.TryGetProperty(arrayProp, out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in arr.EnumerateArray())
                    {
                        var pos = item.TryGetProperty("position", out var pv) && pv.ValueKind == JsonValueKind.String ? pv.GetString() : null;
                        var (x, z) = ParseXZ(pos);
                        if (x > 0 && z > 0) list.Add((x, z, radius));
                    }
                }
            }
            catch { }
        }

        AddPositionsFromArray("traders.json", "traders", 45.0);
        AddPositionsFromArray("garage.json", "terminals", 10.0);
        return list;
    }

    private static (double X, double Z) ParseXZ(string? pos)
    {
        if (string.IsNullOrWhiteSpace(pos)) return (0, 0);
        var parts = pos.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 3) return (0, 0);
        double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var x);
        double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out var z);
        return (x, z);
    }

    private static double Dist2D(double ax, double az, double bx, double bz)
    {
        var dx = ax - bx;
        var dz = az - bz;
        return Math.Sqrt(dx * dx + dz * dz);
    }
}
