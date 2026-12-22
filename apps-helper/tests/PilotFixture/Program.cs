// Disposable local smoke fixture. Refuses to show on the interactive desktop.
using System.Runtime.InteropServices;
using System.Text;

internal static class Program
{
    [DllImport("kernel32")] static extern uint GetCurrentThreadId();
    [DllImport("user32")] static extern nint GetThreadDesktop(uint id);
    [DllImport("user32", CharSet=CharSet.Unicode)]
    static extern bool GetUserObjectInformation(nint handle,int index,StringBuilder result,int length,out uint needed);

    [STAThread]
    static void Main()
    {
        var name=new StringBuilder(256);
        if(!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()),2,name,512,out _) ||
            !name.ToString().StartsWith("CovePilot-",StringComparison.Ordinal)) return;
        Application.EnableVisualStyles();
        using var form=new Form { Text="Pilot fixture", Width=410, Height=300 };
        var entry=new TextBox { Name="entry", AccessibleName="Sample", Top=14, Left=20, Width=250 };
        var press=new Button { Name="preview", Text="Preview", Top=55, Left=20, Width=110 };
        var save=new Button { Name="save", Text="Save", Top=100, Left=20 };
        var other=new Button { Name="other", Text="Other", Top=140, Left=20 };
        var receipt=new Label { Text="Pending", Top=180, Left=20, Width=300 };
        int count=0;
        press.Click+=(_,_)=>receipt.Text=$"Verified {++count} {entry.Text}";
        form.Controls.AddRange([entry,press,save,other,receipt]);
        using var stop=new System.Windows.Forms.Timer { Interval=60000, Enabled=true };
        stop.Tick+=(_,_)=>form.Close();
        Application.Run(form);
    }
}
