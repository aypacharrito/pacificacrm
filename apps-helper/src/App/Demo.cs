using System.Text.Json.Nodes;

namespace PacificaApps;

/// <summary>
/// The phase 0 demo. Opens a new empty file in Notepad, then does everything else through the MCP server exactly as
/// Claude or Cove would: list_windows → snapshot → set_value → read_text → open the File menu → try Save (refused:
/// saving is David's step) → close the menu. Prints each call and a short result.
/// </summary>
internal static class Demo
{
    private static int next = 1;

    public static int Run(UiaDesktop desktop, Tools tools)
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        var server = new McpServer(tools, Program.Version);
        Step("MCP handshake");
        var init = Rpc(server, "initialize", new JsonObject { ["protocolVersion"] = "2025-11-25", ["capabilities"] = new JsonObject(), ["clientInfo"] = new JsonObject { ["name"] = "demo", ["version"] = "1" } });
        Say($"server {init?["serverInfo"]?["name"]} {init?["serverInfo"]?["version"]}, protocol {init?["protocolVersion"]}");
        var list = Rpc(server, "tools/list", new JsonObject());
        Say($"{list?["tools"]?.AsArray().Count} tools: " + string.Join(", ", list?["tools"]?.AsArray().Select(t => t?["name"]?.GetValue<string>()) ?? Array.Empty<string>()));

        Step("Setup: open a new empty file in Notepad (so none of your own notes are touched)");
        var file = Path.Combine(Path.GetTempPath(), $"pacifica-apps-demo-{DateTime.Now:HHmmss}.txt");
        File.WriteAllText(file, "");
        desktop.StartAndWait("notepad.exe", file, TimeSpan.FromSeconds(10));
        Thread.Sleep(1200);

        Step("list_windows");
        var windows = Call(server, "list_windows", new JsonObject())?["windows"]?.AsArray();
        var stem = Path.GetFileNameWithoutExtension(file);
        var notepad = windows?.FirstOrDefault(w => w?["process"]?.GetValue<string>() == "notepad" && (w["title"]?.GetValue<string>() ?? "").Contains(stem, StringComparison.OrdinalIgnoreCase))
                      ?? windows?.FirstOrDefault(w => w?["process"]?.GetValue<string>() == "notepad");
        Say($"{windows?.Count} windows; Notepad is {notepad?["window_id"]} \"{notepad?["title"]}\", can_act={notepad?["can_act"]}");
        if (notepad is null) { Say("Notepad didn't open. Stopping."); return 1; }
        var id = notepad["window_id"]!.GetValue<string>();

        Step("snapshot");
        var snap = Call(server, "snapshot", new JsonObject { ["window_id"] = id, ["max_tokens"] = 3000 });
        var text = snap?["text"]?.GetValue<string>() ?? "";
        Say($"read {snap?["read"]} elements, {snap?["elements"]} actionable. First lines:");
        foreach (var line in text.Split('\n').Take(14)) Say("   " + line);
        var editor = Number(text, l => l.Contains(" document ") || l.Contains("] document") || (l.Contains("] edit") && !l.Contains("Search")));
        if (editor is null) { Say("No text area found in the snapshot. Stopping."); return 1; }

        Step($"set_value on [{editor}] (the text area)");
        var note = "Hi Ana, your auto policy renews on January 15.\nWant me to compare rates before then? A 10-minute call works.\n— David, Pacifica";
        var filled = Call(server, "set_value", new JsonObject { ["window_id"] = id, ["element"] = editor, ["text"] = note, ["operation"] = "demo-fill-1" });
        if (filled?["characters"] is null) { Say("✗ Couldn't fill the text area. Stopping."); return 1; }
        Say($"filled {filled["characters"]} characters by {filled["how"]}");

