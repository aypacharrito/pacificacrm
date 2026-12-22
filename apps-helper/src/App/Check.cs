using System.Diagnostics;
using System.Text.Json.Nodes;

namespace PacificaApps;

/// <summary>
/// One real job in Notepad, through the MCP server and with approvals, the way Pacifica runs it. Works on its own
/// temporary file and closes only the Notepad it started. Prints the size of every answer, since that's what each step costs.
/// </summary>
internal static class Check
{
    private static int failures;

    public static int Run(UiaDesktop desktop)
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        var server = new McpServer(new Tools(desktop, client: "check", hosted: true, settle: TimeSpan.FromSeconds(2.5)), Program.Version);
        var file = Path.Combine(Path.GetTempPath(), $"pacifica-apps-check-{Guid.NewGuid():N}.txt");
        File.WriteAllText(file, "");
        const string note = "Hi Ana, your auto policy renews on January 15.";
        var stem = Path.GetFileNameWithoutExtension(file);
        WindowInfo? opened = null;
        try
        {
            opened = desktop.StartAndWait("notepad.exe", file, TimeSpan.FromSeconds(20));
            Thread.Sleep(1500);
            opened = desktop.ListWindows().FirstOrDefault(w => w.Title.Contains(stem, StringComparison.OrdinalIgnoreCase));
            if (!Expect("Notepad opened", opened is not null)) return 1;
            var id = opened!.WindowId;

            Expect("reading is refused before the app is allowed", Code(Call(server, "snapshot", new() { ["window_id"] = id })) == "no_job");
            var asked = Call(server, "use_app", new() { ["window_id"] = id, ["operation"] = "1" });
            Expect("taking the app asks David", Approval(asked) is not null);
            var used = Call(server, "use_app", new() { ["window_id"] = id, ["operation"] = "1" }, Approval(asked));
            var window = Text(used, "text");
            Console.WriteLine(window);
            var editor = Number(window, "] document") ?? Number(window, "] edit");
            if (!Expect("the text area is numbered", editor is not null)) return 1;

            var filled = Call(server, "set_value", new() { ["window_id"] = id, ["element"] = editor, ["text"] = note, ["operation"] = "2" });
            Console.WriteLine(filled?.ToJsonString());
            Expect("typing answers with what changed", (Text(filled, "changes") + Text(filled, "text")).Contains(note));
            Expect("numbers still work without a new snapshot", Text(Call(server, "read_text", new() { ["window_id"] = id, ["element"] = editor }), "text").Contains(note));

            var menu = Number(window, "\"File\"");
            if (!Expect("the File menu is numbered", menu is not null)) return 1;
            var open = Call(server, "click", new() { ["window_id"] = id, ["element"] = menu, ["operation"] = "3" });
            Console.WriteLine(open?.ToJsonString());
            // The menu shows either inside the window or as a popup of its own.
            var place = id; var save = Number(Text(open, "changes") + Text(open, "text"), "\"Save", "\"Save As", "\"Save as", "\"Save all");
            foreach (var popup in open?["opened"]?.AsArray() ?? new JsonArray())
            {
                if (save is not null) break;
                place = popup!["window_id"]!.GetValue<string>();
                save = Number(Text(Call(server, "snapshot", new() { ["window_id"] = place }), "text"), "\"Save", "\"Save As", "\"Save as", "\"Save all");
            }
            if (!Expect("Save is found in the menu", save is not null)) return 1;
            asked = Call(server, "click", new() { ["window_id"] = place, ["element"] = save, ["operation"] = "4" });
            Expect("Save asks David", Approval(asked) is not null && File.ReadAllText(file).Length == 0);
            var saved = Call(server, "click", new() { ["window_id"] = place, ["element"] = save, ["operation"] = "4" }, Approval(asked));
            Console.WriteLine(saved?.ToJsonString());
            for (var i = 0; i < 20 && !Read(file).Contains(note); i++) Thread.Sleep(250);
            Expect("after his yes the file is saved", Read(file).Contains(note));

            Call(server, "finish_job", new());
            Expect("after the job the app is off limits again", Code(Call(server, "snapshot", new() { ["window_id"] = id })) == "no_job");
        }
        finally
        {
            if (opened is not null && opened.Process == "notepad")
                try { using var notepad = Process.GetProcessById(opened.ProcessId); notepad.Kill(); } catch { /* already closed */ }
            try { File.Delete(file); } catch (IOException) { }
        }
        Console.WriteLine(failures == 0 ? "All steps passed." : $"{failures} step(s) failed.");
        return failures == 0 ? 0 : 1;
    }

    private static string Read(string file)
    {
        try { using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite); return new StreamReader(stream).ReadToEnd(); }
        catch (IOException) { return ""; }
    }

    private static bool Expect(string what, bool passed)
    {
        Console.WriteLine((passed ? "PASS  " : "FAIL  ") + what);
        if (!passed) failures++;
        return passed;
    }

    private static JsonNode? Call(McpServer server, string tool, JsonObject args, string? approval = null)
    {
        var parameters = new JsonObject { ["name"] = tool, ["arguments"] = args };
        if (approval is not null) parameters["_meta"] = new JsonObject { ["pacifica/approval"] = approval };
        var request = new JsonObject { ["jsonrpc"] = "2.0", ["id"] = 1, ["method"] = "tools/call", ["params"] = parameters };
        var watch = Stopwatch.StartNew();
        var result = server.Handle(request.ToJsonString())?["result"]?["structuredContent"];
        Console.WriteLine($"      {tool}: about {(result?.ToJsonString().Length ?? 0) / 4} tokens, {watch.ElapsedMilliseconds} ms");
        return result;
    }

    private static string? Approval(JsonNode? result) => result?["needsApproval"]?["id"]?.GetValue<string>();
    private static string Code(JsonNode? result) => result?["code"]?.GetValue<string>() ?? "";
    private static string Text(JsonNode? result, string field) => result?[field]?.GetValue<string>() ?? "";

    private static int? Number(string text, string contains, params string[] not)
    {
        var line = text.Split('\n').Select(l => l.TrimStart(' ', '+', '~')).FirstOrDefault(l => l.StartsWith('[') && l.Contains(contains) && !not.Any(l.Contains));
        return line is not null && int.TryParse(line[1..line.IndexOf(']')], out var n) ? n : null;
    }
}
