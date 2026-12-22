using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace PacificaApps.Tests;

public class PilotTests
{
    private const string Image=@"C:\Program Files\Samples\Desk.exe";
    private static PilotTarget Parse(params string[] args)=>PilotTarget.Parse(["pilot","--exe",Image,..args]);

    [Theory]
    [InlineData("--open")]
    [InlineData("--isolated")]
    [InlineData("--check --check")]
    [InlineData("--exe D:\\other.exe")]
    [InlineData("--act --act")]
    [InlineData("--go launch")]
    public void OnlyOneTarget(string args)=>Assert.Throws<ToolException>(()=>Parse(args.Split(' ')));

    [Theory]
    [InlineData(@"C:\windows\cmd.exe")]
    [InlineData(@"C:\other\Pacifica.EXE")]
    [InlineData(@"C:\other\Rinse.EXE")]
    [InlineData(@"C:\other\Bedrock.App.exe")]
    [InlineData(@"C:\other\msedge.exe")]
    [InlineData(@"C:\other\bitwarden.exe")]
    [InlineData(@"\\machine\apps\editor.exe")]
    [InlineData(@"C:\bad\..\editor.exe")]
    [InlineData(@"C:\bad\editor.exe:stream.exe")]
    [InlineData(@"D:\thing*.exe")]
    [InlineData(@"C:\editor.exe --other.exe""")]
    [InlineData(@"D:/other.exe")]
    [InlineData(@"editor.exe")]
    public void RefusesInvalidPathsAndProtectedApps(string path)=>
        Assert.Throws<ToolException>(()=>PilotTarget.Parse(["pilot","--exe",path]));

    [Fact] public void ReadsOnlyUnlessAskedToAct() {
        var target=Parse();
        Assert.False(target.Act || target.Check);
        Assert.True(target.Matches(Image.ToLowerInvariant()));
        Assert.False(target.Matches(@"D:\Samples\Desk.exe"));
        var other=Parse("--act","--check");
        Assert.True(other.Act && other.Check);
        Assert.Equal(target.Id,other.Id);
    }

    [Fact] public void ProfileRequiresExactApprovedBuildAndDisposableInstance() {
        var dir=Directory.CreateTempSubdirectory();
        try {
            var target=Parse("--act");
            var path=Path.Combine(dir.FullName,target.Id+".json");
            var app=dir.CreateSubdirectory("app").FullName;
            File.WriteAllText(Path.Combine(app,"Desk.exe"),"fixture");
            PilotProfile Load()=>PilotProfile.Read(target,dir.FullName,app);
            Assert.Equal("profile_required",Assert.Throws<ToolException>(()=>Load()).Code);
            var profile=new PilotProfile(Image,PilotProfile.FolderFingerprint(app),true,
                [new("click","button","Preview","preview")]);
            foreach(var bad in new[]{profile with{Disposable=false},
                profile with{Image=@"D:\other.exe"},profile with{Controls=[]}}) {
                File.WriteAllText(path,JsonSerializer.Serialize(bad));
                Assert.Equal("profile_invalid",Assert.Throws<ToolException>(()=>Load()).Code);
            }
            File.WriteAllText(path,JsonSerializer.Serialize(profile with{Fingerprint="x"}));
            Assert.Equal("app_changed",Assert.Throws<ToolException>(()=>Load()).Code);
            File.WriteAllText(path,JsonSerializer.Serialize(profile));
            Assert.Equal(Image,Load().Image);
            // The previous format fingerprinted only the .exe.
            File.WriteAllText(path,JsonSerializer.Serialize(new{Image,Sha256=new string('A',64),Disposable=true,profile.Controls}));
            var old=Assert.Throws<ToolException>(()=>Load());
            Assert.Equal("profile_outdated",old.Code);
            Assert.Contains("Approve the app again",old.Message);
        } finally {dir.Delete(true);}
    }

    [Theory]
    [InlineData("Desk.exe")]
    [InlineData("Desk.dll")]
    [InlineData("Desk.deps.json")]
    [InlineData("Desk.runtimeconfig.json")]
    [InlineData("Desk.exe.config")]
    [InlineData("plugins/Extra.DLL")]
    public void ChangingAddingOrRemovingACodeFileInvalidatesApproval(string name) {
        var dir=Directory.CreateTempSubdirectory();
        try {
            var app=dir.CreateSubdirectory("app").FullName;
            Directory.CreateDirectory(Path.Combine(app,"plugins"));
            File.WriteAllText(Path.Combine(app,"base.dll"),"base");
            var file=Path.Combine(app,name);
            File.WriteAllText(file,"one");
            var target=Parse("--act");
            File.WriteAllText(Path.Combine(dir.FullName,target.Id+".json"),JsonSerializer.Serialize(new PilotProfile(
                Image,PilotProfile.FolderFingerprint(app),true,[new("click","button","Preview","preview")])));
            void Load()=>PilotProfile.Read(target,dir.FullName,app);
            void Refused()=>Assert.Equal("app_changed",Assert.Throws<ToolException>(Load).Code);
            Load();
            File.WriteAllText(Path.Combine(app,"notes.txt"),"data files are not code");
            Load();
            File.WriteAllText(file,"two");
            Refused();
            File.Delete(file);
            Refused();
            File.WriteAllText(file,"one");
            Load();
            File.WriteAllText(Path.Combine(app,"plugins","added.dll"),"new");
            Refused();
        } finally {dir.Delete(true);}
    }

