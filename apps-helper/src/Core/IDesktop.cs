namespace PacificaApps;

/// <summary>What the tools need from Windows. <c>UiaDesktop</c> implements it with UI Automation; tests use a fake.</summary>
public interface IDesktop
{
    IReadOnlyList<WindowInfo> ListWindows();
    IReadOnlyList<AppInfo> ListApps();
    /// <summary>The whole UIA tree of one window (raw: pruning happens in <see cref="Snapshot"/>).</summary>
    UiNode ReadTree(string windowId, int maxDepth);
    /// <summary>Starts a program from <see cref="ListApps"/>. Returns the new window when one shows up within the wait.</summary>
    WindowInfo? Launch(string appId, TimeSpan wait);
    void Focus(string windowId);
    /// <summary>Throws <see cref="ToolException"/> (stale_element) when the element is gone or no longer matches.</summary>
    /// <param name="node">The element from a snapshot.</param>
    /// <param name="sameName">Also refuse when its label changed since the snapshot ("Next" that became "Pay").</param>
    void Verify(UiNode node, bool sameName = false);
    /// <summary>Presses one key (see <see cref="Tools.Keys"/>) in a window, which has to come to the front for it.</summary>
    void PressKey(string windowId, string key);
    /// <summary>Presses an element: Invoke / Toggle / Select / ExpandCollapse first, a real click only as fallback. Returns how it was done.</summary>
    string Click(UiNode node);
    /// <summary>Replaces an element's text: ValuePattern first, focus + keystrokes as fallback. Returns how it was done.</summary>
    string SetValue(UiNode node, string text);
    /// <summary>Text of an element: TextPattern, then Value, then Name.</summary>
    string ReadText(UiNode node, int maxChars);
}
