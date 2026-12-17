using System.Text.Json.Nodes;

namespace PacificaApps;

/// <summary>
/// The local activity log: one JSON line per tool call with the time, client, tool, app, element and result.
/// Never typed text, field values, window contents or screenshots. Rolls over at 5 MB.
/// </summary>
public sealed class Activity
{
    private readonly string path;
    private readonly object gate = new();
    private const long MaxBytes = 5 * 1024 * 1024;

    public Activity(string path) { this.path = path; }

    public void Record(string client, string tool, string app, string element, string result, TimeSpan took)
    {
        try
        {
            var line = new JsonObject
            {
                ["at"] = DateTime.UtcNow.ToString("o"), ["client"] = client, ["tool"] = tool, ["app"] = app,
                ["element"] = element, ["result"] = result, ["ms"] = (int)took.TotalMilliseconds,
            }.ToJsonString();
            lock (gate)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                var info = new FileInfo(path);
                if (info.Exists && info.Length > MaxBytes) File.Move(path, path + ".1", overwrite: true);
                File.AppendAllText(path, line + "\n");
            }
        }
        catch (IOException) { /* the log must never stop a tool */ }
        catch (UnauthorizedAccessException) { }
    }
}