    [Theory]
    [InlineData("Save","preview")]
    [InlineData("Preview","delete")]
    [InlineData("Pay","ok")]
    [InlineData("Password","ok")]
    [InlineData("Preview","")]
    public void ProfilesCannotApproveUnsafeOrAmbiguousControls(string name,string id) {
        var control=new PilotControl("click","button",name,id);
        Assert.False(control.Matches("click",new UiNode{Role="button", Name=name, AutomationId=id}));
    }

    private static UiNode Button(string name,string id)=>new(){Role="button",Name=name,AutomationId=id,
        Patterns=["invoke"],Bounds=new(0,0,30,30),Handle=new object()};

    private static (PilotTools tools,FakeDesktop desktop,WindowInfo window,bool[] ok) Session(bool act=true) {
        var desktop=new FakeDesktop();
        var window=desktop.Windows[0];
        desktop.Trees[window.WindowId]=FakeDesktop.Node("window","Fixture",children:[
            Button("Preview","allowed"),Button("Preview","other"),Button("Save","save")]);
        var ok=new[]{true};
        return (new PilotTools(desktop,window,new(Image,"digest",true,[new("click","button","Preview","allowed")]),act,
            ()=>{if(!ok[0])throw new ToolException("scope_lost","Changed.");}),desktop,window,ok);
    }
    private static JsonNode Call(PilotTools tools,string name,JsonObject args)=>tools.Call(name,args)["structuredContent"]!;
    private static JsonNode Hit(PilotTools tools,WindowInfo window,int n,string op)=>
        Call(tools,"click",new(){["window_id"]=window.WindowId,["element"]=n,["operation"]=op});
    private static JsonNode Snap(PilotTools tools,WindowInfo window)=>Call(tools,"snapshot",new(){["window_id"]=window.WindowId});
    private static string[] Names(PilotTools tools)=>tools.ListDefinitions().Select(d=>d!["name"]!.GetValue<string>()).ToArray();

    [Fact] public void OnlyApprovedControlsAndToolsWork() {
        var (tools,desktop,window,_)=Session();
        Assert.Equal(["list_windows","snapshot","find","read_text","click"],Names(tools));
        foreach(var name in new[]{"set_value","press_key","launch_app","focus_window","list_apps","use_app"})
            Assert.Throws<KeyNotFoundException>(()=>tools.Call(name,new JsonObject()));
        Assert.Single(Call(tools,"list_windows",new())["windows"]!.AsArray());
        Assert.Single(Snap(tools,window)["allowed"]!.AsArray());
        Assert.Equal("forbidden",Hit(tools,window,2,"b")["code"]!.GetValue<string>());
        Assert.Equal("needs_approval",Hit(tools,window,3,"c")["code"]!.GetValue<string>());
        Assert.Empty(desktop.Clicks);
        Assert.NotNull(Hit(tools,window,1,"a")["did"]);
        Assert.True(Hit(tools,window,1,"a")["replayed"]!.GetValue<bool>());
        Assert.Single(desktop.Clicks);
        Assert.Equal("not_found",Call(tools,"snapshot",new(){["window_id"]="0x20"})["code"]!.GetValue<string>());
    }

    [Fact] public void WithoutActTheSessionOnlyReads() {
        var (tools,_,window,_)=Session(act:false);
        Assert.DoesNotContain("click",Names(tools));
        Assert.Empty(Snap(tools,window)["allowed"]!.AsArray());
        Assert.Throws<KeyNotFoundException>(()=>Hit(tools,window,1,"a"));
    }

    [Fact] public void LosingTheWindowEndsTheSessionEvenForARetry() {
        var (tools,desktop,window,ok)=Session();
        Snap(tools,window);
        Hit(tools,window,1,"a");
        ok[0]=false;
        Assert.Equal("scope_lost",Hit(tools,window,1,"a")["code"]!.GetValue<string>());
        ok[0]=true;
        Assert.Equal("stopped",Snap(tools,window)["code"]!.GetValue<string>());
        Assert.Single(desktop.Clicks);
    }

    [Fact] public void AnUnconfirmedChangeEndsTheSession() {
        var (tools,desktop,window,_)=Session();
        Snap(tools,window);
        desktop.OnChange=_=>throw new ToolException("unverified","No answer.");
        Assert.Equal("unverified",Hit(tools,window,1,"a")["code"]!.GetValue<string>());
        desktop.OnChange=null;
        Assert.Equal("stopped",Hit(tools,window,1,"a")["code"]!.GetValue<string>());
        Assert.Single(desktop.Clicks);
    }
}
