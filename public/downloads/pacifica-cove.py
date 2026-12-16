"""Pacifica's Windows companion. Publishes Archon activity to the owner's private Cove feed."""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


ENDPOINT = "https://pacificacrm.com/api/integrations/archon"
STATES = {"queued", "running", "needs_review", "succeeded", "failed", "cancelled"}


def collect(directory):
    """Read the two existing Archon stores. Never export job inputs, results, or credentials."""
    report = {"events": [], "jobs": [], "sources": {"events": False, "jobs": False}}
    try:
        events = json.loads((directory / "phone-activity.json").read_text(encoding="utf-8"))
        if isinstance(events, list):
            for item in events[:28]:
                if not isinstance(item, dict) or not isinstance(item.get("id"), int):
                    continue
                kind = str(item.get("kind", "update"))
                report["events"].append({
                    "id": str(item["id"]), "title": str(item.get("title") or "Archon update")[:120],
                    "detail": str(item.get("body") or "")[:180],
                    "at": int(float(item["at"]) * 1000),
                    "state": kind if re.fullmatch("[a-z_]{1,24}", kind) else "update",
                })
            report["sources"]["events"] = True
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        report["events"] = []
    try:
        uri = (directory / "task-queue.sqlite3").resolve().as_uri() + "?mode=ro"
        con = sqlite3.connect(uri, uri=True, timeout=2)
        try:
            rows = con.execute("SELECT id, tool, state, updated FROM jobs ORDER BY updated DESC, id LIMIT 28")
            report["jobs"] = [
                {"id": str(key), "title": str(tool)[:120], "detail": "", "at": int(updated * 1000), "state": state}
                for key, tool, state, updated in rows if state in STATES
            ]
            report["sources"]["jobs"] = True
        finally:
            con.close()
    except (sqlite3.Error, OSError, ValueError, TypeError, OverflowError):
        report["jobs"] = []
    fathom = fathom_progress()
    if fathom:
        report["jobs"] = [fathom, *report["jobs"][:27]]
    return report


def fathom_progress():
    """Fathom's reading progress as counts only. Source titles, notes and text stay on this PC."""
    ledger = Path(os.environ.get("FATHOM_DATA") or Path.home() / "Documents" / "ChatGPT" / "pacifica" / "fathom" / "data") / "ledger.jsonl"
    try:
        rows = [json.loads(line) for line in ledger.read_text(encoding="utf-8").splitlines() if line.strip()]
        full = sum(bool(r["full_read"]) for r in rows)
        chunks, read = sum(int(r["chunks"]) for r in rows), sum(int(r["chunks_read"]) for r in rows)
        state = "succeeded" if rows and full == len(rows) else "running" if read else "queued"
        return {"id": "fathom-reading", "title": "Fathom reading", "state": state, "at": int(ledger.stat().st_mtime * 1000),
                "detail": f"{full} of {len(rows)} sources fully read, {read} of {chunks} chunks"}
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        return None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def post(token, body):
    request = Request(ENDPOINT, data=json.dumps(body, ensure_ascii=False).encode(), headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json",
    })
    with build_opener(NoRedirect).open(request, timeout=15) as response:
        return json.loads(response.read(4096))


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]


