using FlaUI.Core;
using FlaUI.Core.AutomationElements;

namespace PacificaApps;

/// <summary>
/// Pilot's Windows side. Reads like <see cref="UiaDesktop"/>, but acts only through control patterns on exactly the
/// control that was read: no keyboard, pointer or focus fallback.
/// </summary>
internal sealed class PilotDesktop(UiaDesktop desktop, uint pid) : IDesktop
{
    public IReadOnlyList<WindowInfo> ListWindows() => desktop.ListWindows();
    public UiNode ReadTree(string windowId, int maxDepth) => desktop.ReadTree(windowId, maxDepth);
    public string ReadText(UiNode node, int maxChars) { Resolve(node); return desktop.ReadText(node, maxChars); }
    public void Verify(UiNode node, bool sameName = false) => Resolve(node);

    private AutomationElement Resolve(UiNode node)
    {
        if (node.Handle is not UiaRef target) throw Stale();
        try
        {
            using (CacheRequest.ForceNoCache())
            {
                var automation = target.Element.Automation;
                var same = automation.FromHandle(target.Window).FindAllDescendants(automation.ConditionFactory.ByControlType(target.Type))
                    .Where(e => (e.Properties.Name.ValueOrDefault ?? "") == node.Name && (e.Properties.AutomationId.ValueOrDefault ?? "") == node.AutomationId)
                    .Take(2).ToArray();
                if (same.Length != 1 || !same[0].Equals(target.Element)) throw Stale();
                var live = same[0].Properties;
                if (live.ProcessId.Value != pid || !live.IsEnabled.Value || live.IsOffscreen.Value || live.IsPassword.Value) throw Stale();
                return same[0];
            }
        }
        catch (Exception error) when (error is not ToolException) { throw Stale(); }
    }

    private static ToolException Stale() => new("stale_element", "That control changed or is no longer unique.", "Take a new snapshot.");
    private static ToolException Unverified() => new("unverified", "The app did not confirm the change.", "Check the app before starting a new session.");
    private static ToolException Unsupported() => new("unsupported", "This control can't be used in the background.", "David does this step in the app.");

    public string Click(UiNode node)
    {
        var element = Resolve(node);
        using (CacheRequest.ForceNoCache())
        {
            var patterns = element.Patterns;
            if (patterns.Invoke.IsSupported) return Bounded(() => patterns.Invoke.Pattern.Invoke(), "invoke");
            if (patterns.Toggle.IsSupported) return Bounded(() => patterns.Toggle.Pattern.Toggle(), "toggle");
            if (patterns.SelectionItem.IsSupported) return Bounded(() => patterns.SelectionItem.Pattern.Select(), "select");
            throw Unsupported();
        }
    }

    /// <summary>Some apps don't return until a dialog they opened closes. A failure may still have pressed the control.</summary>
    private static string Bounded(Action action, string how)
    {
        var task = Task.Run(action);
        if (Task.WaitAny(new[] { task }, TimeSpan.FromSeconds(3)) < 0 || !task.IsCompletedSuccessfully) throw Unverified();
        return how;
    }

    public string SetValue(UiNode node, string text)
    {
        var element = Resolve(node);
        using (CacheRequest.ForceNoCache())
        {
            var value = element.Patterns.Value;
            if (!value.IsSupported || value.Pattern.IsReadOnly.ValueOrDefault) throw Unsupported();
            try
            {
                value.Pattern.SetValue(text);
                if (UiaDesktop.Same(desktop.ReadText(node, 100_000), text)) return "value pattern";
            }
            catch (Exception) { /* It may still have changed. */ }
            throw Unverified();
        }
    }

    public IReadOnlyList<AppInfo> ListApps() => throw Unsupported();
    public WindowInfo? Launch(string appId, TimeSpan wait) => throw Unsupported();
    public void Focus(string windowId) => throw Unsupported();
    public void PressKey(string windowId, string key) => throw Unsupported();
}
