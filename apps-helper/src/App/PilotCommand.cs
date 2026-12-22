using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace PacificaApps;

/// <summary>pilot --exe PATH [--act] [--check]: one disposable copy of an app on its own Windows desktop.</summary>
internal static class PilotCommand
{
    public static int Run(string[] args)
    {
        try
        {
            var target = PilotTarget.Parse(args);
            CheckPath(target.Image);
            using var guard = new Mutex(false, @"Local\Pacifica.YourApps." + target.Id);
            try { if (!guard.WaitOne(0)) throw new ToolException("app_busy", "Another Pilot session is using this app."); }
            catch (AbandonedMutexException) { /* the previous session ended without cleaning up */ }
            try { return Serve(target); }
            finally { guard.ReleaseMutex(); }
        }
        catch (ToolException error) { Console.Error.WriteLine($"{error.Code}: {error.Message}"); return 4; }
        catch (Exception error) { Console.Error.WriteLine("app_unavailable: " + error.GetType().Name); return 5; }
    }

    private static void CheckPath(string image)
    {
        var path = Path.GetPathRoot(image)!;
        if (new DriveInfo(path).DriveType != DriveType.Fixed) throw new ToolException("invalid_target", "Choose an app on a fixed local disk.");
        foreach (var part in image[path.Length..].Split('\\'))
        {
            path = Path.Combine(path, part);
            if (!Path.Exists(path)) throw new ToolException("not_installed", "No app at this path.");
            if (File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)) throw new ToolException("invalid_target", "Choose the app's real path, not a link.");
        }
        if (!File.Exists(image)) throw new ToolException("not_installed", "No app at this path.");
    }

    private static int Serve(PilotTarget target)
    {
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        using var image = File.Open(target.Image, FileMode.Open, FileAccess.Read, FileShare.Read);   // no replacing it during the session
        if (IsRunning(target)) throw new ToolException("already_running", "Close the app first. Pilot never touches a copy that is in use.");
        // Keep this the last step before launch: it hashes the app's code files.
        var profile = PilotProfile.Read(target, Path.Combine(local, "Cove", "Pilot", "profiles"), Path.GetDirectoryName(target.Image)!);
        if (target.Check)
        {
            Console.WriteLine(JsonSerializer.Serialize(new { app = target.ProcessName, profileId = target.Id, approvedControls = profile.Controls.Length, launched = false }));
            return 0;
        }

        using var session = new IsolatedSession();
        using var process = session.Start(target.Image);
        var pid = (uint)process.Id;
        var window = MainWindow(process, pid);

        void Validate()
        {
            try { session.Verify(window); }
            catch (ToolException) { throw new ToolException("scope_lost", "The separate desktop can't be verified."); }
            if (process.HasExited || !target.Matches(Native.ImagePath(pid)) || Native.ProcessId(window) != pid ||
                Native.Root(window) != window || !Native.IsWindowVisible(window))
                throw new ToolException("scope_lost", "The app's window changed or closed.");
        }
        Validate();
        using var windows = new UiaDesktop();
        var id = "0x" + window.ToInt64().ToString("X");
        var selected = windows.ListWindows().SingleOrDefault(w => w.WindowId == id);
        if (selected is null || selected.Blocked || selected.Elevated || selected.Minimized || selected.ProcessId != pid ||
            !selected.Process.Equals(target.ProcessName, StringComparison.OrdinalIgnoreCase))
            throw new ToolException("cannot_bind", "The app's window can't be used.");

        var activity = new Activity(Path.Combine(local, "Pacifica", "apps-helper", "activity.jsonl"));
        var tools = new PilotTools(new PilotDesktop(windows, pid), selected, profile, target.Act, Validate, activity);
        Console.InputEncoding = new UTF8Encoding(false);
        using var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { NewLine = "\n" };
        Console.SetOut(TextWriter.Null);
        new McpServer(tools, Program.Version, PilotTools.Title, PilotTools.Instructions).Run(Console.In, output);
        return 0;
    }

    /// <summary>This thread is on the session's own desktop, so only the new copy's windows can show up here.</summary>
    private static IntPtr MainWindow(Process process, uint pid)
    {
        var clock = Stopwatch.StartNew();
        while (clock.ElapsedMilliseconds < 8000)
        {
            if (process.HasExited) throw new ToolException("target_exited", "The app closed right away.");
            var mine = Native.TopWindows().Where(w => Native.ProcessId(w) == pid).ToList();
            if (mine.Count > 1) throw new ToolException("ambiguous_window", "The app opened more than one main window.");
            if (mine.Count == 1) return mine[0];
            Thread.Sleep(60);
        }
        throw new ToolException("no_window", "The app didn't open a window.");
    }

    private static bool IsRunning(PilotTarget target)
    {
        var found = false;
        foreach (var process in Process.GetProcessesByName(target.ProcessName))
            using (process) found |= target.Matches(Native.ImagePath((uint)process.Id));
        return found;
    }
}
