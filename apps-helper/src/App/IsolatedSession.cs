using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace PacificaApps;

/// <summary>One disposable process on a separate non-input Win32 desktop. Never calls SwitchDesktop.</summary>
internal sealed class IsolatedSession : IDisposable
{
    private const uint DesktopRights=0xC3; // read/write objects, create window, enumerate. No switch right.
    private readonly string name="CovePilot-"+Guid.NewGuid().ToString("N");
    private nint desktop, original, job;
    private uint pid;
    private bool attached;

    public Process Start(string image)
    {
        if(Native.SelfElevated.Value) throw new ToolException("forbidden","Run as a standard user.");
        original=GetThreadDesktop(GetCurrentThreadId());
        desktop=CreateDesktop(name,0,0,0,DesktopRights,0);
        if(original==0 || desktop==0 || !SetThreadDesktop(desktop)) throw Failure("desktop");
        attached=true;
        Verify();
        // The process stays suspended until it is in our kill-on-close job. Only one process
        // is allowed. No handles, user arguments, shell, debugger or command interpreter.
        job=CreateJobObject(0,null);
        var limits=new JobLimits { Flags=0x2000 | 0x8, ActiveProcessLimit=1 };
        if(job==0 || !SetInformationJobObject(job,9,ref limits,Marshal.SizeOf<JobLimits>())) throw Failure("job");
        var startup=new Startup { Size=Marshal.SizeOf<Startup>(), Desktop=name };
        if(!CreateProcess(image,new StringBuilder("\""+image+"\""),0,0,false,0x4|0x08000000,0,
                Path.GetDirectoryName(image)!,ref startup,out var child)) throw Failure("start");
        try {
            if(!AssignProcessToJobObject(job,child.Process)) {
                TerminateProcess(child.Process,1); // only our suspended, never-resumed child
                throw Failure("job_attach");
            }
            pid=child.ProcessId;
            if(ResumeThread(child.Thread)==uint.MaxValue) throw Failure("resume");
            return Process.GetProcessById((int)pid);
        } finally {
            Native.CloseHandle(child.Thread);
            Native.CloseHandle(child.Process);
        }
    }

    private static ToolException Failure(string step) => new("isolation_"+step+"_failed","A separate session is unavailable.");
    private static string DesktopName(nint handle,string source)
    {
        var result=new StringBuilder(256);
        if(handle==0 || !GetUserObjectInformation(handle,2,result,512,out _))
            throw new ToolException(source+"_desktop_unavailable_"+Marshal.GetLastWin32Error(),"Cannot verify desktop identity.");
        return result.ToString();
    }

    public void Verify(nint window=0)
    {
        var input=OpenInputDesktop(0,false,1);
        try {
            if(!attached || DesktopName(GetThreadDesktop(GetCurrentThreadId()),"worker")!=name ||
                DesktopName(input,"input").Equals(name,StringComparison.OrdinalIgnoreCase))
                throw new ToolException("desktop_changed","Isolation changed.");
            if(window!=0) {
                // Windows may deny GetThreadDesktop on another process's thread.
                // Only compare handles on the new desktop we own. Never enumerate the input desktop.
                bool found=false;
                EnumDesktopWindows(desktop,(candidate,_)=>{
                    if(candidate!=window) return true;
                    found=Native.ProcessId(candidate)==pid;
                    return false;
                },0);
                if(!found)
                    throw new ToolException("window_desktop_changed","The target left this session.");
            }
        } finally { if(input!=0) CloseDesktop(input); }
    }

    public void Dispose()
    {
        if(job!=0) Native.CloseHandle(job);
        if(attached) SetThreadDesktop(original);
        if(desktop!=0) CloseDesktop(desktop);
    }

    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    private struct Startup {
        public int Size;
        public string? Reserved, Desktop, Title;
        public uint X,Y,W,H,XChars,YChars,Fill,Flags;
        public ushort Show,ReservedSize;
        public nint ReservedPtr,Input,Output,Error;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Child { public nint Process,Thread; public uint ProcessId,ThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    private struct JobLimits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public nuint Minimum,Maximum;
        public uint ActiveProcessLimit;
        public nuint Affinity;
        public uint Priority,Scheduling;
        public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;
        public nuint ProcessMemory,JobMemory,PeakProcess,PeakJob;
    }
    [DllImport("kernel32")] static extern uint GetCurrentThreadId();
    [DllImport("user32")] static extern bool EnumDesktopWindows(nint desktop,Native.EnumWindowsProc callback,nint param);
    [DllImport("user32",SetLastError=true)] static extern nint GetThreadDesktop(uint id);
    [DllImport("user32",SetLastError=true)] static extern bool SetThreadDesktop(nint desktop);
    [DllImport("user32",SetLastError=true)] static extern bool CloseDesktop(nint desktop);
    [DllImport("user32",SetLastError=true)] static extern nint OpenInputDesktop(uint flags,bool inherit,uint access);
    [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern nint CreateDesktop(string name,nint device,nint mode,uint flags,uint access,nint attributes);
    [DllImport("user32",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(nint handle,int index,StringBuilder result,int length,out uint needed);
    [DllImport("kernel32",CharSet=CharSet.Unicode)] static extern nint CreateJobObject(nint attributes,string? name);
    [DllImport("kernel32")] static extern bool SetInformationJobObject(nint job,int type,ref JobLimits info,int length);
    [DllImport("kernel32")] static extern bool AssignProcessToJobObject(nint job,nint process);
    [DllImport("kernel32")] static extern bool TerminateProcess(nint process,uint exit);
    [DllImport("kernel32")] static extern uint ResumeThread(nint thread);
    [DllImport("kernel32",CharSet=CharSet.Unicode)] static extern bool CreateProcess(string image,StringBuilder command,
        nint processAttributes,nint threadAttributes,bool inherit,uint flags,nint environment,string directory,
        ref Startup startup,out Child child);
}
