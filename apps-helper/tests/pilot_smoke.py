"""Windows-only end-to-end check. Uses only a disposable PilotFixture and synthetic data.

Exit 0: passed. Exit 1: failed. Exit 2: inconclusive, because focus moved elsewhere or could not be read. Rerun it.
"""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import threading
import time
from ctypes import wintypes as w

root = Path(__file__).resolve().parents[1]
app = root / "tests/PilotFixture/bin/Release/net8.0-windows/PilotFixture.exe"
helper = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "src/App/bin/Release/net8.0-windows/win-x64/pacifica-apps.exe"
profile = Path(os.environ["LOCALAPPDATA"]) / "Cove/Pilot/profiles" / (hashlib.sha256(str(app).upper().encode()).hexdigest().upper()+".json")
assert app.is_file() and helper.is_file()
args = [str(helper), "pilot", "--exe", str(app)]
flags = subprocess.CREATE_NO_WINDOW
controls = [
    dict(Tool="click", Role="button", Name="Preview", AutomationId="preview"),
    dict(Tool="set_value", Role="edit", Name="Sample", AutomationId="entry"),
]
def fingerprint(folder):
    ends = (".exe", ".dll", ".config", ".deps.json", ".runtimeconfig.json")
    lines = sorted(f.relative_to(folder).as_posix().upper()+"|"+hashlib.sha256(f.read_bytes()).hexdigest().upper()
        for f in folder.rglob("*") if f.is_file() and f.name.lower().endswith(ends))
    return hashlib.sha256("\n".join(lines).encode()).hexdigest().upper()
profile_data = dict(Image=str(app), Fingerprint=fingerprint(app.parent), Disposable=True, Controls=controls)
user32 = ctypes.WinDLL("user32")
user32.GetForegroundWindow.restype = w.HWND
user32.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
user32.IsWindow.argtypes = [w.HWND]
kernel32=ctypes.WinDLL("kernel32")
kernel32.OpenProcess.restype=w.HANDLE
kernel32.CloseHandle.argtypes=[w.HANDLE]
kernel32.WaitForSingleObject.argtypes=[w.HANDLE,w.DWORD]
class GuiInfo(ctypes.Structure):
    _fields_ = [("size",w.DWORD), ("flags",w.DWORD)] + [(s,w.HWND) for s in ("active","focus","capture","menu","move","caret")] + [("rect",w.RECT)]

def focus():
    data=GuiInfo()
    data.size=ctypes.sizeof(data)
    if not user32.GetGUIThreadInfo(0,ctypes.byref(data)):
        return (user32.GetForegroundWindow(), None)
    return (user32.GetForegroundWindow(), data.focus)

def owner(h):
    pid=w.DWORD()
    if h:
        user32.GetWindowThreadProcessId(h,ctypes.byref(pid))
    return pid.value

def run(*extra):
    return subprocess.run([*args,*extra], capture_output=True, text=True, timeout=20, creationflags=flags)

def check():
    assert not profile.exists(), "Refusing to replace a profile."
    assert "profile_required" in run("--check").stderr
    assert "invalid_target" in run("--act","--act").stderr
    profile.parent.mkdir(parents=True,exist_ok=True)
    with profile.open("x", encoding="utf8") as file:
        json.dump(profile_data,file)
    try:
        result=run("--act","--check")
        assert result.returncode==0 and not json.loads(result.stdout)["launched"], result.stderr
        added=app.parent/"pilot-smoke-added.dll"
        with added.open("xb") as file:
            file.write(b"synthetic")
        try:
            assert "app_changed" in run("--act").stderr
        finally:
            added.unlink()
        exercise()
    finally:
        if profile.exists() and json.loads(profile.read_text())==profile_data:
            profile.unlink()

