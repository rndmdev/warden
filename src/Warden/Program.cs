using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using Warden;
using Warden.Core.Config;
using Warden.Core.Hosting;
using Warden.Core.Server;

// ------------------------------------------------------------------ arguments
var opts = Options.Parse(args);
var dataDir = Path.GetFullPath(opts.DataDir ?? Environment.GetEnvironmentVariable("WARDEN_DATA") ?? Path.Combine(AppContext.BaseDirectory, "data"));
Directory.CreateDirectory(dataDir);
var store = new ConfigStore(dataDir);
var port = opts.Port ?? store.Current.PanelPort;
var url = $"http://localhost:{port}/";

// ------------------------------------------------------------------ single instance
using var mutex = new Mutex(true, "Warden-" + Convert.ToHexString(SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(dataDir.ToLowerInvariant())))[..16], out var first);
if (!first)
{
    if (await Browser.PingAsync(port)) { if (!opts.NoBrowser) Browser.Open(url); return 0; }
    Console.Error.WriteLine("Warden is already running for this data folder but does not answer. Close it in Task Manager and try again.");
    return 2;
}
if (await Browser.PingAsync(port, 800)) { if (!opts.NoBrowser) Browser.Open(url); return 0; }

SelfUpdate.CleanupOldFiles(Environment.ProcessPath);

// ------------------------------------------------------------------ first run
FirstRun.Ensure(store);

var st = new AppState(store, store.Current.ActiveServer, port, AppInfo.Version, opts.ToRestartArgs());
st.Host.Begin();

// ------------------------------------------------------------------ web host
var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { Args = Array.Empty<string>(), ContentRootPath = AppContext.BaseDirectory });
builder.Logging.ClearProviders();
builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, port));
var app = builder.Build();

app.Use(async (c, next) =>
{
    // DNS rebinding, CSRF Origin, case-insensitive API auth & JSON Content-Type guard
    var path = c.Request.Path.Value ?? "/";
    var origin = c.Request.Headers.Origin.FirstOrDefault();
    var contentType = c.Request.ContentType;
    var tok = c.Request.Headers["X-Warden-Token"].FirstOrDefault() ?? c.Request.Query["t"].FirstOrDefault();
    var outcome = ApiGuard.Check(c.Request.Host.Host, origin, path, c.Request.Method, contentType, tok, st.Token);
    if (outcome is ApiGuardOutcome.ForbiddenHost or ApiGuardOutcome.ForbiddenOrigin)
    {
        c.Response.StatusCode = 403;
        return;
    }
    c.Response.Headers.CacheControl = "no-store";
    c.Response.Headers.XContentTypeOptions = "nosniff";
    if (outcome == ApiGuardOutcome.Unauthorized)
    {
        c.Response.StatusCode = 401;
        await c.Response.WriteAsJsonAsync(new { errorKey = "sessionExpired" });
        return;
    }
    if (outcome == ApiGuardOutcome.UnsupportedMediaType)
    {
        c.Response.StatusCode = 415;
        await c.Response.WriteAsJsonAsync(new { error = "Content-Type must be application/json" });
        return;
    }
    try { await next(); }
    catch (WardenException ex)
    {
        c.Response.StatusCode = 400;
        await c.Response.WriteAsJsonAsync(new { errorKey = ex.Key, error = ex.Message });
    }
    catch (Exception ex) when (!c.Response.HasStarted)
    {
        st.Ctx.Log.Error($"API {path}: {ex.Message}");
        c.Response.StatusCode = 500;
        await c.Response.WriteAsJsonAsync(new { error = ex.Message });
    }
});

app.MapGet("/api/ping", () => Results.Json(new { ok = true, app = "warden", pid = Environment.ProcessId, version = AppInfo.Version }));
app.MapGet("/", () => Results.Content(Assets.Index(st.Token, store.Current.Language), "text/html; charset=utf-8"));
app.MapGet("/index.html", () => Results.Redirect("/"));
app.MapGet("/{file}.js", (string file) => Assets.Get(file + ".js", "application/javascript; charset=utf-8"));
app.MapGet("/fonts/{file}", (string file) => Assets.Get("fonts/" + file, "font/ttf"));
app.MapGet("/{file}.svg", (string file) => Assets.Get(file + ".svg", "image/svg+xml"));
Api.Map(app, st);
SetupApi.Map(app, st);
LootApi.Map(app, st);
EventsApi.Map(app, st);
SpawnableApi.Map(app, st);
PlayersApi.Map(app, st);
BasesApi.Map(app, st);
AntiCheatApi.Map(app, st);
DevApi.Map(app, st);
ItemsApi.Map(app, st);
GameplayApi.Map(app, st);
BridgeApi.Map(app, st);
PluginsApi.Map(app, st);
ExpansionAiApi.Map(app, st);

