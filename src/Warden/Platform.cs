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
        MessageBox.Show(text, "Warden - DayZ Server Manager", MessageBoxButtons.OK, MessageBoxIcon.Error);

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
        _icons = new[] { "running", "starting", "stopped", "crashloop" }.ToDictionary(k => k, k => MakeIcon(DotColor(k)));
        _menu = new ContextMenuStrip { Renderer = new DarkRenderer(), Font = new Font("Segoe UI", 10), ShowImageMargin = false, ShowCheckMargin = false, Padding = new Padding(6, 6, 6, 6), DropShadowEnabled = true };
        // Windows 11: rounded corners and a thin border like the app's own menus (ignored on Windows 10)
        _menu.Opening += (_, _) => Rounded(_menu.Handle);
        Item("status", null).Enabled = false;
        _menu.Items.Add(new ToolStripSeparator { Margin = new Padding(0, 3, 0, 3) });
        Item("open", () => Browser.Open(_url), bold: true);
        _menu.Items.Add(new ToolStripSeparator { Margin = new Padding(0, 3, 0, 3) });
        Item("start", () => Try(() => { if (!File.Exists(_st.Ctx.ExePath)) throw new WardenException("noServerExe", "Server exe not found: " + _st.Ctx.ExePath); _st.Host.Supervisor.RequestStart(); }));
        Item("restart", () => Try(_st.Host.Supervisor.RequestRestart));
        Item("stop", () => Try(_st.Host.Supervisor.RequestStop));
        _menu.Items.Add(new ToolStripSeparator { Margin = new Padding(0, 3, 0, 3) });
        Item("exit", () =>
        {
            if (MessageBox.Show(T("exitConfirm"), "Warden - DayZ Server Manager", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK)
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
        var it = new ToolStripMenuItem { Name = name, Padding = new Padding(6, 7, 28, 7), Margin = new Padding(0, 1, 0, 1), AutoSize = true };
        if (bold) it.Font = new Font("Segoe UI Semibold", 10);
        if (name == "status") it.Font = new Font("Segoe UI", 9);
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
        if (_menu.Renderer is DarkRenderer dr) dr.Dot = DotColor(state);
        _menu.Items["start"]!.Enabled = !(running || sup.Desired);
        _menu.Items["restart"]!.Enabled = running;
        _menu.Items["stop"]!.Enabled = running || sup.Desired;
    }

    private static Color DotColor(string state) => state switch
    {
        "running" => Color.FromArgb(74, 222, 128), "starting" => Color.FromArgb(251, 191, 36), "crashloop" => Color.FromArgb(248, 113, 113), _ => Color.FromArgb(148, 163, 184),
    };

    /// <summary>The Warden tag (embedded tray.png) with a status dot.</summary>
    private static Icon MakeIcon(Color dot)
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            // the Warden dog tag (same as the exe icon and the favicon), the status dot goes over its corner
            using (var src = typeof(Tray).Assembly.GetManifestResourceStream("tray.png"))
                if (src != null) using (var tag = new Bitmap(src)) g.DrawImage(tag, 0, 0, 32, 32);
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

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    private static void Rounded(IntPtr hwnd)
    {
        try
        {
            int round = 2;                                   // DWMWCP_ROUND
            DwmSetWindowAttribute(hwnd, 33, ref round, 4);   // DWMWA_WINDOW_CORNER_PREFERENCE
            int border = ColorTranslator.ToWin32(Line);
            DwmSetWindowAttribute(hwnd, 34, ref border, 4);  // DWMWA_BORDER_COLOR
        }
        catch { }
    }

    // the panel's dark theme
    private static readonly Color Bg = Color.FromArgb(19, 35, 46), Hover = Color.FromArgb(34, 58, 72), Line = Color.FromArgb(46, 70, 86),
        TextOn = Color.FromArgb(226, 236, 241), TextOff = Color.FromArgb(104, 128, 142), TextDim = Color.FromArgb(150, 172, 184);

    private sealed class DarkColors : ProfessionalColorTable
    {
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

    /// <summary>Flat dark menu: rounded hover rows inset from the edges, a status line with a coloured dot, thin separators.</summary>
    private sealed class DarkRenderer : ToolStripProfessionalRenderer
    {
        public Color Dot { get; set; } = Color.FromArgb(148, 163, 184);
        public DarkRenderer() : base(new DarkColors()) { RoundedEdges = false; }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            using var b = new SolidBrush(Bg);
            e.Graphics.FillRectangle(b, e.AffectedBounds);
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using var p = new Pen(Line);
            e.Graphics.DrawRectangle(p, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            if (!e.Item.Selected || !e.Item.Enabled || e.Item.Name == "status") return;
            var r = new Rectangle(2, 0, e.Item.Width - 4, e.Item.Height);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using var path = RoundRect(r, 6);
            using var b = new SolidBrush(Hover);
            e.Graphics.FillPath(b, path);
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            var status = e.Item.Name == "status";
            e.TextColor = status ? TextDim : e.Item.Enabled ? TextOn : TextOff;
            var rect = e.TextRectangle;
            if (status)
            {
                // a dot in the server state colour before the text
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                var d = 8; var y = rect.Top + (rect.Height - d) / 2;
                using var b = new SolidBrush(Dot);
                e.Graphics.FillEllipse(b, rect.Left, y, d, d);
                rect = new Rectangle(rect.Left + d + 8, rect.Top, rect.Width, rect.Height);
            }
            TextRenderer.DrawText(e.Graphics, e.Text, e.TextFont, rect, e.TextColor, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            var y = e.Item.Height / 2;
            using var p = new Pen(Line);
            e.Graphics.DrawLine(p, 8, y, e.Item.Width - 8, y);
        }

        private static GraphicsPath RoundRect(Rectangle r, int radius)
        {
            var p = new GraphicsPath(); var d = radius * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure(); return p;
        }
    }
}
#endif
