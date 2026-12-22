using System.Text.Json.Nodes;
using PacificaApps;
using Xunit;

namespace PacificaApps.Tests;

/// <summary>One app, one job: how Pacifica runs the helper for Cove.</summary>
public class JobTests
{
    private readonly FakeDesktop desktop = new();
    private Tools Hosted() => new(desktop, client: "cove", hosted: true);
    private static JsonObject A(object o) => JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(o))!.AsObject();
    private static string Code(JsonObject result) => result["structuredContent"]!["code"]!.GetValue<string>();
    private static JsonNode? Asked(JsonObject result) => result["structuredContent"]!["needsApproval"];
    private static string Text(JsonObject result, string field = "text") => result["structuredContent"]![field]!.GetValue<string>();
    private static int Number(string text, string name) =>
        int.Parse(text.Split('\n').First(l => l.Contains($"\"{name}\"")).TrimStart(' ', '+', '~').Split(']')[0].TrimStart('['));

    /// <summary>Calls a tool and says yes to whatever it asks.</summary>
    private static JsonObject Yes(Tools tools, string name, object args)
    {
        var first = tools.Call(name, A(args));
        return Asked(first) is { } ask ? tools.Call(name, A(args), ask["id"]!.GetValue<string>()) : first;
    }

    [Fact]
    public void NothingIsReadBeforeDavidAllowsTheApp()
    {
        var tools = Hosted();
        Assert.Equal("no_job", Code(tools.Call("snapshot", A(new { window_id = "0x20" }))));
        var ask = Asked(tools.Call("use_app", A(new { window_id = "0x20", operation = "1" })))!;
        Assert.Equal("app", ask["kind"]!.GetValue<string>());
        Assert.Equal("Acme Rater", ask["app"]!.GetValue<string>());
        Assert.Equal("no_job", Code(tools.Call("snapshot", A(new { window_id = "0x20" }))));
        var opened = tools.Call("use_app", A(new { window_id = "0x20", operation = "1" }), ask["id"]!.GetValue<string>());
        Assert.Null(opened["isError"]);
        Assert.Contains("Ana Ruiz", Text(opened));
    }

    [Fact]
    public void OneAppUntilTheJobIsFinished()
    {
        var tools = Hosted();
        Yes(tools, "use_app", new { window_id = "0x20", operation = "1" });
        Assert.Equal("one_app", Code(tools.Call("snapshot", A(new { window_id = "0x10" }))));
        Assert.Equal("one_app", Code(tools.Call("use_app", A(new { window_id = "0x10", operation = "2" }))));
        Assert.Equal("one_app", Code(tools.Call("use_app", A(new { app_id = "start:Notepad", operation = "3" }))));
        Assert.Single(tools.Call("list_windows", null)["structuredContent"]!["windows"]!.AsArray());
        tools.Call("finish_job", null);
        Assert.NotNull(Asked(tools.Call("use_app", A(new { window_id = "0x10", operation = "4" }))));
    }

    [Fact]
    public void AnApprovalWorksOnceAndOnlyForTheStepDavidSaw()
    {
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x10", operation = "1" }));
        var save = Number(text, "Save"); var format = Number(text, "Format");
        var ask = Asked(tools.Call("click", A(new { window_id = "0x10", element = save, operation = "2" })))!;
        Assert.Equal("commit", ask["kind"]!.GetValue<string>());
        Assert.Equal("Press \"Save\"", ask["action"]!.GetValue<string>());
        Assert.Empty(desktop.Clicks);
        var id = ask["id"]!.GetValue<string>();
        Assert.NotNull(Asked(tools.Call("press_key", A(new { window_id = "0x10", key = "Enter", operation = "3" }), id))); // not for Enter
        Assert.NotNull(Asked(tools.Call("click", A(new { window_id = "0x10", element = save, operation = "4" }), id)));    // and now used up
        Assert.Empty(desktop.Clicks);
        Yes(tools, "click", new { window_id = "0x10", element = save, operation = "5" });
        Assert.Equal(new[] { "Save" }, desktop.Clicks);
        Assert.Null(Asked(tools.Call("click", A(new { window_id = "0x10", element = format, operation = "6" }))));
    }

    [Fact]
    public void AYesStillCountsWhenTheMenuClosedWhileDavidAnswered()
    {
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x10", operation = "1" }));
        var save = new { window_id = "0x10", element = Number(text, "Save"), operation = "2" };
        var ask = Asked(tools.Call("click", A(save)))!;
        desktop.Gone.Add(desktop.Trees["0x10"].Children.First(n => n.Name == "Save").Handle!);
        Assert.Equal("stale_element", Code(tools.Call("click", A(save), ask["id"]!.GetValue<string>())));
        Assert.Empty(desktop.Clicks);
        desktop.Gone.Clear();
        Assert.Null(tools.Call("click", A(new { window_id = "0x10", element = save.element, operation = "3" }))["isError"]);
        Assert.NotNull(Asked(tools.Call("click", A(new { window_id = "0x10", element = save.element, operation = "4" })))); // once
        Assert.Equal(new[] { "Save" }, desktop.Clicks);
    }

    [Fact]
    public void TheModelCannotApproveItself()
    {
        var server = new McpServer(Hosted(), "t");
        string Call(string rest) => server.Handle("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"use_app\"," + rest + "}}")!.ToJsonString();
        Assert.Contains("needsApproval", Call("\"arguments\":{\"window_id\":\"0x10\",\"operation\":\"1\"},\"_meta\":{\"pacifica/approval\":\"yes\"}"));
        Assert.Contains("invalid_arguments", Call("\"arguments\":{\"window_id\":\"0x10\",\"operation\":\"1\",\"approval\":\"x\"}"));
        // A client Pacifica didn't start has nobody to ask, so its commits are refused whatever it sends.
        var alone = new Tools(desktop, new[] { "notepad" }, jobs: true);
        var text = Text(alone.Call("use_app", A(new { window_id = "0x10", operation = "1" })));
        Assert.Equal("needs_approval", Code(alone.Call("click", A(new { window_id = "0x10", element = Number(text, "Save"), operation = "2" }), "yes")));
    }

    [Fact]
    public void AChangeAnswersWithOnlyWhatChangedAndNumbersStay()
    {
        var big = Enumerable.Range(1, 60).Select(i => FakeDesktop.Node("button", "Row " + i, patterns: new[] { "invoke" })).ToList();
        desktop.Trees["0x20"] = FakeDesktop.Node("window", "Rater", children: big.ToArray());
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x20", operation = "1" }));
        var row40 = Number(text, "Row 40");
        desktop.OnChange = _ =>
        {
            var after = big.Where((_, i) => i != 4).Append(FakeDesktop.Node("text", "Premium $118.40")).ToArray();
            desktop.Trees["0x20"] = FakeDesktop.Node("window", "Rater", children: after);
        };
        var result = tools.Call("click", A(new { window_id = "0x20", element = Number(text, "Row 7"), operation = "2" }));
        var changes = Text(result, "changes");
        Assert.Contains("+ text \"Premium $118.40\"", changes);
        Assert.Contains($"- gone: {Number(text, "Row 5")}", changes);
        Assert.DoesNotContain("Row 40", changes);
        Assert.True(changes.Length < text.Length / 5);
        Assert.Null(tools.Call("click", A(new { window_id = "0x20", element = row40, operation = "3" }))["isError"]); // no new snapshot needed
        Assert.Equal("Row 40", desktop.Clicks.Last());
        Assert.Equal("stale_element", Code(tools.Call("click", A(new { window_id = "0x20", element = Number(text, "Row 5"), operation = "4" }))));
    }

    [Fact]
    public void FindKeepsTheWindowsNumbers()
    {
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x10", operation = "1" }));
        var found = Text(tools.Call("find", A(new { window_id = "0x10", text = "format" })));
        Assert.Equal(Number(text, "Format"), Number(found, "Format"));
        Assert.DoesNotContain("\"Save\"", found);
        Assert.Null(tools.Call("click", A(new { window_id = "0x10", element = Number(text, "File"), operation = "2" }))["isError"]);
    }

    [Fact]
    public void SaysWhenTheAppOpensADialog()
    {
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x10", operation = "1" }));
        desktop.OnChange = _ => desktop.Windows.Add(desktop.Windows[0] with { WindowId = "0x11", Title = "Font", Popup = true });
        var result = tools.Call("click", A(new { window_id = "0x10", element = Number(text, "Format"), operation = "2" }));
        Assert.Equal("0x11", result["structuredContent"]!["opened"]![0]!["window_id"]!.GetValue<string>());
        Assert.Null(tools.Call("snapshot", A(new { window_id = "0x11" }))["isError"]);
    }

    [Fact]
    public void StopsAfterTooManyChanges()
    {
        var tools = Hosted();
        Yes(tools, "use_app", new { window_id = "0x10", operation = "start" });
        for (var i = 0; i < Tools.MaxChanges; i++) Assert.Null(tools.Call("press_key", A(new { window_id = "0x10", key = "Down", operation = "k" + i }))["isError"]);
        Assert.Equal("limit", Code(tools.Call("press_key", A(new { window_id = "0x10", key = "Down", operation = "last" }))));
        Assert.Equal(Tools.MaxChanges, desktop.Pressed.Count);
    }

    [Fact]
    public void StartingAnAppOnlyTakesThatAppsWindow()
    {
        var tools = Hosted();
        Assert.Null(Yes(tools, "use_app", new { app_id = "start:Notepad", operation = "1" })["isError"]);
        tools.Call("finish_job", null);
        // "Mystery" was allowed, but the window that came up is Notepad's.
        Assert.Equal("unavailable", Code(Yes(tools, "use_app", new { app_id = "start:Mystery", operation = "2" })));
        Assert.Equal("no_job", Code(tools.Call("snapshot", A(new { window_id = "0x10" }))));
    }

    [Fact]
    public void OpeningFilesInExplorerAndProgramFilesNeedDavid()
    {
        desktop.Windows.Add(new("0x50", "Windows Explorer", "Downloads", "explorer", 50, false, false, new(0, 0, 800, 600), false, false));
        desktop.Trees["0x50"] = FakeDesktop.Node("window", "Downloads", children: new[]
        {
            FakeDesktop.Node("listitem", "invoice", patterns: new[] { "invoke", "selectionitem" }),
            FakeDesktop.Node("button", "Back", patterns: new[] { "invoke" }),
        });
        var tools = Hosted();
        var text = Text(Yes(tools, "use_app", new { window_id = "0x50", operation = "1" }));
        Assert.NotNull(Asked(tools.Call("click", A(new { window_id = "0x50", element = Number(text, "invoice"), operation = "2" }))));
        Assert.Null(Asked(tools.Call("click", A(new { window_id = "0x50", element = Number(text, "Back"), operation = "3" }))));
        Assert.True(Tools.IsCommit(FakeDesktop.Node("listitem", "setup.exe", patterns: new[] { "invoke" })));
    }

    [Fact]
    public void ToolsOfferedInAJob()
    {
        var names = Hosted().ListDefinitions().Select(t => t!["name"]!.GetValue<string>()).ToArray();
        Assert.Contains("use_app", names); Assert.Contains("finish_job", names);
        Assert.DoesNotContain("launch_app", names); Assert.DoesNotContain("focus_window", names);
    }
}
