using System.Text;

namespace PacificaApps;

/// <summary>
/// pacifica-apps.exe
///   (no arguments) or serve   MCP server on stdin/stdout (what Pacifica, Claude and other clients start)
///   spike [--launch]          measures how well Windows' accessibility tree covers each open window
///   demo                      runs the Notepad demo through the same MCP server the AI clients use
///   --version
/// Options: --client NAME (shown in Activity), --act notepad,calculatorapp (apps where actions are allowed in phase 0).
/// </summary>
public static class Program
{
    public const string Version = "0.1.0";

    public static int Main(string[] args)
    {
        var command = args.FirstOrDefault(a => !a.StartsWith("--")) ?? "serve";
        string Option(string name, string fallback)
        {
            var i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : fallback;
        }
        if (args.Contains("--version")) { Console.WriteLine(Version); return 0; }

        var act = Option("--act", Environment.GetEnvironmentVariable("PACIFICA_APPS_ACT") ?? "notepad,calculatorapp,calc")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var client = Option("--client", "local");
        var logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pacifica", "apps-helper");
        var activity = new Activity(Path.Combine(logDir, "activity.jsonl"));

        using var desktop = new UiaDesktop();
        var tools = new Tools(desktop, act, activity, client);
        switch (command)
        {
            case "serve":
                Console.InputEncoding = new UTF8Encoding(false);
                var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false, NewLine = "\n" };
                Console.SetOut(TextWriter.Null); // nothing else may write to the protocol stream
                new McpServer(tools, Version).Run(Console.In, stdout);
                return 0;
            case "spike":
                return Spike.Run(desktop, args.Contains("--launch"), Option("--out", "apps-spike-results.md"));
            case "demo":
                return Demo.Run(desktop, tools);
            default:
                Console.Error.WriteLine($"Unknown command: {command}. Use serve, spike or demo.");
                return 2;
        }
    }
}
