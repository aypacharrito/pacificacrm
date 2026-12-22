using System.Runtime.InteropServices;
using System.Text;

namespace PacificaApps;

/// <summary>The Win32 calls the helper needs: windows, processes, elevation and focus.</summary>
internal static partial class Native
{
    public delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT value, int size);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
    [DllImport("advapi32.dll", SetLastError = true)] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] public static extern bool GetTokenInformation(IntPtr token, int infoClass, out int info, int length, out int returned);
    [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vk);

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT { public uint Type; public InputUnion U; }
    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion { [FieldOffset(0)] public MOUSEINPUT Mouse; [FieldOffset(0)] public KEYBDINPUT Keyboard; }
    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT { public ushort Vk; public ushort Scan; public uint Flags; public uint Time; public IntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT { public int X; public int Y; public uint Data; public uint Flags; public uint Time; public IntPtr Extra; }

    private const uint INPUT_KEYBOARD = 1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4;

    private static INPUT Key(ushort vk, ushort scan, uint flags) =>
        new() { Type = INPUT_KEYBOARD, U = new InputUnion { Keyboard = new KEYBDINPUT { Vk = vk, Scan = scan, Flags = flags } } };

    private static void Send(params INPUT[] inputs)
    {
        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<INPUT>()) != inputs.Length)
            throw new ToolException("unavailable", "Windows blocked the keystrokes (another window or a secure screen may be in front).", "Try again; if it keeps failing, David may need to unlock the screen.");
    }

    /// <summary>Lets go of Shift, Ctrl, Alt and Windows if anything (us or a lost key-up) left them down.</summary>
    public static void ReleaseModifiers()
    {
        foreach (var vk in new ushort[] { 0x10, 0x11, 0x12, 0x5B, 0x5C, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5 })
            if ((GetAsyncKeyState(vk) & 0x8000) != 0) Send(Key(vk, 0, KEYEVENTF_KEYUP));
    }

    public static void PressKey(ushort vk, params ushort[] modifiers)
    {
        var inputs = new List<INPUT>();
        foreach (var m in modifiers) inputs.Add(Key(m, 0, 0));
        inputs.Add(Key(vk, 0, 0));
        inputs.Add(Key(vk, 0, KEYEVENTF_KEYUP));
        foreach (var m in modifiers.Reverse()) inputs.Add(Key(m, 0, KEYEVENTF_KEYUP));
        Send(inputs.ToArray());
    }

    /// <summary>
    /// Types text as Unicode characters (no Shift, so a lost key-up can't leave capitals on), a few at a time with a
    /// short pause so apps that read input slowly (Windows 11 Notepad) don't drop any. Newlines become Enter.
    /// </summary>
    /// <param name="text">The text.</param>
    /// <param name="plainEnter">Newlines as Enter. Otherwise Shift+Enter: in chat apps a bare Enter sends the message.</param>
    public static void TypeText(string text, bool plainEnter)
    {
        var batch = new List<INPUT>();
        void Flush() { if (batch.Count == 0) return; Send(batch.ToArray()); batch.Clear(); Thread.Sleep(12); }
        foreach (var ch in text.Replace("\r\n", "\n").Replace('\r', '\n'))
        {
            if (ch == '\n') { Flush(); if (plainEnter) PressKey(0x0D); else PressKey(0x0D, 0x10); Thread.Sleep(12); continue; }
            batch.Add(Key(0, ch, KEYEVENTF_UNICODE));
            batch.Add(Key(0, ch, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
            if (batch.Count >= 8) Flush();
        }
        Flush();
    }

    private const uint GW_OWNER = 4;
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x80;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    private const int DWMWA_CLOAKED = 14;
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const uint TOKEN_QUERY = 0x0008;
    private const int TokenElevation = 20;
    private const uint GA_ROOT = 2;

    public static IntPtr Root(IntPtr hwnd) => GetAncestor(hwnd, GA_ROOT);

    /// <summary>Visible, un-owned, un-cloaked app windows with a title (what Alt+Tab shows, roughly).</summary>
    public static List<IntPtr> TopWindows()
    {
        var list = new List<IntPtr>();
        EnumWindows((hwnd, _) =>
        {
            if (!IsWindowVisible(hwnd) || GetWindow(hwnd, GW_OWNER) != IntPtr.Zero) return true;
            if ((GetWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            if (GetWindowTextLength(hwnd) == 0) return true;
            list.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    private static readonly HashSet<string> NotApps = new(StringComparer.OrdinalIgnoreCase)
    {
        "tooltips_class32", "SysShadow", "IME", "MSCTFIME UI", "Default IME", "WorkerW", "Progman", "Shell_TrayWnd",
    };

    /// <summary>Dialogs, menus and dropdowns: visible windows an app owns or opens beside its main window.</summary>
    public static List<IntPtr> PopupWindows(ICollection<IntPtr> top)
    {
        var list = new List<IntPtr>();
        EnumWindows((hwnd, _) =>
        {
            if (top.Contains(hwnd) || !IsWindowVisible(hwnd) || NotApps.Contains(ClassName(hwnd))) return true;
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            var bounds = WindowBounds(hwnd);
            if (bounds.Width < 24 || bounds.Height < 16) return true;
            list.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public static string Title(IntPtr hwnd)
    {
        var length = GetWindowTextLength(hwnd);
        var text = new StringBuilder(Math.Max(length + 1, 2));
        GetWindowText(hwnd, text, text.Capacity);
        return text.ToString();
    }

    public static string ClassName(IntPtr hwnd)
    {
        var text = new StringBuilder(256);
        GetClassName(hwnd, text, text.Capacity);
        return text.ToString();
    }

    public static Bounds WindowBounds(IntPtr hwnd)
    {
        if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out RECT r, Marshal.SizeOf<RECT>()) != 0) GetWindowRect(hwnd, out r);
        return new Bounds(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
    }

    public static uint ProcessId(IntPtr hwnd) { GetWindowThreadProcessId(hwnd, out var pid); return pid; }

    /// <summary>Full exe path, readable even for elevated processes (limited query right).</summary>
    public static string ImagePath(uint pid)
    {
        var process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process == IntPtr.Zero) return "";
        try
        {
            var size = 1024; var name = new StringBuilder(size);
            return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString() : "";
        }
        finally { CloseHandle(process); }
    }

    /// <summary>
    /// True when Windows' integrity rules keep us out of the process: it runs elevated and we don't. When we can't
    /// even read its token, that's the same answer for a normal-rights helper.
    /// </summary>
    public static bool IsElevated(uint pid)
    {
        var process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process == IntPtr.Zero) return !SelfElevated.Value;
        try { return !SelfElevated.Value && (TokenIsElevated(process) ?? true); }
        finally { CloseHandle(process); }
    }

    public static readonly Lazy<bool> SelfElevated = new(() => TokenIsElevated(GetCurrentProcess()) ?? false);

    private static bool? TokenIsElevated(IntPtr process)
    {
        if (!OpenProcessToken(process, TOKEN_QUERY, out var token)) return null;
        try { return GetTokenInformation(token, TokenElevation, out int elevated, sizeof(int), out _) ? elevated != 0 : null; }
        finally { CloseHandle(token); }
    }

    /// <summary>UWP apps live inside ApplicationFrameHost; the real app is the child window with another process.</summary>
    public static uint ContentProcess(IntPtr hwnd, uint framePid)
    {
        uint found = 0;
        EnumChildWindows(hwnd, (child, _) =>
        {
            var pid = ProcessId(child);
            if (pid != framePid) { found = pid; return false; }
            return true;
        }, IntPtr.Zero);
        return found == 0 ? framePid : found;
    }

    /// <summary>Brings a window to the front. Windows only allows that to the foreground app, so tap Alt first (the usual workaround).</summary>
    public static bool Foreground(IntPtr hwnd)
    {
        if (IsIconic(hwnd)) ShowWindow(hwnd, 9 /* SW_RESTORE */);
        if (GetForegroundWindow() == hwnd) return true;
        keybd_event(0x12, 0, 0, UIntPtr.Zero);           // Alt down
        keybd_event(0x12, 0, 2, UIntPtr.Zero);           // Alt up
        SetForegroundWindow(hwnd);
        BringWindowToTop(hwnd);
        for (var i = 0; i < 20 && GetForegroundWindow() != hwnd; i++) Thread.Sleep(25);
        return GetForegroundWindow() == hwnd;
    }
}