var life = app.Services.GetRequiredService<IHostApplicationLifetime>();
st.Quit = () => life.StopApplication();

try { await app.StartAsync(); }
catch (IOException ex)
{
    Console.Error.WriteLine($"Port {port} is busy ({ex.Message}). Change panelPort in {store.ConfigPath} or start with --port N.");
    Platform.ShowError($"Port {port} is busy. Change panelPort in\n{store.ConfigPath}\nor start Warden with --port N.");
    await st.Host.DisposeAsync();
    return 3;
}
st.Ctx.Log.Info($"Warden {AppInfo.Version} panel on {url} (data: {dataDir})");
Console.WriteLine($"Warden {AppInfo.Version} - {url}");
if (!opts.NoBrowser) Browser.Open(url);

if (Platform.TrayAvailable && !opts.NoTray) Platform.RunTray(st, url, life.ApplicationStopping);   // blocks on the UI thread until quit
else await app.WaitForShutdownAsync();

await app.StopAsync();
await st.Host.DisposeAsync();
return 0;

namespace Warden
{
    public sealed class AppState
    {
        public ConfigStore Store { get; }
        public ServerHost Host { get; }
        public ServerContext Ctx => Host.Ctx;
        public int Port { get; }
        public string Token { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        public IReadOnlyList<string> RestartArgs { get; }
        public Action<string>? LanguageChanged { get; set; }
        public Action? Quit { get; set; }

        public AppState(ConfigStore store, string serverId, int port = 8070, string appVersion = "0.0.0", IReadOnlyList<string>? restartArgs = null)
        {
            Store = store;
            Host = new ServerHost(store, serverId, null, appVersion);
            Port = port;
            RestartArgs = restartArgs ?? Array.Empty<string>();
        }
    }

    public static class AppInfo
    {
        public static string Version { get; } =
            (Assembly.GetEntryAssembly()?.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0").Split('+')[0];
    }

    public sealed class Options
    {
        public string? DataDir; public int? Port; public bool NoBrowser; public bool NoTray;

        public static Options Parse(string[] args)
        {
            var o = new Options();
            for (var i = 0; i < args.Length; i++)
            {
                string Next() => i + 1 < args.Length ? args[++i] : throw new ArgumentException("Missing value for " + args[i]);
                switch (args[i].ToLowerInvariant())
                {
                    case "--data": o.DataDir = Next(); break;
                    case "--port": o.Port = int.Parse(Next()); break;
                    case "--no-browser": o.NoBrowser = true; break;
                    case "--no-tray": o.NoTray = true; break;
                }
            }
            return o;
        }

        public List<string> ToRestartArgs()
        {
            var list = new List<string>();
            if (!string.IsNullOrWhiteSpace(DataDir)) { list.Add("--data"); list.Add(DataDir); }
            if (Port != null) { list.Add("--port"); list.Add(Port.Value.ToString()); }
            if (NoTray) list.Add("--no-tray");
            list.Add("--no-browser");
            return list;
        }
    }

    /// <summary>First run: an empty server profile; the panel then opens the setup wizard.</summary>
    public static class FirstRun
    {
        public static void Ensure(ConfigStore store)
        {
            if (store.Current.Servers.Count > 0) return;
            var p = new ServerProfile { Id = "main" };
            store.Update(c => { c.Servers.Add(p); c.ActiveServer = p.Id; });
            new WardenLog(Path.Combine(store.StateDir(p.Id), "warden.log")).Info("First run: created an empty server profile.");
        }
    }

    /// <summary>The panel files are embedded into the exe.</summary>
    public static class Assets
    {
        private static readonly Assembly Asm = typeof(Assets).Assembly;
        private static readonly Dictionary<string, byte[]> Cache = new();

