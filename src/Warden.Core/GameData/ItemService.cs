using System.Collections.Concurrent;
using System.Text.Json;
using Warden.Core.Server;

namespace Warden.Core.GameData;

/// <summary>
/// Item tooltips: the class index (built in the background from the server's PBOs, cached) and pictures
/// (own folder first, then DayZ Wiki thumbnails, cached; a miss is remembered for a week).
/// </summary>
public sealed class ItemService
{
    private readonly object _lock = new();
    private Dictionary<string, ItemInfo>? _items;
    private List<string> _errors = new();
    private string? _sig;
    private Task? _building;
    private DateTime _checked = DateTime.MinValue;
    private string _state = "none";
    private string? _error;

    private readonly HttpClient _http;
    private readonly SemaphoreSlim _fetch = new(2);
    private readonly ConcurrentDictionary<string, Task<string?>> _inflight = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>The wiki could not be reached: do not ask again for a while (no internet, firewall).</summary>
    private DateTime _offlineUntil = DateTime.MinValue;

    /// <summary>MediaWiki api.php of the wiki the pictures come from.</summary>
    public string WikiApi { get; set; } = "https://dayz.wiki.gg/api.php";
    /// <summary>Pictures are taken only from these hosts (dayz.wiki.gg serves its own images).</summary>
    public static readonly string[] ImageHosts = { "dayz.wiki.gg" };
    /// <summary>Written into the cache folder: a cache from another source is dropped.</summary>
    public const string Source = "dayz.wiki.gg";
    public static readonly string[] Exts = { ".png", ".jpg", ".jpeg", ".webp", ".gif" };

    public ItemService(HttpClient? http = null)
    {
        _http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        if (!_http.DefaultRequestHeaders.UserAgent.Any()) _http.DefaultRequestHeaders.UserAgent.ParseAdd("Warden-DayZ-Manager/1.0");
    }

    private static IEnumerable<string> ModDirs(ServerContext ctx) =>
        ctx.Profile.Mods.Where(m => m.Enabled).Select(m => ctx.ModDir(m.Name));

    /// <summary>Current index; starts a (re)build in the background when there is none or a PBO changed.</summary>
    public (string State, Dictionary<string, ItemInfo>? Items, int Errors, string? Error) Index(ServerContext ctx)
    {
        lock (_lock)
        {
            if (_building != null && !_building.IsCompleted) return ("building", _items, _errors.Count, _error);
            if (_items != null && DateTime.UtcNow - _checked < TimeSpan.FromSeconds(60)) return (_state, _items, _errors.Count, _error);
            _checked = DateTime.UtcNow;
        }
        List<ItemIndex.Source> pbos;
        string sig;
        try
        {
            if (string.IsNullOrWhiteSpace(ctx.ServerDir) || !Directory.Exists(ctx.ServerDir)) return ("noserver", null, 0, null);
            pbos = ItemIndex.Pbos(ctx.ServerDir, ModDirs(ctx));
            sig = ItemIndex.Signature(pbos);
        }
        catch (Exception ex) { return ("error", _items, 0, ex.Message); }
        lock (_lock)
        {
            if (_items != null && _sig == sig) return (_state = "ready", _items, _errors.Count, _error);
            if (pbos.Count == 0) return ("noserver", null, 0, null);
            var cache = Path.Combine(ctx.StateDir, "item-index.json");
            if (_items == null && ItemIndex.LoadCache(cache, sig) is { } c)
            {
                _items = c.Items; _errors = c.Errors; _sig = sig; _state = "ready";
                return ("ready", _items, _errors.Count, null);
            }
            _state = "building";
            var log = ctx.Log;
            _building = Task.Run(() =>
            {
                try
                {
                    var sw = System.Diagnostics.Stopwatch.StartNew();
                    var errs = new List<string>();
                    var items = ItemIndex.Build(pbos, errs);
                    try { ItemIndex.SaveCache(cache, sig, items, errs); } catch { }
                    lock (_lock) { _items = items; _errors = errs; _sig = sig; _state = "ready"; _error = null; }
                    log.Info($"Item index: {items.Count} classes from {pbos.Count} PBOs in {sw.Elapsed.TotalSeconds:0.0} s" + (errs.Count > 0 ? $", {errs.Count} skipped" : "") + ".");
                }
                catch (Exception ex)
                {
                    lock (_lock) { _state = "error"; _error = ex.Message; }
                    log.Warn("Item index: " + ex.Message);
                }
            });
            return ("building", _items, _errors.Count, null);
        }
    }