def exercise():
    done=threading.Event()
    first=focus()
    samples=[]
    def monitor():
        while not done.wait(.005):
            now=focus()
            samples.append((*now,*map(owner,now)))
    watcher=threading.Thread(target=monitor,daemon=True)
    watcher.start()
    proc=subprocess.Popen([*args,"--act"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, creationflags=flags, text=True,encoding="utf8")
    lines=queue.Queue()
    def reader():
        for line in proc.stdout:
            lines.put(line)
        lines.put(None)
    threading.Thread(target=reader,daemon=True).start()
    ident=0
    def rpc(method,**params):
        nonlocal ident
        ident+=1
        proc.stdin.write(json.dumps(dict(jsonrpc="2.0",id=ident,method=method,params=params))+"\n")
        proc.stdin.flush()
        line=lines.get(timeout=15)
        assert line, proc.stderr.read()
        response=json.loads(line)
        assert response["id"]==ident and "result" in response, response
        return response["result"]
    def call(name,error=None,**arguments):
        result=rpc("tools/call",name=name,arguments=arguments)
        data=result["structuredContent"]
        assert data.get("code")==error and bool(result.get("isError"))==bool(error), data
        return data
    try:
        server=rpc("initialize",protocolVersion="2025-06-18")["serverInfo"]
        assert {t["name"] for t in rpc("tools/list")["tools"]}=={"list_windows","snapshot","find","read_text","click","set_value"}
        windows=call("list_windows")["windows"]
        assert len(windows)==1 and windows[0]["mode"]=="isolated", windows
        window=windows[0]["window_id"]
        hwnd=int(window,16)
        pid=windows[0]["disposable_pid"]
        process=kernel32.OpenProcess(0x100000,False,pid)
        assert process and kernel32.WaitForSingleObject(process,0)==258
        call("snapshot","not_found",window_id="0x0")
        def snap():
            return call("snapshot",window_id=window)
        def number(s,label):
            match=re.search(r'\[(\d+)\] \w+ "'+label+r'"',s["text"])
            assert match,s
            return int(match.group(1))
        s=snap()
        assert len(s["allowed"])==2,s
        for label,code in [("Other","forbidden"),("Save","needs_approval")]:
            call("click",code,window_id=window,element=number(s,label),operation="blocked-"+label)
        call("set_value",window_id=window,element=number(s,"Sample"),operation="edit1",text="quiet test")
        call("click","stale_element",window_id=window,element=number(s,"Preview"),operation="stale")
        for index in range(1,6):
            s=snap()
            assert "quiet test" in s["text"],s
            op=dict(window_id=window,element=number(s,"Preview"),operation="test"+str(index))
            call("click",**op)
            assert call("click",**op)["replayed"]
            for retry in range(20):
                s=snap()
                if f"Verified {index} quiet test" in s["text"]:
                    break
                time.sleep(.05)
            else:
                raise AssertionError(s)
        proc.stdin.close()
        assert proc.wait(timeout=8)==0
        assert kernel32.WaitForSingleObject(process,3000)==0, "fixture remains"
        kernel32.CloseHandle(process)
        done.set()
        watcher.join()
        assert samples
        target_foreground=sum(hwnd in s[:2] or pid in s[2:] for s in samples)
        assert not target_foreground, "The fixture took the foreground or focus."
        observable=all(first)
        same_foreground=all(s[0]==first[0] for s in samples)
        same_focus=all(s[1]==first[1] for s in samples)
        print(json.dumps(dict(version=server["version"],edits=1,clicks=5,deduplicated=5,
            blocked_controls=2,stale_rejected=True,cross_window_rejected=True,closed=True,
            foreground_samples=len(samples),fixture_foreground_samples=target_foreground,
            input_observable=observable,unchanged_foreground=same_foreground,
            unchanged_focus=same_focus)))
        if not (observable and same_foreground and same_focus):
            print("INCONCLUSIVE: focus moved to another program or could not be read. This is not a pass. Rerun it.",file=sys.stderr)
            sys.exit(2)
    finally:
        done.set()
        if proc.poll() is None:
            proc.kill()
            proc.wait()

if __name__=="__main__":
    check()
