using System.Text;

namespace PacificaApps;

/// <summary>
/// pacifica-apps.exe
///   (no arguments) or serve   MCP server on stdin/stdout (what Pacifica, Claude and other clients start)
///   spike [--launch]          measures how well Windows' accessibility tree covers each open window
///   demo                      runs the Notepad demo through the same MCP server the AI clients use
///   check                     runs a whole job in Notepad as Pacifica would, on a temporary file, and exits 1 if a step fails (CI)
///   pilot --exe PATH          works in a separate copy of one approved app on its own Windows desktop (Cove Pilot)
///   --version
/// Options: --client NAME (shown in Activity), --act notepad,calculatorapp (apps this client may act in; add "pacifica"
/// to let David's own Claude work in the Pacifica window), --host (started by Pacifica, which asks David for each app and
/// each commit; --act is ignored).
/// </summary>
public static class Program
{
    public const string Version = "0.2.0";

    public static int Main(string[] args)
    {
        if (args is ["pilot", ..]) return PilotCommand.Run(args);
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

        var hosted = args.Contains("--host");
        // Cove must never reach Pacifica's own window, where David's approvals are.
        using var desktop = new UiaDesktop(hosted ? null : act.Where(a => a.Equals("pacifica", StringComparison.OrdinalIgnoreCase)));
        var tools = new Tools(desktop, hosted ? Array.Empty<string>() : act, activity, client, jobs: command == "serve", hosted: hosted, settle: TimeSpan.FromSeconds(2.5));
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
            case "check":
                return Check.Run(desktop);
            default:
                Console.Error.WriteLine($"Unknown command: {command}. Use serve, spike, demo or check.");
                return 2;
        }
    }
}