def windows_secret(data, protect):
    buf = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    target = Blob()
    crypto = ctypes.windll.crypt32
    transform = crypto.CryptProtectData if protect else crypto.CryptUnprotectData
    if not transform(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(target.data, target.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.cast(target.data, ctypes.c_void_p))


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        name = Path(handle.name)
        try:
            handle.write(data)
        except BaseException:
            handle.close()
            name.unlink(missing_ok=True)
            raise
    try:
        os.replace(name, path)
    finally:
        name.unlink(missing_ok=True)


def state_dir():
    return Path(os.environ["LOCALAPPDATA"]) / "Pacifica" / "Cove"


def login_item(command=None):
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
        if command:
            winreg.SetValueEx(key, "Pacifica Cove activity", 0, winreg.REG_SZ, subprocess.list2cmdline(command))
        else:
            try:
                winreg.DeleteValue(key, "Pacifica Cove activity")
            except FileNotFoundError:
                pass


def pair(code):
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", code):
        raise ValueError("Use the current code from Cove in Pacifica.")
    devices = state_dir()
    script = devices / "pacifica-cove.py"
    if Path(__file__).resolve() != script.resolve():
        atomic_write(script, Path(__file__).read_bytes())
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    if not pythonw.is_file():
        raise RuntimeError("Windows Python with pythonw.exe is required.")
    # Stage a recoverable local grant before activating it remotely.
    candidate = devices / "connection.pending"
    code_hash = hashlib.sha256(code.encode("ascii")).hexdigest()
    try:
        pending = json.loads(windows_secret(candidate.read_bytes(), False))
    except (OSError, ValueError):
        pending = {}
    token = pending["token"] if pending.get("code") == code_hash else secrets.token_urlsafe(32)
    atomic_write(candidate, windows_secret(json.dumps({"code": code_hash, "token": token}).encode(), True))
    reply = post(code, {"action": "pair", "deviceHash": hashlib.sha256(token.encode("ascii")).hexdigest()})
    if reply.get("paired") is not True:
        raise RuntimeError("Pacifica did not accept the connection.")
    atomic_write(devices / "connection.bin", windows_secret(token.encode("ascii"), True))
    command = [str(pythonw), "-I", "-B", str(script), "--sync"]
    login_item(command)
    subprocess.Popen(command, close_fds=True, creationflags=subprocess.CREATE_NO_WINDOW,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    candidate.unlink(missing_ok=True)


def sync():
    import msvcrt
    directory = state_dir()
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / "sync.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return
        source = Path(os.environ["LOCALAPPDATA"]) / "ForgeMind"
        path = directory / "connection.bin"
        last, sent, active_grant = None, 0, None
        counter = directory / "sequence"
        while path.is_file():
            grant = path.read_bytes()
            token = windows_secret(grant, False).decode("ascii")
            if active_grant != grant:
                last, active_grant = None, grant
            report = collect(source)
            if report != last or time.monotonic() - sent >= 300:
                try:
                    previous = int(counter.read_text("ascii")) if counter.exists() else 0
                    seq = max(previous + 1, time.time_ns() // 1_000_000)
                    atomic_write(counter, str(seq).encode("ascii"))
                    post(token, {"action": "publish", "sequence": seq, **report})
                    sent, last = time.monotonic(), report
                except HTTPError as exc:
                    if exc.code == 401 and path.is_file() and path.read_bytes() == grant:
                        # A simultaneous re-pair may have already installed its new grant.
                        # Keep local setup intact; a revoked grant cannot publish.
                        return
                except (OSError, URLError, ValueError):
                    pass
            time.sleep(30)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sync", action="store_true")
    parser.add_argument("--pair-stdin", action="store_true")
    parser.add_argument("--disconnect", action="store_true")
    args = parser.parse_args()
    if os.name != "nt":
        parser.error("Use the Windows computer where Archon saves its activity.")
    if args.sync:
        sync()
    elif args.disconnect:
        (state_dir() / "connection.bin").unlink(missing_ok=True)
        (state_dir() / "connection.pending").unlink(missing_ok=True)
        login_item()
    elif args.pair_stdin:
        pair(sys.stdin.readline(100).strip())
    else:
        from tkinter import Tk, simpledialog, messagebox
        window = Tk()
        window.withdraw()
        code = simpledialog.askstring("Connect to Cove",
            "Paste the code from your private Archon page in Pacifica. This shares recent Archon activity and task statuses and starts at Windows sign-in.",
            parent=window, show="*")
        if code:
            try:
                pair(code.strip())
                messagebox.showinfo("Cove", "Connected. Activity will appear inside Pacifica.", parent=window)
            except (OSError, RuntimeError, ValueError):
                messagebox.showerror("Cove", "Could not connect. Check the network and use a fresh code from Pacifica.", parent=window)
        window.destroy()


if __name__ == "__main__":
    main()
