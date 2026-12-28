using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Warden.Core.Steam;

public sealed record WorkshopItem(string Id, string Title, long Size, long Updated, long Subscriptions, string Preview, string App);

/// <summary>Steam Workshop: item details (public Web API, no key needed) and text search (community browse page).</summary>
public sealed partial class Workshop
{
    public const string DayZAppId = "221100";
    private readonly HttpClient _http;

    public Workshop(HttpClient? http = null)
    {
        _http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        if (!_http.DefaultRequestHeaders.UserAgent.Any()) _http.DefaultRequestHeaders.UserAgent.ParseAdd("Warden-DayZ-Manager/0.1");
    }

    public async Task<List<WorkshopItem>> DetailsAsync(IEnumerable<string> ids, CancellationToken ct = default)
    {
        var list = ids.Where(i => IdRx().IsMatch(i)).Distinct().ToList();
        if (list.Count == 0) return new();
        var form = new List<KeyValuePair<string, string>> { new("itemcount", list.Count.ToString()) };
        for (var i = 0; i < list.Count; i++) form.Add(new($"publishedfileids[{i}]", list[i]));
        using var res = await _http.PostAsync("https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/", new FormUrlEncodedContent(form), ct);
        res.EnsureSuccessStatusCode();
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct));
        return ParseDetails(doc.RootElement);
    }

    public static List<WorkshopItem> ParseDetails(JsonElement root)
    {
        var outp = new List<WorkshopItem>();
        if (!root.TryGetProperty("response", out var r) || !r.TryGetProperty("publishedfiledetails", out var arr)) return outp;
        foreach (var d in arr.EnumerateArray())
        {
            if (!d.TryGetProperty("result", out var res) || res.GetInt32() != 1) continue;
            outp.Add(new WorkshopItem(
                S(d, "publishedfileid"), S(d, "title"), L(d, "file_size"), L(d, "time_updated"),
                L(d, "subscriptions"), S(d, "preview_url"), S(d, "consumer_app_id")));
        }
        return outp;
    }

    /// <summary>Search by name, numeric id or a workshop URL. Keeps Steam's relevance order.</summary>
    public async Task<List<WorkshopItem>> SearchAsync(string query, CancellationToken ct = default)
    {
        query = query.Trim();
        var idm = Regex.Match(query, @"id=(\d+)");
        if (idm.Success) query = idm.Groups[1].Value;
        if (IdRx().IsMatch(query)) return (await DetailsAsync(new[] { query }, ct)).Where(d => d.App == DayZAppId || d.App == "").ToList();
        if (query.Length < 2) return new();
        var url = "https://steamcommunity.com/workshop/browse/?appid=221100&browsesort=textsearch&section=readytouseitems&actualsort=textsearch&p=1&searchtext=" + Uri.EscapeDataString(query);
        var html = await _http.GetStringAsync(url, ct);
        var ids = ParseSearchIds(html);
        if (ids.Count == 0) return new();
        var det = await DetailsAsync(ids, ct);
        return ids.Select(id => det.FirstOrDefault(d => d.Id == id)).Where(d => d != null).Select(d => d!).ToList();
    }

    public static List<string> ParseSearchIds(string html)
    {
        var ids = Regex.Matches(html, "data-publishedfileid=\"(\\d+)\"").Select(m => m.Groups[1].Value).Distinct().Take(12).ToList();
        if (ids.Count == 0) ids = Regex.Matches(html, @"sharedfile_(\d+)").Select(m => m.Groups[1].Value).Distinct().Take(12).ToList();
        // current page layout: plain links to the items, in relevance order
        if (ids.Count == 0) ids = Regex.Matches(html, @"filedetails/\?id=(\d+)").Select(m => m.Groups[1].Value).Distinct().Take(12).ToList();
        return ids;
    }

    /// <summary>id -> timeupdated of the copy SteamCMD downloaded (appworkshop_221100.acf).</summary>
    public static Dictionary<string, long> Installed(string workshopDir)
    {
        var res = new Dictionary<string, long>();
        var acf = Path.Combine(workshopDir, "steamapps", "workshop", $"appworkshop_{DayZAppId}.acf");
        if (!File.Exists(acf)) return res;
        var txt = File.ReadAllText(acf);
        var i = txt.IndexOf("\"WorkshopItemsInstalled\"", StringComparison.Ordinal);
        if (i < 0) return res;
        var j = txt.IndexOf("\"WorkshopItemDetails\"", i, StringComparison.Ordinal);
        if (j < 0) j = txt.Length;
        foreach (Match m in Regex.Matches(txt[i..j], "\"(\\d+)\"\\s*\\{[^}]*?\"timeupdated\"\\s*\"(\\d+)\""))
            res[m.Groups[1].Value] = long.Parse(m.Groups[2].Value);
        return res;
    }

    /// <summary>
    /// The library holds this version of the item (or a newer one) and all of it: the folder has exactly the size Steam recorded.
    /// Works for SteamCMD's folder and for a Steam client library.
    /// </summary>
    public static bool Complete(string library, string id, long version)
    {
        try
        {
            var acf = Path.Combine(library, "steamapps", "workshop", $"appworkshop_{DayZAppId}.acf");
            var dir = ContentDir(library, id);
            if (!File.Exists(acf) || !Directory.Exists(dir)) return false;
            if (!Installed(library).TryGetValue(id, out var have) || have < version) return false;
            var txt = File.ReadAllText(acf);
            var j = txt.IndexOf("\"WorkshopItemDetails\"", StringComparison.Ordinal);
            var m = Regex.Match(j < 0 ? txt : txt[..j], $"\"{id}\"\\s*\\{{[^}}]*?\"size\"\\s*\"(\\d+)\"");
            if (!m.Success) return false;
            var size = new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length);
            return size > 0 && size == long.Parse(m.Groups[1].Value);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; }
    }

    public static string ContentDir(string workshopDir, string id) =>
        Path.Combine(workshopDir, "steamapps", "workshop", "content", DayZAppId, id);

    public static string FolderName(string title)
    {
        var n = Regex.Replace(title, "[^A-Za-z0-9_\\-]", "");
        return "@" + (n.Length == 0 ? "Mod" : n);
    }

    [GeneratedRegex(@"^\d+$")]
    private static partial Regex IdRx();

    private static string S(JsonElement e, string n) => e.TryGetProperty(n, out var v) ? (v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : v.GetRawText()) : "";
    private static long L(JsonElement e, string n)
    {
        if (!e.TryGetProperty(n, out var v)) return 0;
        if (v.ValueKind == JsonValueKind.Number) return v.GetInt64();
        return long.TryParse(v.GetString(), out var x) ? x : 0;
    }
}
