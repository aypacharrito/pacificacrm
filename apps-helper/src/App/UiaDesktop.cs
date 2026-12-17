using System.Diagnostics;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.Core.Identifiers;
using FlaUI.Core.Input;
using FlaUI.Core.WindowsAPI;
using FlaUI.UIA3;

namespace PacificaApps;

/// <summary>The live element behind a snapshot number.</summary>
internal sealed record UiaRef(AutomationElement Element, IntPtr Window, ControlType Type);

/// <summary>
/// Windows UI Automation through FlaUI (UIA3). Reads a whole window in one cross-process call (a subtree cache
/// request), acts through control patterns first and falls back to real input only when an app ignores them.
/// </summary>
public sealed class UiaDesktop : IDesktop, IDisposable
{
    private const int MaxNodes = 6_000;
    private readonly UIA3Automation automation = new();
    private readonly Dictionary<string, string> appTargets = new(StringComparer.OrdinalIgnoreCase);

    public UiaDesktop()
    {
        automation.ConnectionTimeout = TimeSpan.FromSeconds(4);
        automation.TransactionTimeout = TimeSpan.FromSeconds(8);
    }

    public void Dispose() => automation.Dispose();

    private static string Id(IntPtr hwnd) => "0x" + hwnd.ToInt64().ToString("X");

    private static IntPtr Hwnd(string id)
    {
        if (id.StartsWith("0x", StringComparison.OrdinalIgnoreCase) &&
            long.TryParse(id[2..], System.Globalization.NumberStyles.HexNumber, null, out var value) && Native.IsWindow(new IntPtr(value)))
            return new IntPtr(value);
        throw new ToolException("not_found", "That window isn't open.", "Call list_windows for the current windows.");
    }

