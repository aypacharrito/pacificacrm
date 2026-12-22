namespace PacificaApps;

/// <summary>A screen rectangle in physical pixels (virtual-screen coordinates).</summary>
public readonly record struct Bounds(int X, int Y, int Width, int Height)
{
    public bool IsEmpty => Width <= 0 || Height <= 0;
    public override string ToString() => $"{X},{Y} {Width}x{Height}";
}

/// <summary>
/// One element of a window's UI Automation tree, already read from the app. The Windows side fills it; everything
/// else (pruning, numbering, masking, rendering) works on this plain model, so it can be tested anywhere.
/// </summary>
public sealed class UiNode
{
    public string Role { get; init; } = "";          // UIA ControlType in lower case: button, edit, menuitem, ...
    public string Name { get; init; } = "";
    public string AutomationId { get; init; } = "";
    public string ClassName { get; init; } = "";
    public string? Value { get; init; }              // ValuePattern value, when the app exposes one
    public bool ValueReadOnly { get; init; }
    public bool IsPassword { get; init; }
    public bool Enabled { get; init; } = true;
    public bool Offscreen { get; init; }
    public bool Focused { get; init; }
    public Bounds Bounds { get; init; }
    /// <summary>Supported control patterns: invoke, toggle, value, selectionitem, expandcollapse, scroll, text, rangevalue, window.</summary>
    public IReadOnlyList<string> Patterns { get; init; } = Array.Empty<string>();
    /// <summary>Short state words: on/off/mixed, expanded/collapsed, selected.</summary>
    public IReadOnlyList<string> State { get; init; } = Array.Empty<string>();
    public List<UiNode> Children { get; init; } = new();
    /// <summary>What Windows calls this element (its UIA runtime id). The same element keeps it between reads; "" when unknown.</summary>
    public string Key { get; set; } = "";
    /// <summary>The live element on the Windows side (never serialized).</summary>
    public object? Handle { get; init; }

    public int Count() => 1 + Children.Sum(child => child.Count());
}

/// <summary>A top-level window as the model sees it.</summary>
public sealed record WindowInfo(
    string WindowId, string App, string Title, string Process, int ProcessId, bool Focused, bool Minimized,
    Bounds Bounds, bool Elevated, bool Blocked)
{
    /// <summary>A dialog, menu or dropdown the app opened beside its main window.</summary>
    public bool Popup { get; init; }
}

/// <summary>A program David can launch.</summary>
public sealed record AppInfo(string AppId, string Name, string Kind);
