using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace PacificaApps;

// The command line picks the app. An MCP call cannot change the target or the profile.
public sealed record PilotTarget(string Image, bool Act, bool Check)
{
    public string ProcessName => Path.GetFileNameWithoutExtension(Image);
    public string Id => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Image.ToUpperInvariant())));
    public bool Matches(string image) => Image.Equals(image, StringComparison.OrdinalIgnoreCase);

    private static readonly HashSet<string> Reserved = new(StringComparer.OrdinalIgnoreCase) {
        "bedrock", "bedrock.app", "rinse", "applicationframehost", "explorer", "shellexperiencehost",
        "chrome", "msedge", "msedgewebview2", "firefox", "brave", "opera", "vivaldi", "iexplore", "browser",
        "wscript", "cscript", "mshta", "rundll32", "powershell_ise", "taskmgr", "runas", "regsvr32",
        "python", "pythonw", "node", "bash", "wsl", "mintty", "dllhost", "logonui", "winlogon"
    };

    public static PilotTarget Parse(string[] args)
    {
        static ToolException Invalid() => new("invalid_target", "Use pilot --exe C:\\Path\\App.exe [--act] [--check] with one local app.");
        if (args is not ["pilot","--exe",var path,..] || path.Length is < 7 or > 1024 ||
            !char.IsAsciiLetter(path[0]) || path[1]!=':' || path[2]!='\\' ||
            !path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
            path[3..].Split('\\').Any(p => p.Length==0 || p.EndsWith('.') || p.EndsWith(' ') ||
                p.Any(c => char.IsControl(c) || "<>:\"/|?*".Contains(c)))) throw Invalid();
        bool act=false, check=false;
        foreach(var arg in args.Skip(3)) {
            switch(arg) {
                case "--act" when !act: act=true; break;
                case "--check" when !check: check=true; break;
                default: throw Invalid();
            }
        }
        var target=new PilotTarget(path,act,check);
        var name=path.Split('\\')[^1][..^4];
        if(string.IsNullOrWhiteSpace(name) || name!=name.Trim() || name.EndsWith('.') ||
            Safety.IsBlocked(name) || Reserved.Contains(name)) throw Invalid();
        return target;
    }
}

public sealed record PilotControl(string Tool, string Role, string Name, string AutomationId)
{
    public bool Matches(string tool, UiNode node) =>
        Tool==tool && Role==node.Role && Name==node.Name && AutomationId==node.AutomationId &&
        !string.IsNullOrWhiteSpace(Name) && !string.IsNullOrWhiteSpace(AutomationId) &&
        ((tool=="click" && Role is "button" or "checkbox" or "tabitem" or "radiobutton") ||
         (tool=="set_value" && Role=="edit")) &&
        !node.IsPassword && !Safety.IsCommitText(Name) && !Safety.IsCommitText(AutomationId) &&
        !Safety.IsSensitiveText(Name) && !Safety.IsSensitiveText(AutomationId);
}

// Local compatibility record for a particular, disposable, single-process build.
// Not a security boundary against other programs running as the owner.
public sealed record PilotProfile(string Image, string Fingerprint, bool Disposable, PilotControl[] Controls)
{
    private static readonly string[] CodeFiles = [".exe", ".dll", ".config", ".deps.json", ".runtimeconfig.json"];
    private const int MaxEntries = 20_000;

    /// <summary>SHA-256 over sorted "RELATIVE/PATH|HASH" lines for the app's code and config files, including subfolders.</summary>
    public static string FolderFingerprint(string folder)
    {
        var lines=new List<string>();
        int seen=0;
        // Unreadable folders throw here, so a file that cannot be checked is never approved.
        foreach(var entry in new DirectoryInfo(folder).EnumerateFileSystemInfos("*",SearchOption.AllDirectories)) {
            if(++seen>MaxEntries || entry.Attributes.HasFlag(FileAttributes.ReparsePoint))
                throw new ToolException("app_folder_unsupported","The app needs its own folder, without links and with at most 20,000 items.");
            if(entry is not FileInfo file || !CodeFiles.Any(end=>file.Name.EndsWith(end,StringComparison.OrdinalIgnoreCase))) continue;
            using var content=File.Open(file.FullName,FileMode.Open,FileAccess.Read,FileShare.Read);
            lines.Add(Path.GetRelativePath(folder,file.FullName).Replace('\\','/').ToUpperInvariant()+"|"+
                Convert.ToHexString(SHA256.HashData(content)));
        }
        lines.Sort(StringComparer.Ordinal);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n',lines))));
    }

    public static PilotProfile Read(PilotTarget target, string directory, string appFolder)
    {
        var path=Path.Combine(directory,target.Id+".json");
        if(!File.Exists(path)) throw new ToolException("profile_required","No isolated profile for this app.");
        PilotProfile? profile;
        try {
            if(new FileInfo(path).Length>65536) throw new JsonException();
            profile=JsonSerializer.Deserialize<PilotProfile>(File.ReadAllText(path));
        } catch(JsonException) { throw new ToolException("profile_invalid","Invalid local compatibility record."); }
        if(profile is not null && string.IsNullOrWhiteSpace(profile.Fingerprint))
            throw new ToolException("profile_outdated","This approval is from an older version and covered only the .exe. Approve the app again.");
        if(profile is not {Disposable:true,Controls:not null,Image:not null} || !target.Matches(profile.Image) ||
            profile.Controls.Any(c=>c is null || !c.Matches(c.Tool,new UiNode {
                Name=c.Name,Role=c.Role,AutomationId=c.AutomationId })) ||
            profile.Controls.Distinct().Count()!=profile.Controls.Length || (target.Act && profile.Controls.Length==0))
            throw new ToolException("profile_invalid","Recheck the app version and disposable session approval.");
        if(!FolderFingerprint(appFolder).Equals(profile.Fingerprint,StringComparison.OrdinalIgnoreCase))
            throw new ToolException("app_changed","The app's files changed since it was approved. Approve the app again.");
        return profile;
    }
}