    public ItemInfo? Info(ServerContext ctx, string cls)
    {
        var (_, items, _, _) = Index(ctx);
        return items != null && items.TryGetValue(cls, out var i) ? i : null;
    }

    // ---------------------------------------------------------------- pictures

    public static bool SafeClass(string cls) => cls.Length is > 0 and <= 120 && cls.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.') && !cls.Contains("..");

    /// <summary>Folder where the user can put own pictures (ClassName.png/.jpg/.webp).</summary>
    public static string UserDir(string dataDir) => Path.Combine(dataDir, "item-images");
    private static string CacheDir(ServerContext ctx) => Path.Combine(ctx.StateDir, "item-images-cache");

    /// <summary>Path of the picture for a class, or null. "wiki" = whether to look it up on the wiki when there is none yet.</summary>
    public async Task<(string? Path, string? From)> Image(ServerContext ctx, string dataDir, string cls, bool wiki, CancellationToken ct = default)
    {
        if (!SafeClass(cls)) return (null, null);
        foreach (var ext in Exts)
        {
            var p = Path.Combine(UserDir(dataDir), cls + ext);
            if (File.Exists(p)) return (p, "own");
        }
        var cdir = CacheDir(ctx);
        EnsureSource(cdir);
        foreach (var ext in Exts)
        {
            var p = Path.Combine(cdir, cls + ext);
            if (File.Exists(p)) return (p, "wiki");
        }
        var miss = Path.Combine(cdir, cls + ".none");
        if (File.Exists(miss) && DateTime.UtcNow - File.GetLastWriteTimeUtc(miss) < TimeSpan.FromDays(7)) return (null, null);
        if (!wiki || DateTime.UtcNow < _offlineUntil) return (null, null);
        var name = Info(ctx, cls)?.Name;
        var got = await _inflight.GetOrAdd(cls, _ => FetchWiki(cdir, cls, name, ct));
        _inflight.TryRemove(cls, out _);
        return got != null ? (got, "wiki") : (null, null);
    }

    private async Task<string?> FetchWiki(string cdir, string cls, string? name, CancellationToken ct)
    {
        await _fetch.WaitAsync(ct);
        try
        {
            Directory.CreateDirectory(cdir);
            string? thumb;
            try { thumb = await FindThumb(cls, name, ct); }
            catch (Exception) when (!ct.IsCancellationRequested) { _offlineUntil = DateTime.UtcNow.AddMinutes(10); return null; } // offline / blocked: try again later
            if (thumb == null) { await File.WriteAllTextAsync(Path.Combine(cdir, cls + ".none"), DateTime.UtcNow.ToString("o"), ct); return null; }
            if (!Uri.TryCreate(thumb, UriKind.Absolute, out var u) || u.Scheme != "https" || !ImageHosts.Any(h => u.Host.Equals(h, StringComparison.OrdinalIgnoreCase))) return null;
            try
            {
                using var resp = await _http.GetAsync(u, HttpCompletionOption.ResponseHeadersRead, ct);
                if (!resp.IsSuccessStatusCode) return null;
                var type = resp.Content.Headers.ContentType?.MediaType ?? "";
                var ext = type switch { "image/png" => ".png", "image/jpeg" => ".jpg", "image/webp" => ".webp", "image/gif" => ".gif", _ => null };
                if (ext == null) return null;
                if (resp.Content.Headers.ContentLength is > 3_000_000) return null;
                var bytes = await resp.Content.ReadAsByteArrayAsync(ct);
                if (bytes.Length > 3_000_000 || bytes.Length < 16) return null;
                var path = Path.Combine(cdir, cls + ext);
                await File.WriteAllBytesAsync(path + ".tmp", bytes, ct);
                File.Move(path + ".tmp", path, true);
                return path;
            }
            catch (Exception) when (!ct.IsCancellationRequested) { return null; }
        }
        finally { _fetch.Release(); }
    }

