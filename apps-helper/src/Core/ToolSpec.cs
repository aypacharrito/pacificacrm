using System.Text.Json.Nodes;

namespace PacificaApps;

/// <summary>One input field of a tool. The same spec builds the JSON schema and checks the arguments.</summary>
public sealed record Param(string Name, string Type, string Description, bool Required = false,
    long? Min = null, long? Max = null, int? MaxLength = null, string[]? Enum = null);

/// <summary>A tool definition: name, text for the model, inputs, annotations, and whether it changes anything.</summary>
public sealed record ToolSpec(string Name, string Title, string Description, Param[] Params, bool ReadOnly,
    bool Destructive = false, bool Idempotent = false)
{
    public JsonObject Definition()
    {
        var properties = new JsonObject();
        foreach (var p in Params)
        {
            var schema = new JsonObject { ["type"] = p.Type, ["description"] = p.Description };
            if (p.Min is not null) schema["minimum"] = p.Min;
            if (p.Max is not null) schema["maximum"] = p.Max;
            if (p.MaxLength is not null) { schema["maxLength"] = p.MaxLength; if (p.Required) schema["minLength"] = 1; }
            if (p.Enum is not null) schema["enum"] = new JsonArray(p.Enum.Select(e => (JsonNode)e).ToArray());
            properties[p.Name] = schema;
        }
        return new JsonObject
        {
            ["name"] = Name,
            ["title"] = Title,
            ["description"] = Description,
            ["inputSchema"] = new JsonObject
            {
                ["type"] = "object",
                ["properties"] = properties,
                ["required"] = new JsonArray(Params.Where(p => p.Required).Select(p => (JsonNode)p.Name).ToArray()),
                ["additionalProperties"] = false,
            },
            ["annotations"] = new JsonObject
            {
                ["title"] = Title,
                ["readOnlyHint"] = ReadOnly,
                ["destructiveHint"] = Destructive,
                ["idempotentHint"] = Idempotent,
                ["openWorldHint"] = false,
            },
        };
    }

    /// <summary>Checks arguments strictly. Errors name the exact field, e.g. <c>arguments.element: must be ≥ 1</c>.</summary>
    public JsonObject Validate(JsonNode? raw)
    {
        if (raw is null) raw = new JsonObject();
        if (raw is not JsonObject args) throw new ToolException("invalid_arguments", "arguments: must be an object");
        foreach (var (key, _) in args)
            if (Params.All(p => p.Name != key)) throw new ToolException("invalid_arguments", $"arguments.{key}: unknown field", "Use only the fields in the tool's schema.");
        foreach (var p in Params)
        {
            var value = args[p.Name];
            if (value is null)
            {
                if (p.Required) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: required");
                continue;
            }
            if (value is not JsonValue v) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be a {p.Type}");
            switch (p.Type)
            {
                case "string":
                    if (!v.TryGetValue<string>(out var s)) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be a string");
                    if (p.Required && s.Length == 0) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must not be empty");
                    if (p.MaxLength is not null && s.Length > p.MaxLength) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be ≤ {p.MaxLength} characters");
                    if (p.Enum is not null && !p.Enum.Contains(s)) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be one of {string.Join(", ", p.Enum)}");
                    break;
                case "integer":
                    long n;
                    if (v.TryGetValue<long>(out var l)) n = l;
                    else if (v.TryGetValue<int>(out var i)) n = i;
                    else if (v.TryGetValue<double>(out var d) && d == Math.Floor(d) && Math.Abs(d) < 1e15) n = (long)d;
                    else throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be an integer");
                    if (p.Min is not null && n < p.Min) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be ≥ {p.Min}");
                    if (p.Max is not null && n > p.Max) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be ≤ {p.Max}");
                    break;
                case "boolean":
                    if (!v.TryGetValue<bool>(out _)) throw new ToolException("invalid_arguments", $"arguments.{p.Name}: must be true or false");
                    break;
            }
        }
        return args;
    }
}

internal static class Args
{
    public static string Str(this JsonObject args, string name, string fallback = "") =>
        args[name] is JsonValue v && v.TryGetValue<string>(out var s) ? s : fallback;
    public static int Int(this JsonObject args, string name, int fallback) =>
        args[name] is JsonValue v ? (v.TryGetValue<int>(out var i) ? i : v.TryGetValue<long>(out var l) ? (int)l : v.TryGetValue<double>(out var d) ? (int)d : fallback) : fallback;
}
