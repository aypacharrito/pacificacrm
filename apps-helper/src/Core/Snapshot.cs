using System.Text;

namespace PacificaApps;

/// <summary>One numbered element of a snapshot (what the model refers to as [n]).</summary>
public sealed record SnapshotElement(int Number, UiNode Node, bool Sensitive);

/// <summary>
/// Turns a window's raw UIA tree into what a model reads: hidden and empty elements dropped, wrapper panes flattened,
/// interactive elements numbered, sensitive values masked, text cleaned, and the whole thing kept under a size budget.
/// </summary>
public sealed class Snapshot
{
    public string WindowId { get; }
    public string Text { get; }
    public IReadOnlyDictionary<int, SnapshotElement> Elements { get; }
    public int RawCount { get; }
    public int KeptCount { get; }
    public int Omitted { get; }

    private Snapshot(string windowId, string text, Dictionary<int, SnapshotElement> elements, int raw, int kept, int omitted)
    { WindowId = windowId; Text = text; Elements = elements; RawCount = raw; KeptCount = kept; Omitted = omitted; }

    private static readonly HashSet<string> InteractiveRoles = new(StringComparer.OrdinalIgnoreCase)
    {
        "button", "edit", "combobox", "checkbox", "radiobutton", "menuitem", "tabitem", "listitem", "hyperlink",
        "treeitem", "dataitem", "slider", "spinner", "splitbutton", "document", "scrollbar", "headeritem",
    };
    private static readonly HashSet<string> ActionPatterns = new(StringComparer.OrdinalIgnoreCase)
    {
        "invoke", "toggle", "value", "selectionitem", "expandcollapse", "rangevalue",
    };
    private static readonly HashSet<string> TextFields = new(StringComparer.OrdinalIgnoreCase) { "edit", "document", "combobox" };
    private static readonly HashSet<string> ItemRoles = new(StringComparer.OrdinalIgnoreCase)
    {
        "tabitem", "listitem", "treeitem", "dataitem", "hyperlink", "menuitem", "titlebar", "window",
    };
    private static readonly HashSet<string> WrapperRoles = new(StringComparer.OrdinalIgnoreCase)
    {
        "pane", "group", "custom", "",
    };
    private static readonly HashSet<string> ContainerRoles = new(StringComparer.OrdinalIgnoreCase)
    {
        "window", "menubar", "menu", "toolbar", "tab", "list", "tree", "table", "datagrid", "statusbar", "titlebar", "header",
    };

    public static bool IsInteractive(UiNode node) =>
        node.Enabled && (InteractiveRoles.Contains(node.Role) || node.Patterns.Any(ActionPatterns.Contains));