        Step("snapshot + read_text: check what's really in Notepad now");
        text = Call(server, "snapshot", new JsonObject { ["window_id"] = id, ["max_tokens"] = 3000 })?["text"]?.GetValue<string>() ?? "";
        editor = Number(text, l => l.Contains(" document ") || l.Contains("] document") || (l.Contains("] edit") && !l.Contains("Search")));
        var read = editor is null ? null : Call(server, "read_text", new JsonObject { ["window_id"] = id, ["element"] = editor });
        var got = read?["text"]?.GetValue<string>() ?? "";
        Say("Notepad says: " + got);
        var exact = UiaDesktop.Same(got.Replace("<app_content>", "").Replace("</app_content>", ""), note.Replace("\n", " "));
        var lines = UiaDesktop.Same(got.Replace("<app_content>", "").Replace("</app_content>", "").Replace(" ", ""), note.Replace("\n", "").Replace(" ", ""));
        Say(exact || lines ? "✓ Notepad shows exactly the note." : "✗ Notepad's text doesn't match the note exactly.");

        Step("find \"File\" and open the menu");
        var found = Call(server, "find", new JsonObject { ["window_id"] = id, ["text"] = "File" })?["text"]?.GetValue<string>() ?? "";
        var fileMenu = Number(found, l => l.Contains("\"File\""));
        if (fileMenu is not null)
        {
            var opened = Call(server, "click", new JsonObject { ["window_id"] = id, ["element"] = fileMenu, ["operation"] = "demo-file-1" });
            Say($"File menu: {opened?["how"]}");
            Thread.Sleep(600);
            Step("Try to press Save (this must be refused: saving is David's step)");
            int? save = null; string saveWindow = id;
            foreach (var w in Call(server, "list_windows", new JsonObject())?["windows"]?.AsArray() ?? new JsonArray())
            {
                var wid = w?["window_id"]?.GetValue<string>(); if (wid is null || w?["process"]?.GetValue<string>() != "notepad") continue;
                var t = Call(server, "find", new JsonObject { ["window_id"] = wid, ["text"] = "Save" }, quiet: true)?["text"]?.GetValue<string>() ?? "";
                save = Number(t, l => l.Contains("\"Save\"") || l.Contains("\"Save ") || l.Contains("\"Save\t"));
                if (save is not null) { saveWindow = wid; break; }
            }
            if (save is null) Say("(Save didn't show up in the accessibility tree: Notepad draws its menu in a popup. Noted for the spike.)");
            else
            {
                var refused = CallRaw(server, "click", new JsonObject { ["window_id"] = saveWindow, ["element"] = save, ["operation"] = "demo-save-1" });
                Say(refused?["isError"]?.GetValue<bool>() == true ? $"✓ Refused: {refused["structuredContent"]?["message"]}" : "✗ Save was NOT refused. This is a bug.");
            }
            text = Call(server, "find", new JsonObject { ["window_id"] = id, ["text"] = "File" }, quiet: true)?["text"]?.GetValue<string>() ?? "";
            fileMenu = Number(text, l => l.Contains("\"File\""));
            if (fileMenu is not null) { Call(server, "click", new JsonObject { ["window_id"] = id, ["element"] = fileMenu, ["operation"] = "demo-file-2" }, quiet: true); Say("Closed the File menu."); }
        }

        Step("Done");
        Say($"Notepad stays open with the unsaved note in {Path.GetFileName(file)}. Close it and choose Don't save.");
        return 0;
    }

    private static int? Number(string snapshotText, Func<string, bool> match)
    {
        var line = snapshotText.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.StartsWith('[') && match(l));
        return line is not null && int.TryParse(line[1..line.IndexOf(']')], out var n) ? n : null;
    }

    private static JsonNode? Rpc(McpServer server, string method, JsonObject parameters)
    {
        var request = new JsonObject { ["jsonrpc"] = "2.0", ["id"] = next++, ["method"] = method, ["params"] = parameters };
        var reply = server.Handle(request.ToJsonString());
        return reply?["result"];
    }

    private static JsonObject? CallRaw(McpServer server, string tool, JsonObject args) =>
        Rpc(server, "tools/call", new JsonObject { ["name"] = tool, ["arguments"] = args }) as JsonObject;

    private static JsonNode? Call(McpServer server, string tool, JsonObject args, bool quiet = false)
    {
        var result = CallRaw(server, tool, args);
        if (result?["isError"]?.GetValue<bool>() == true && !quiet) Say($"  {tool} → {result["structuredContent"]?["code"]}: {result["structuredContent"]?["message"]}");
        return result?["structuredContent"];
    }

    private static void Step(string text) { Console.WriteLine(); Console.WriteLine("▶ " + text); }
    private static void Say(string text) => Console.WriteLine("  " + text);
}
