using System.Diagnostics;
using System.Text;

namespace PacificaApps;

/// <summary>
/// Phase 0 measurements: for each open window, how long a full read takes, how big the tree is, how much of it the
/// model would see and how many controls it could act on. Window titles are left out (they can name clients).
/// </summary>
internal static class Spike
{
    public static int Run(UiaDesktop desktop, bool launch, string outPath)
    {
        Console.OutputEncoding = Encoding.UTF8;
        if (launch)
        {
            foreach (var target in new[] { "notepad.exe", "calc.exe", "ms-paint:", "explorer.exe", "ms-settings:" })
            {
                if (target.EndsWith(':') && !UiaDesktop.ProtocolRegistered(target)) { Console.WriteLine($"Skipping {target} (not installed on this PC)"); continue; }
                Console.WriteLine($"Starting {target}…");
                try { desktop.StartAndWait(target, null, TimeSpan.FromSeconds(8)); } catch (ToolException error) { Console.WriteLine("  " + error.Message); }
            }
            Thread.Sleep(1500);
        }

        var clock = Stopwatch.StartNew();
        var windows = desktop.ListWindows();
        var listMs = clock.ElapsedMilliseconds;
        var rows = new List<string>();
        foreach (var window in windows)
        {
            if (window.Blocked) { rows.Add($"| {window.App} | {window.Process} | blocked | | | | | | |"); continue; }
            if (window.Elevated) { rows.Add($"| {window.App} | {window.Process} | elevated (can't read) | | | | | | |"); continue; }
            if (window.Minimized) { rows.Add($"| {window.App} | {window.Process} | minimized (skipped) | | | | | | |"); continue; }
            try
            {
                clock.Restart();
                var tree = desktop.ReadTree(window.WindowId, 60);
                var readMs = clock.ElapsedMilliseconds;
                clock.Restart();
                var snap = Snapshot.Build(window.WindowId, window.Title, tree, 24_000);
                var buildMs = clock.ElapsedMilliseconds;
                var verdict = snap.Elements.Count >= 5 ? "good" : snap.Elements.Count > 0 ? "thin (needs vision)" : "blind (needs vision)";
                rows.Add($"| {window.App} | {window.Process} | {verdict} | {readMs} | {buildMs} | {tree.Count()} | {snap.KeptCount} | {snap.Elements.Count} | ~{snap.Text.Length / 4:N0} |");
                Console.WriteLine($"{window.App,-32} {verdict,-22} read {readMs} ms, {tree.Count()} nodes → {snap.Elements.Count} actionable, ~{snap.Text.Length / 4:N0} tokens");
            }
            catch (ToolException error)
            {
                rows.Add($"| {window.App} | {window.Process} | error: {error.Message} | | | | | | |");
                Console.WriteLine($"{window.App,-32} error: {error.Message}");
            }
        }

        var report = new StringBuilder();
        report.AppendLine($"# Your apps helper: spike results ({DateTime.Now:yyyy-MM-dd HH:mm})");
        report.AppendLine();
        report.AppendLine($"pacifica-apps {Program.Version}, Windows {Environment.OSVersion.Version}, {Environment.ProcessorCount} CPU threads. list_windows took {listMs} ms for {windows.Count} windows.");
        report.AppendLine();
        report.AppendLine("| App | Process | UIA coverage | Read (ms) | Prune (ms) | Raw nodes | Kept | Actionable | Snapshot tokens |");
        report.AppendLine("|---|---|---|---|---|---|---|---|---|");
        foreach (var row in rows) report.AppendLine(row);
        report.AppendLine();
        report.AppendLine("\"good\" = 5+ numbered controls the model can press or fill. \"thin\"/\"blind\" = mostly drawn on a canvas; those apps need screenshots + vision (phase 1). Tokens ≈ characters / 4 with the default 24k-character budget.");
        File.WriteAllText(outPath, report.ToString());
        Console.WriteLine();
        Console.WriteLine($"Saved {Path.GetFullPath(outPath)}");
        return 0;
    }
}
