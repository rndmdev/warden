using System.Runtime.InteropServices;
using System.Text;

namespace Warden.Core.Server;

/// <summary>
/// The DayZ server console window on Windows: minimize or hide it after start, show it on demand, and make sure
/// a hidden window can still receive the close request (a clean stop saves the world). No-op on other systems.
/// </summary>
public static class ServerWindow
{
    private const int SW_HIDE = 0, SW_SHOWNORMAL = 1, SW_MINIMIZE = 6, SW_SHOWMINNOACTIVE = 7, SW_RESTORE = 9;
    private const uint WM_CLOSE = 0x0010;

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);

    public static readonly string[] Modes = { "minimized", "hidden", "normal" };

    /// <summary>Top-level, unowned windows with a title that belong to the process (visible or not).</summary>
    private static List<(IntPtr Hwnd, string Title, bool Visible)> Windows(int pid)
    {
        var list = new List<(IntPtr, string, bool)>();
        if (!OperatingSystem.IsWindows()) return list;
        EnumWindows((h, _) =>
        {
            GetWindowThreadProcessId(h, out var wp);
            if (wp != pid || GetWindow(h, 4 /* GW_OWNER */) != IntPtr.Zero) return true;
            var sb = new StringBuilder(256);
            GetWindowText(h, sb, sb.Capacity);
            if (sb.Length > 0) list.Add((h, sb.ToString(), IsWindowVisible(h)));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    /// <summary>After the server starts: wait for its window and minimize or hide it (up to a minute).</summary>
    public static void ApplyAfterStart(int pid, string mode, WardenLog log)
    {
        if (!OperatingSystem.IsWindows() || mode is not ("minimized" or "hidden")) return;
        _ = Task.Run(async () =>
        {
            try
            {
                for (var i = 0; i < 200; i++)
                {
                    await Task.Delay(300);
                    var w = Windows(pid).Where(x => x.Visible).ToList();
                    if (w.Count == 0) continue;
                    foreach (var x in w) ShowWindow(x.Hwnd, mode == "hidden" ? SW_HIDE : SW_SHOWMINNOACTIVE);
                    // the game may show its window once more while it initializes
                    await Task.Delay(2500);
                    foreach (var x in Windows(pid).Where(x => x.Visible)) ShowWindow(x.Hwnd, mode == "hidden" ? SW_HIDE : SW_SHOWMINNOACTIVE);
                    return;
                }
            }
            catch (Exception ex) { log.Warn("Server window: " + ex.Message); }
        });
    }

    /// <summary>show (restore and bring to front), minimize or hide the running server's window. False when no window was found.</summary>
    public static bool Set(int pid, string action)
    {
        if (!OperatingSystem.IsWindows()) return false;
        var w = Windows(pid);
        if (w.Count == 0) return false;
        foreach (var x in w)
        {
            switch (action)
            {
                case "show": ShowWindow(x.Hwnd, SW_RESTORE); ShowWindow(x.Hwnd, SW_SHOWNORMAL); SetForegroundWindow(x.Hwnd); break;
                case "minimize": ShowWindow(x.Hwnd, SW_MINIMIZE); break;
                case "hide": ShowWindow(x.Hwnd, SW_HIDE); break;
            }
        }
        return true;
    }

    /// <summary>"shown", "minimized" or "hidden"; null when not on Windows or there is no window.</summary>
    public static string? State(int pid)
    {
        if (!OperatingSystem.IsWindows()) return null;
        var w = Windows(pid);
        if (w.Count == 0) return null;
        if (w.All(x => !x.Visible)) return "hidden";
        return w.Where(x => x.Visible).All(x => IsIconic(x.Hwnd)) ? "minimized" : "shown";
    }

    /// <summary>A hidden window is not the process "main window", so the normal close request would miss it: show it minimized first.</summary>
    public static void PrepareClose(int pid)
    {
        if (!OperatingSystem.IsWindows()) return;
        foreach (var x in Windows(pid).Where(x => !x.Visible)) ShowWindow(x.Hwnd, SW_SHOWMINNOACTIVE);
    }

    /// <summary>Close request straight to the server windows (when the process reports no main window).</summary>
    public static bool PostClose(int pid)
    {
        if (!OperatingSystem.IsWindows()) return false;
        var any = false;
        foreach (var x in Windows(pid)) any |= PostMessage(x.Hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        return any;
    }
}