        public static byte[]? Bytes(string name)
        {
            lock (Cache)
            {
                if (Cache.TryGetValue(name, out var b)) return b;
                using var s = Asm.GetManifestResourceStream("wwwroot/" + name);
                if (s is null) return null;
                using var ms = new MemoryStream(); s.CopyTo(ms);
                return Cache[name] = ms.ToArray();
            }
        }

        public static IResult Get(string name, string type)
        {
            if (name.Contains("..")) return Results.NotFound();
            var b = Bytes(name);
            return b is null ? Results.NotFound() : Results.Bytes(b, type);
        }

        public static string Index(string token, string lang) =>
            System.Text.Encoding.UTF8.GetString(Bytes("index.html")!).Replace("__WARDEN_TOKEN__", token).Replace("__WARDEN_LANG__", lang);
    }

    public static class Browser
    {
        public static async Task<bool> PingAsync(int port, int timeoutMs = 3000)
        {
            try
            {
                using var http = new HttpClient(new HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromMilliseconds(timeoutMs) };
                var s = await http.GetStringAsync($"http://127.0.0.1:{port}/api/ping");
                return s.Contains("\"warden\"");
            }
            catch { return false; }
        }

        /// <summary>
        /// Brings the panel to the front when it is already open (its window title is "Warden" / "● Warden"),
        /// otherwise opens it as an app window (Edge/Chrome --app) or in the default browser.
        /// </summary>
        public static void Open(string url)
        {
            try
            {
                if (OperatingSystem.IsWindows())
                {
                    if (WindowFocus.Panel()) return;
                    var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                    var pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                    foreach (var c in new[]
                    {
                        Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"), Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                        Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"), Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                    })
                    {
                        if (File.Exists(c)) { System.Diagnostics.Process.Start(c, $"--app={url} --window-size=1360,900"); return; }
                    }
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
                }
                else if (OperatingSystem.IsMacOS()) System.Diagnostics.Process.Start("open", url);
                else if (Environment.GetEnvironmentVariable("DISPLAY") != null || Environment.GetEnvironmentVariable("WAYLAND_DISPLAY") != null)
                    System.Diagnostics.Process.Start("xdg-open", url);
            }
            catch { }
        }
    }

    /// <summary>Finds an open panel window (browser window whose title is the panel's) and brings it to the front.</summary>
    internal static class WindowFocus
    {
        private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, System.Text.StringBuilder s, int max);
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder s, int max);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int cmd);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

        /// <summary>"Warden", "● Warden" (app window) or "Warden - Microsoft Edge" style (a browser tab that is the active one).</summary>
        public static bool IsPanelTitle(string title)
        {
            var t = title.TrimStart('●', ' ');
            return t == "Warden" || t.StartsWith("Warden - ") || t.StartsWith("Warden — ") || t.StartsWith("Warden – ");
        }

        public static bool Panel()
        {
            if (!OperatingSystem.IsWindows()) return false;
            var found = IntPtr.Zero;
            try
            {
                EnumWindows((h, _) =>
                {
                    if (!IsWindowVisible(h)) return true;
                    var cls = new System.Text.StringBuilder(64); GetClassName(h, cls, 64);
                    if (cls.ToString() is not ("Chrome_WidgetWin_1" or "MozillaWindowClass")) return true;
                    var title = new System.Text.StringBuilder(256); GetWindowText(h, title, 256);
                    if (!IsPanelTitle(title.ToString())) return true;
                    found = h; return false;
                }, IntPtr.Zero);
                if (found == IntPtr.Zero) return false;
                ShowWindow(found, IsIconic(found) ? 9 : 5);   // SW_RESTORE / SW_SHOW
                if (!SetForegroundWindow(found) || GetForegroundWindow() != found)
                {
                    // Windows only lets the foreground app switch windows: a tap on Alt makes this process count as one
                    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
                    SetForegroundWindow(found);
                }
                return true;
            }
            catch { return false; }
        }
    }

    public static class SystemInfo
    {
        private static long? _ram;
        public static long? TotalRamMB()
        {
            if (_ram != null) return _ram;
            try
            {
                var gc = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes;
                if (gc > 0) _ram = gc / (1024 * 1024);
            }
            catch { }
            return _ram;
        }
    }
}