    public IReadOnlyList<WindowInfo> ListWindows()
    {
        var foreground = Native.Root(Native.GetForegroundWindow());
        var windows = new List<WindowInfo>();
        foreach (var hwnd in Native.TopWindows())
        {
            var pid = Native.ProcessId(hwnd);
            var path = Native.ImagePath(pid);
            if (Path.GetFileNameWithoutExtension(path).Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase))
            {
                var content = Native.ContentProcess(hwnd, pid);
                if (content != pid) { pid = content; path = Native.ImagePath(pid); }
            }
            var process = path.Length > 0 ? Path.GetFileNameWithoutExtension(path).ToLowerInvariant() : "unknown";
            windows.Add(new WindowInfo(Id(hwnd), AppName(path, process), Native.Title(hwnd), process, (int)pid,
                hwnd == foreground, Native.IsIconic(hwnd), Native.WindowBounds(hwnd), Native.IsElevated(pid),
                Safety.IsBlocked(process, Native.ClassName(hwnd))));
        }
        return windows;
    }

    private static readonly Dictionary<string, string> AppNames = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>The program's own description ("Microsoft Excel"), else the exe name.</summary>
    private static string AppName(string path, string process)
    {
        if (path.Length == 0) return process;
        lock (AppNames)
        {
            if (AppNames.TryGetValue(path, out var known)) return known;
            string name;
            try { name = FileVersionInfo.GetVersionInfo(path).FileDescription?.Trim() ?? ""; } catch { name = ""; }
            if (name.Length == 0 || name.Length > 60) name = process;
            AppNames[path] = name;
            return name;
        }
    }

    public IReadOnlyList<AppInfo> ListApps()
    {
        var apps = new List<AppInfo>();
        appTargets.Clear();
        // Windows' own apps (several are packaged on Windows 11 and have no Start-menu shortcut file).
        foreach (var (name, target) in new[]
        {
            ("Notepad", "notepad.exe"), ("Calculator", "calc.exe"), ("Paint", "mspaint.exe"),
            ("File Explorer", "explorer.exe"), ("Settings", "ms-settings:"),
        })
        { appTargets["windows:" + name] = target; apps.Add(new AppInfo("windows:" + name, name, "windows")); }

        var roots = new[] { Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu), Environment.GetFolderPath(Environment.SpecialFolder.StartMenu) };
        foreach (var root in roots.Where(Directory.Exists))
        {
            IEnumerable<string> links;
            try { links = Directory.EnumerateFiles(Path.Combine(root, "Programs"), "*.lnk", SearchOption.AllDirectories); }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException) { continue; }
            foreach (var link in links)
            {
                var name = Path.GetFileNameWithoutExtension(link);
                if (System.Text.RegularExpressions.Regex.IsMatch(name, @"uninstall|readme|read me|help|website|release notes|license", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) continue;
                var id = "start:" + name;
                if (appTargets.ContainsKey(id)) continue;
                appTargets[id] = link;
                apps.Add(new AppInfo(id, name, "win32"));
            }
        }
        return apps.OrderBy(a => a.Kind == "windows" ? 0 : 1).ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public WindowInfo? Launch(string appId, TimeSpan wait)
    {
        if (!appTargets.TryGetValue(appId, out var target)) ListApps();
        if (!appTargets.TryGetValue(appId, out target)) throw new ToolException("not_found", "That app isn't in list_apps.");
        return StartAndWait(target, null, wait);
    }

    /// <summary>Starts a program (optionally with one argument) and returns the window that appears.</summary>
    internal WindowInfo? StartAndWait(string target, string? argument, TimeSpan wait)
    {
        var before = ListWindows().Select(w => w.WindowId).ToHashSet();
        var foregroundBefore = Native.GetForegroundWindow();
        var start = new ProcessStartInfo(target) { UseShellExecute = true };
        if (argument is not null) start.ArgumentList.Add(argument);
        try { Process.Start(start); }
        catch (Exception error) { throw new ToolException("unavailable", "Windows couldn't start it: " + error.Message); }
        var until = DateTime.UtcNow + wait;
        while (DateTime.UtcNow < until)
        {
            Thread.Sleep(250);
            var windows = ListWindows();
            var fresh = windows.FirstOrDefault(w => !before.Contains(w.WindowId));
            if (fresh is not null) return fresh;
            // Apps that reuse their window (Windows 11 Notepad opens a new tab) come to the front instead.
            var foreground = Native.GetForegroundWindow();
            if (foreground != foregroundBefore && DateTime.UtcNow > until - wait + TimeSpan.FromSeconds(1.5))
                return windows.FirstOrDefault(w => w.WindowId == Id(Native.Root(foreground)));
        }
        return null;
    }

    public void Focus(string windowId)
    {
        if (!Native.Foreground(Hwnd(windowId)))
            throw new ToolException("unavailable", "Windows didn't let the window come to the front.", "Ask David to click the window once, then try again.");
    }

    public UiNode ReadTree(string windowId, int maxDepth)
    {
        var hwnd = Hwnd(windowId);
        var library = automation.PropertyLibrary;
        var request = new CacheRequest { TreeScope = TreeScope.Subtree };
        foreach (var id in new[]
        {
            library.Element.Name, library.Element.ControlType, library.Element.AutomationId, library.Element.ClassName,
            library.Element.BoundingRectangle, library.Element.IsEnabled, library.Element.IsOffscreen, library.Element.IsPassword,
            library.Element.HasKeyboardFocus,
            library.PatternAvailability.IsInvokePatternAvailable, library.PatternAvailability.IsTogglePatternAvailable,
            library.PatternAvailability.IsValuePatternAvailable, library.PatternAvailability.IsSelectionItemPatternAvailable,
            library.PatternAvailability.IsExpandCollapsePatternAvailable, library.PatternAvailability.IsScrollPatternAvailable,
            library.PatternAvailability.IsTextPatternAvailable, library.PatternAvailability.IsRangeValuePatternAvailable,
            library.Value.Value, library.Value.IsReadOnly, library.Toggle.ToggleState,
            library.ExpandCollapse.ExpandCollapseState, library.SelectionItem.IsSelected,
        }) request.Add(id);

        try
        {
            using (request.Activate())
            {
                var root = automation.FromHandle(hwnd);
                var count = 0;
                return Convert(root, hwnd, 0, Math.Clamp(maxDepth, 1, 80), ref count);
            }
        }
        catch (Exception error) when (error is System.Runtime.InteropServices.COMException or TimeoutException or FlaUI.Core.Exceptions.ElementNotAvailableException)
        {
            throw new ToolException("unavailable", "The app didn't answer Windows' accessibility request (" + error.GetType().Name + ").", "It may be busy. Wait a moment and take a new snapshot.");
        }
    }

    private UiNode Convert(AutomationElement element, IntPtr hwnd, int depth, int maxDepth, ref int count)
    {
        count++;
        var library = automation.PropertyLibrary;
        var framework = element.FrameworkAutomationElement;
        T Get<T>(PropertyId id, T fallback)
        {
            try { return framework.TryGetPropertyValue<T>(id, out var value) && value is not null ? value : fallback; }
            catch { return fallback; }
        }
        bool Has(PropertyId id) => Get(id, false);

        var type = Get(library.Element.ControlType, ControlType.Unknown);
        var patterns = new List<string>(4);
        if (Has(library.PatternAvailability.IsInvokePatternAvailable)) patterns.Add("invoke");
        if (Has(library.PatternAvailability.IsTogglePatternAvailable)) patterns.Add("toggle");
        if (Has(library.PatternAvailability.IsValuePatternAvailable)) patterns.Add("value");
        if (Has(library.PatternAvailability.IsSelectionItemPatternAvailable)) patterns.Add("selectionitem");
        if (Has(library.PatternAvailability.IsExpandCollapsePatternAvailable)) patterns.Add("expandcollapse");
        if (Has(library.PatternAvailability.IsScrollPatternAvailable)) patterns.Add("scroll");
        if (Has(library.PatternAvailability.IsTextPatternAvailable)) patterns.Add("text");
        if (Has(library.PatternAvailability.IsRangeValuePatternAvailable)) patterns.Add("rangevalue");

        var state = new List<string>(2);
        if (patterns.Contains("toggle"))
            state.Add(Get(library.Toggle.ToggleState, ToggleState.Off) switch { ToggleState.On => "on", ToggleState.Indeterminate => "mixed", _ => "off" });
        if (patterns.Contains("expandcollapse"))
        {
            var expand = Get(library.ExpandCollapse.ExpandCollapseState, ExpandCollapseState.LeafNode);
            if (expand == ExpandCollapseState.Expanded) state.Add("expanded");
            else if (expand == ExpandCollapseState.Collapsed) state.Add("collapsed");
        }
        if (patterns.Contains("selectionitem") && Get(library.SelectionItem.IsSelected, false)) state.Add("selected");

        var rect = Get(library.Element.BoundingRectangle, System.Drawing.Rectangle.Empty);
        var children = new List<UiNode>();
        if (depth < maxDepth && count < MaxNodes)
        {
            AutomationElement[] cached;
            try { cached = framework.GetCachedChildren(); } catch { cached = Array.Empty<AutomationElement>(); }
            foreach (var child in cached)
            {
                if (count >= MaxNodes) break;
                children.Add(Convert(child, hwnd, depth + 1, maxDepth, ref count));
            }
        }

        return new UiNode
        {
            Role = type.ToString().ToLowerInvariant(),
            Name = Get(library.Element.Name, ""),
            AutomationId = Get(library.Element.AutomationId, ""),
            ClassName = Get(library.Element.ClassName, ""),
            Value = patterns.Contains("value") ? Get<string?>(library.Value.Value, null) : null,
            ValueReadOnly = patterns.Contains("value") && Get(library.Value.IsReadOnly, false),
            IsPassword = Get(library.Element.IsPassword, false),
            Enabled = Get(library.Element.IsEnabled, true),
            Offscreen = Get(library.Element.IsOffscreen, false),
            Focused = Get(library.Element.HasKeyboardFocus, false),
            Bounds = new Bounds(rect.X, rect.Y, rect.Width, rect.Height),
            Patterns = patterns,
            State = state,
            Children = children,
            Handle = new UiaRef(element, hwnd, type),
        };
    }

    private static UiaRef Ref(UiNode node) => node.Handle as UiaRef ?? throw new ToolException("stale_element", "That element is gone.", "Take a new snapshot.");

    public void Verify(UiNode node)
    {
        var target = Ref(node);
        try
        {
            using (CacheRequest.ForceNoCache())
            {
                if (!Native.IsWindow(target.Window)) throw new ToolException("stale_element", "The window closed.", "Call list_windows.");
                var type = target.Element.Properties.ControlType.Value;
                if (type != target.Type) throw new ToolException("stale_element", "That element changed.", "Take a new snapshot.");
            }
        }
        catch (ToolException) { throw; }
        catch (Exception) { throw new ToolException("stale_element", "That element is no longer on screen.", "Take a new snapshot and use a number from it."); }
    }

    public string Click(UiNode node)
    {
        var target = Ref(node);
        var element = target.Element;
        using (CacheRequest.ForceNoCache())
        {
            var patterns = element.Patterns;
            // Some apps don't return from Invoke until a dialog they open is closed: don't let that hang the helper.
            if (patterns.Invoke.IsSupported) return Bounded(() => patterns.Invoke.Pattern.Invoke(), "invoke");
            if (patterns.Toggle.IsSupported) return Bounded(() => patterns.Toggle.Pattern.Toggle(), "toggle");
            if (patterns.SelectionItem.IsSupported) return Bounded(() => patterns.SelectionItem.Pattern.Select(), "select");
            if (patterns.ExpandCollapse.IsSupported)
            {
                var expanded = patterns.ExpandCollapse.Pattern.ExpandCollapseState.Value == ExpandCollapseState.Expanded;
                return Bounded(() => { if (expanded) patterns.ExpandCollapse.Pattern.Collapse(); else patterns.ExpandCollapse.Pattern.Expand(); }, expanded ? "collapse" : "expand");
            }
            if (!Native.Foreground(target.Window)) throw new ToolException("unavailable", "Windows didn't let the window come to the front for a click.", "Ask David to click the window once, then try again.");
            element.Click(moveMouse: false);
            return "mouse click";
        }
    }

    private static string Bounded(Action action, string how)
    {
        var task = Task.Run(action);
        if (!task.Wait(TimeSpan.FromSeconds(3))) return how + " (the app is still busy with it, probably showing a dialog)";
        if (task.Exception is not null) throw new ToolException("unsupported", "The app refused that: " + task.Exception.InnerException?.GetType().Name, "Take a new snapshot; try another control.");
        return how;
    }

    public string SetValue(UiNode node, string text)
    {
        var target = Ref(node);
        var element = target.Element;
        using (CacheRequest.ForceNoCache())
        {
            var value = element.Patterns.Value;
            if (value.IsSupported && !value.Pattern.IsReadOnly.Value && !text.Contains('\n'))
            {
                try
                {
                    value.Pattern.SetValue(text);
                    if (value.Pattern.Value.ValueOrDefault == text) return "value pattern";
                }
                catch (Exception) { /* fall back to typing */ }
            }
            if (!Native.Foreground(target.Window)) throw new ToolException("unavailable", "Windows didn't let the window come to the front for typing.", "Ask David to click the window once, then try again.");
            try { element.Focus(); } catch { /* some elements can't take focus; the click below does it */ }
            if (!element.Properties.HasKeyboardFocus.ValueOrDefault) { element.Click(moveMouse: false); Thread.Sleep(80); }
            if (Native.Root(Native.GetForegroundWindow()) != target.Window)
                throw new ToolException("unavailable", "Another window took the front before typing.", "Try again.");
            Keyboard.TypeSimultaneously(VirtualKeyShort.CONTROL, VirtualKeyShort.KEY_A);
            Keyboard.Press(VirtualKeyShort.DELETE); Keyboard.Release(VirtualKeyShort.DELETE);
            var lines = text.Replace("\r\n", "\n").Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (i > 0) { Keyboard.Press(VirtualKeyShort.RETURN); Keyboard.Release(VirtualKeyShort.RETURN); }
                if (lines[i].Length > 0) Keyboard.Type(lines[i]);
            }
            Thread.Sleep(50);
            return "typed";
        }
    }

    public string ReadText(UiNode node, int maxChars)
    {
        var element = Ref(node).Element;
        using (CacheRequest.ForceNoCache())
        {
            try
            {
                if (element.Patterns.Text.IsSupported) return element.Patterns.Text.Pattern.DocumentRange.GetText(maxChars);
            }
            catch (Exception) { /* use the value or name */ }
            if (element.Patterns.Value.IsSupported) return element.Patterns.Value.Pattern.Value.ValueOrDefault ?? "";
            return element.Properties.Name.ValueOrDefault ?? "";
        }
    }
}
