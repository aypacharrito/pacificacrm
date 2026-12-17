namespace PacificaApps;

/// <summary>
/// A tool error the model can act on (MCP <c>isError</c> result, not a protocol error). Codes are stable:
/// invalid_arguments, forbidden, not_found, stale_element, needs_approval, unsupported, unavailable, busy, internal.
/// </summary>
public sealed class ToolException : Exception
{
    public string Code { get; }
    public string Hint { get; }
    public ToolException(string code, string message, string hint = "") : base(message) { Code = code; Hint = hint; }
}