    /// <summary>
    /// The picture of a class on dayz.wiki.gg: the file named after the class (the wiki names item pictures like
    /// "AKM.png"), else the main picture of the item page (in-game name first, then the class name), else the first
    /// picture on that page. Null when the wiki has none.
    /// </summary>
    private async Task<string?> FindThumb(string cls, string? name, CancellationToken ct)
    {
        async Task<JsonElement?> Query(string args)
        {
            using var doc = JsonDocument.Parse(await _http.GetStringAsync(WikiApi + "?action=query&format=json&redirects=1&" + args, ct));
            return doc.RootElement.TryGetProperty("query", out var q) ? q.Clone() : null;
        }
        static IEnumerable<JsonElement> Pages(JsonElement? q) =>
            q is { } x && x.TryGetProperty("pages", out var p) ? p.EnumerateObject().Select(o => o.Value) : Enumerable.Empty<JsonElement>();
        static string? Info(JsonElement page) =>
            page.TryGetProperty("imageinfo", out var ii) && ii.GetArrayLength() > 0
                ? (ii[0].TryGetProperty("thumburl", out var t) ? t.GetString() : ii[0].TryGetProperty("url", out var u) ? u.GetString() : null)
                : null;

        // 1. File:<Class>.png
        foreach (var pg in Pages(await Query("prop=imageinfo&iiprop=url&iiurlwidth=320&titles=" + Uri.EscapeDataString("File:" + cls + ".png"))))
            if (!pg.TryGetProperty("missing", out _) && Info(pg) is { Length: > 0 } f) return f;

        // 2. the item page: its main picture, or the first picture on it
        var titles = new List<string>();
        if (!string.IsNullOrWhiteSpace(name)) titles.Add(name.Trim());
        if (!titles.Contains(cls, StringComparer.OrdinalIgnoreCase)) titles.Add(cls);
        var q = await Query("prop=pageimages|images&piprop=thumbnail&pithumbsize=320&imlimit=20&titles=" + Uri.EscapeDataString(string.Join("|", titles)));
        if (q is not { } qq) return null;
        // follow normalized/redirected titles back to what was asked, so the in-game name wins over the class name
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var kind in new[] { "normalized", "redirects" })
            if (qq.TryGetProperty(kind, out var arr)) foreach (var x in arr.EnumerateArray()) map[x.GetProperty("to").GetString() ?? ""] = x.GetProperty("from").GetString() ?? "";
        string Orig(string t) { for (var i = 0; i < 4 && map.TryGetValue(t, out var f); i++) t = f; return t; }
        var byTitle = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);
        foreach (var pg in Pages(q))
            if (!pg.TryGetProperty("missing", out _) && pg.TryGetProperty("title", out var tt)) byTitle[Orig(tt.GetString() ?? "")] = pg;
        foreach (var t in titles)
        {
            if (!byTitle.TryGetValue(t, out var pg)) continue;
            if (pg.TryGetProperty("thumbnail", out var th) && th.TryGetProperty("source", out var src) && src.GetString() is { Length: > 0 } s) return s;
            if (!pg.TryGetProperty("images", out var imgs)) continue;
            var file = imgs.EnumerateArray().Select(x => x.TryGetProperty("title", out var it) ? it.GetString() ?? "" : "")
                .FirstOrDefault(x => Exts.Any(e => x.EndsWith(e, StringComparison.OrdinalIgnoreCase)) && !x.Contains("icon", StringComparison.OrdinalIgnoreCase));
            if (file == null) continue;
            foreach (var fp in Pages(await Query("prop=imageinfo&iiprop=url&iiurlwidth=320&titles=" + Uri.EscapeDataString(file))))
                if (Info(fp) is { Length: > 0 } u2) return u2;
        }
        return null;
    }

    /// <summary>A cache made from another wiki is dropped once, so pictures come from the current source.</summary>
    private static void EnsureSource(string cdir)
    {
        try
        {
            var mark = Path.Combine(cdir, "source.txt");
            if (File.Exists(mark) && File.ReadAllText(mark).Trim() == Source) return;
            if (Directory.Exists(cdir)) foreach (var f in Directory.GetFiles(cdir)) try { File.Delete(f); } catch { }
            Directory.CreateDirectory(cdir);
            File.WriteAllText(mark, Source);
        }
        catch { }
    }

    /// <summary>Forget wiki pictures and misses (e.g. after the wiki changed).</summary>
    public static int ClearCache(ServerContext ctx)
    {
        var dir = CacheDir(ctx);
        if (!Directory.Exists(dir)) return 0;
        var n = 0;
        foreach (var f in Directory.GetFiles(dir)) try { File.Delete(f); n++; } catch { }
        return n;
    }
}
