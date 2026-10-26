#if WINDOWS
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using Warden.Core.Server;
#endif

namespace Warden;

/// <summary>OS integration: tray icon (Windows) and error boxes.</summary>
public static class Platform
{
#if WINDOWS
    public static bool TrayAvailable => true;

    public static void ShowError(string text) =>
        MessageBox.Show(text, "Warden - DayZ Manager", MessageBoxButtons.OK, MessageBoxIcon.Error);

    public static void RunTray(AppState st, string url, CancellationToken stopping)
    {
        var t = new Thread(() =>
        {
            Application.EnableVisualStyles();
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
            using var tray = new Tray(st, url);
            stopping.Register(() => { try { tray.Invoke(Application.ExitThread); } catch { } });
            Application.Run();
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join();
    }
#else
    public static bool TrayAvailable => false;
    public static void ShowError(string text) { }
    public static void RunTray(AppState st, string url, CancellationToken stopping) { }
#endif
}

#if WINDOWS
internal sealed class Tray : IDisposable
{
    private static readonly Dictionary<string, Dictionary<string, string>> Text = new()
    {
        ["uk"] = new()
        {
            ["open"] = "Відкрити панель", ["start"] = "Старт", ["restart"] = "Перезапуск", ["stop"] = "Стоп", ["exit"] = "Вийти з Warden",
            ["running"] = "Сервер працює", ["starting"] = "Запуск…", ["stopped"] = "Сервер зупинено", ["crashloop"] = "Сервер падає при старті",
            ["crashed"] = "Сервер впав - Warden перезапускає його", ["modUpdates"] = "Є оновлення модів",
            ["exitConfirm"] = "Закрити Warden? Сервер DayZ продовжить працювати.",
        },
        ["en"] = new()
        {
            ["open"] = "Open panel", ["start"] = "Start", ["restart"] = "Restart", ["stop"] = "Stop", ["exit"] = "Exit Warden",
            ["running"] = "Server running", ["starting"] = "Starting…", ["stopped"] = "Server stopped", ["crashloop"] = "Server crashes on start",
            ["crashed"] = "Server crashed - Warden is restarting it", ["modUpdates"] = "Mod updates available",
            ["exitConfirm"] = "Close Warden? The DayZ server keeps running.",
        },
    };

    private readonly AppState _st;
    private readonly string _url;
    private readonly NotifyIcon _icon;
    private readonly ContextMenuStrip _menu;
    private readonly System.Windows.Forms.Timer _timer;
    private readonly Dictionary<string, Icon> _icons;
    private readonly Control _sync = new();
    private string _state = "";

    private string T(string k)
    {
        var lang = _st.Store.Current.Language == "en" ? "en" : "uk";
        return Text[lang][k];
    }

    public Tray(AppState st, string url)
    {
        _st = st; _url = url;
        _sync.CreateControl();
        _icons = new() { ["running"] = MakeIcon(Color.FromArgb(74, 222, 128)), ["starting"] = MakeIcon(Color.FromArgb(251, 191, 36)), ["stopped"] = MakeIcon(Color.FromArgb(148, 163, 184)), ["crashloop"] = MakeIcon(Color.FromArgb(248, 113, 113)) };
        _menu = new ContextMenuStrip { Renderer = new DarkRenderer(), Font = new Font("Segoe UI", 10), ShowImageMargin = false, Padding = new Padding(0, 4, 0, 4) };
        Item("status", null).Enabled = false;
        _menu.Items.Add(new ToolStripSeparator());
        Item("open", () => Browser.Open(_url), bold: true);
        _menu.Items.Add(new ToolStripSeparator());
        Item("start", () => Try(() => { if (!File.Exists(_st.Ctx.ExePath)) throw new WardenException("noServerExe", "Server exe not found: " + _st.Ctx.ExePath); _st.Host.Supervisor.RequestStart(); }));
        Item("restart", () => Try(_st.Host.Supervisor.RequestRestart));
        Item("stop", () => Try(_st.Host.Supervisor.RequestStop));
        _menu.Items.Add(new ToolStripSeparator());
        Item("exit", () =>
        {
            if (MessageBox.Show(T("exitConfirm"), "Warden - DayZ Manager", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK)
                _st.Quit?.Invoke();
        });
        _icon = new NotifyIcon { ContextMenuStrip = _menu, Visible = true, Icon = _icons["stopped"], Text = "Warden" };
        _icon.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Browser.Open(_url); };
        _st.Host.Notice += (key, level) => Invoke(() => Balloon(T(key), level == Warden.Core.Server.LogLevel.Error ? ToolTipIcon.Error : ToolTipIcon.Warning));
        _st.LanguageChanged += _ => Invoke(() => { _state = ""; Relabel(); Refresh(); });
        _timer = new System.Windows.Forms.Timer { Interval = 1000 };
        _timer.Tick += (_, _) => Refresh();
        _timer.Start();
        Relabel();
        Refresh();
    }

    public void Invoke(Action a)
    {
        if (_sync.IsDisposed) return;
        if (_sync.InvokeRequired) _sync.BeginInvoke(a); else a();
    }

    private ToolStripMenuItem Item(string name, Action? click, bool bold = false)
    {
        var it = new ToolStripMenuItem { Name = name, Padding = new Padding(8, 5, 16, 5) };
        if (bold) it.Font = new Font("Segoe UI Semibold", 10);
        if (click != null) it.Click += (_, _) => click();
        _menu.Items.Add(it);
        return it;
    }

    private void Try(Action a)
    {
        try { a(); } catch (Exception ex) { Balloon(ex.Message, ToolTipIcon.Error); }
    }

    private void Balloon(string text, ToolTipIcon kind)
    {
        try { _icon.ShowBalloonTip(5000, "Warden", text, kind); } catch { }
    }

    private void Relabel()
    {
        foreach (var k in new[] { "open", "start", "restart", "stop", "exit" }) _menu.Items[k]!.Text = T(k);
    }

    private void Refresh()
    {
        var sup = _st.Host.Supervisor;
        var running = _st.Host.ServerRunning;
        var state = sup.State == ServerState.CrashLoop ? "crashloop" : running && sup.State == ServerState.Running ? "running" : running || sup.Desired ? "starting" : "stopped";
        if (state == _state) return;
        _state = state;
        _icon.Icon = _icons[state];
        var label = T(state);
        _icon.Text = ("Warden - " + label).Length > 63 ? label : "Warden - " + label;
        _menu.Items["status"]!.Text = label;
        _menu.Items["start"]!.Enabled = !(running || sup.Desired);
        _menu.Items["restart"]!.Enabled = running;
        _menu.Items["stop"]!.Enabled = running || sup.Desired;
    }

    /// <summary>Rounded tile with the Warden "W" and a status dot. No external files.</summary>
    private static Icon MakeIcon(Color dot)
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            using var path = new GraphicsPath();
            const int r = 8, w = 30;
            path.AddArc(1, 1, r, r, 180, 90); path.AddArc(1 + w - r, 1, r, r, 270, 90);
            path.AddArc(1 + w - r, 1 + w - r, r, r, 0, 90); path.AddArc(1, 1 + w - r, r, r, 90, 90); path.CloseFigure();
            using (var bg = new SolidBrush(Color.FromArgb(0, 77, 99))) g.FillPath(bg, path);
            // the same "W" as the panel favicon and the exe icon
            using (var pen = new Pen(Color.FromArgb(151, 240, 255), 3.4f) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round })
                g.DrawLines(pen, new[] { new PointF(7, 9.5f), new PointF(10.8f, 22.5f), new PointF(16, 13.2f), new PointF(21.2f, 22.5f), new PointF(25, 9.5f) });
            using (var ring = new SolidBrush(Color.FromArgb(10, 25, 35))) g.FillEllipse(ring, 18, 18, 14, 14);
            using (var d = new SolidBrush(dot)) g.FillEllipse(d, 20, 20, 10, 10);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    public void Dispose()
    {
        _timer.Dispose();
        _icon.Visible = false;
        _icon.Dispose();
        _menu.Dispose();
        _sync.Dispose();
    }

    private sealed class DarkColors : ProfessionalColorTable
    {
        private static readonly Color Bg = Color.FromArgb(17, 34, 46), Hover = Color.FromArgb(29, 61, 74), Line = Color.FromArgb(44, 74, 94);
        public override Color ToolStripDropDownBackground => Bg;
        public override Color ImageMarginGradientBegin => Bg;
        public override Color ImageMarginGradientMiddle => Bg;
        public override Color ImageMarginGradientEnd => Bg;
        public override Color MenuBorder => Line;
        public override Color MenuItemBorder => Hover;
        public override Color MenuItemSelected => Hover;
        public override Color MenuItemSelectedGradientBegin => Hover;
        public override Color MenuItemSelectedGradientEnd => Hover;
        public override Color SeparatorDark => Line;
        public override Color SeparatorLight => Bg;
    }

    private sealed class DarkRenderer : ToolStripProfessionalRenderer
    {
        public DarkRenderer() : base(new DarkColors()) { RoundedEdges = false; }
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor = e.Item.Enabled ? Color.FromArgb(220, 233, 239) : Color.FromArgb(108, 133, 148);
            if (e.Item.Name == "status") e.TextColor = Color.FromArgb(159, 182, 194);
            base.OnRenderItemText(e);
        }
        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            var y = e.Item.Height / 2;
            using var p = new Pen(Color.FromArgb(44, 74, 94));
            e.Graphics.DrawLine(p, 10, y, e.Item.Width - 10, y);
        }
    }
}
#endif