    /// <summary>Builds the snapshot. <paramref name="budgetChars"/> is about 4 characters per token.</summary>
    public static Snapshot Build(string windowId, string title, UiNode root, int budgetChars = 24_000, string filter = "")
    {
        var raw = root.Count();
        // A window showing a sensitive file or page ("recovery-codes.txt - Notepad"): every field and document in it is masked.
        var sensitiveWindow = Safety.IsSensitiveText(title);
        var kept = Prune(root, insideScrollable: false) ?? new UiNode { Role = root.Role, Name = root.Name, Bounds = root.Bounds };
        if (!string.IsNullOrWhiteSpace(filter)) kept = Filter(kept, filter.Trim()) ?? new UiNode { Role = kept.Role, Name = kept.Name, Bounds = kept.Bounds };

        var elements = new Dictionary<int, SnapshotElement>();
        var body = new StringBuilder();
        var omitted = 0;
        var keptCount = 0;
        var number = 0;

        void Walk(UiNode node, int depth, string labelBefore, string parentRole)
        {
            keptCount++;
            var line = Describe(node, labelBefore, parentRole, sensitiveWindow, out var sensitive, out var numbered);
            if (numbered) { number++; elements[number] = new SnapshotElement(number, node, sensitive); line = $"[{number}] " + line; }
            var indent = new string(' ', Math.Min(depth, 12) * 2);
            if (body.Length + indent.Length + line.Length + 1 <= budgetChars) body.Append(indent).Append(line).Append('\n');
            else omitted++;
            var label = "";
            foreach (var child in node.Children)
            {
                Walk(child, depth + 1, label, node.Role);
                label = child.Role.Equals("text", StringComparison.OrdinalIgnoreCase) ? child.Name : "";
            }
        }
        Walk(kept, 0, "", "");

        var header = $"<app_content window=\"{windowId}\" title=\"{Safety.SafeTitle(title, 120).Replace("\"", "'")}\">\n";
        var footer = omitted > 0
            ? $"… {omitted} more elements not shown. Use find, or snapshot with a filter.\n</app_content>"
            : "</app_content>";
        return new Snapshot(windowId, header + body + footer, elements, raw, keptCount, omitted);
    }

    /// <summary>One line for an element. Numbered when the model can act on it.</summary>
    private static string Describe(UiNode node, string labelBefore, string parentRole, bool sensitiveWindow, out bool sensitive, out bool numbered)
    {
        var field = TextFields.Contains(node.Role);
        sensitive = node.IsPassword || Safety.IsSensitiveText(node.Name) || Safety.IsSensitiveText(node.AutomationId) ||
                    (field && (sensitiveWindow || Safety.IsSensitiveText(labelBefore)));
        numbered = IsInteractive(node);
        var parts = new List<string> { string.IsNullOrEmpty(node.Role) ? "element" : node.Role.ToLowerInvariant() };
        var name = Safety.CleanAppText(node.Name, 160);
        // Names of tabs, files and list rows can themselves give away a secret ("Backup-codes-<account>.txt"); a
        // field's label ("Password") is fine to show.
        var namesAnItem = ItemRoles.Contains(node.Role) || (node.Role.Equals("text", StringComparison.OrdinalIgnoreCase) && ItemRoles.Contains(parentRole));
        if (namesAnItem && Safety.IsSensitiveText(name)) name = "[sensitive name]";
        if (name.Length > 0) parts.Add($"\"{name}\"");
        if (node.AutomationId.Length > 0 && node.AutomationId.Length <= 60 && !int.TryParse(node.AutomationId, out _))
            parts.Add("id=" + Safety.CleanAppText(node.AutomationId, 60));
        if (node.Value is not null && !string.Equals(node.Value, node.Name, StringComparison.Ordinal))
        {
            var max = node.Role.Equals("document", StringComparison.OrdinalIgnoreCase) ? 300 : 200;
            parts.Add(sensitive ? "value=[hidden]" : $"value=\"{Safety.CleanAppText(node.Value, max)}\"");
        }
        if (sensitive) parts.Add("(sensitive: David types this)");
        var flags = node.State.ToList();
        if (node.Focused) flags.Add("focused");
        if (!node.Enabled) flags.Add("disabled");
        if (node.ValueReadOnly && node.Patterns.Contains("value")) flags.Add("read-only");
        if (flags.Count > 0) parts.Add("[" + string.Join(", ", flags) + "]");
        var actions = node.Patterns.Where(ActionPatterns.Contains).ToList();
        if (numbered && actions.Count > 0) parts.Add("(" + string.Join(" ", actions) + ")");
        if (!node.Bounds.IsEmpty) parts.Add("@" + node.Bounds);
        return string.Join(" ", parts);
    }

    /// <summary>
    /// Drops what the model can't use: off-screen and zero-size elements (except inside scrollable lists), and
    /// unnamed wrapper panes, whose children move up one level. Returns null when nothing useful is left.
    /// </summary>
    private static UiNode? Prune(UiNode node, bool insideScrollable)
    {
        var scrollable = insideScrollable || node.Patterns.Contains("scroll");
        var children = new List<UiNode>();
        foreach (var child in node.Children)
        {
            var pruned = Prune(child, scrollable);
            if (pruned is null) continue;
            if (IsWrapper(pruned)) children.AddRange(pruned.Children); else children.Add(pruned);
        }
        var hidden = (node.Offscreen && !insideScrollable) || (node.Bounds.IsEmpty && !node.Role.Equals("window", StringComparison.OrdinalIgnoreCase));
        var useful = IsInteractive(node) || node.Name.Length > 0 || ContainerRoles.Contains(node.Role) || (node.Value?.Length ?? 0) > 0;
        if (children.Count == 0 && (hidden || !useful)) return null;
        if (hidden && children.Count > 0 && !useful) return new UiNode { Role = "", Children = children };
        return Copy(node, children);
    }

    private static bool IsWrapper(UiNode node) =>
        WrapperRoles.Contains(node.Role) && node.Name.Length == 0 && !IsInteractive(node) && node.Children.Count > 0;

    /// <summary>Keeps elements whose name, id or value contains the filter, with their parents for context.</summary>
    private static UiNode? Filter(UiNode node, string filter)
    {
        var children = node.Children.Select(child => Filter(child, filter)).Where(child => child is not null).Cast<UiNode>().ToList();
        var matches = Contains(node.Name, filter) || Contains(node.AutomationId, filter) ||
                      (!node.IsPassword && Contains(node.Value, filter)) || Contains(node.Role, filter);
        if (!matches && children.Count == 0) return null;
        return Copy(node, matches ? node.Children : children);
    }

    private static bool Contains(string? text, string filter) => text?.Contains(filter, StringComparison.OrdinalIgnoreCase) == true;

    private static UiNode Copy(UiNode node, List<UiNode> children) => new()
    {
        Role = node.Role, Name = node.Name, AutomationId = node.AutomationId, ClassName = node.ClassName, Value = node.Value,
        ValueReadOnly = node.ValueReadOnly, IsPassword = node.IsPassword, Enabled = node.Enabled, Offscreen = node.Offscreen,
        Focused = node.Focused, Bounds = node.Bounds, Patterns = node.Patterns, State = node.State, Children = children,
        Handle = node.Handle,
    };
}
