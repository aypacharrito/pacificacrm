import fs from "node:fs";
import path from "node:path";
import {spawn as nodeSpawn} from "node:child_process";
import {randomUUID} from "node:crypto";

/* The "Your apps" Star: Cove uses one Windows app for one job, through pacifica-apps.exe (apps-helper/).
 *
 * - The helper reads an app's buttons and fields as text (no screenshots) and enforces the rules: one app per job,
 *   no password or card fields, never Pacifica itself, a limit on changes.
 * - It starts when a job starts and is closed when the job ends or David presses Stop, so nothing stays running.
 * - When a step needs David, the helper answers with an approval id. The question is asked here, by Pacifica's main
 *   process in a Windows dialog; the page and the model only ever see the outcome, so neither can approve for him. */

const PROTOCOL = "2025-11-25";
const CALL_TIMEOUT = 45_000;
const IDLE_MS = 10 * 60_000;
const MAX_LINE = 8 * 1024 * 1024;
const STOPPED = "David pressed Stop.";

export function locateAppsHelper({packaged, resourcesPath, dir, platform = process.platform, exists = fs.existsSync}) {
  if (platform !== "win32") return "";
  const file = packaged ? path.join(resourcesPath, "pacifica-apps.exe") : path.join(dir, "vendor", "pacifica-apps.exe");
  return exists(file) ? file : "";
}

/** Apps David chose not to be asked about again: names only. */
export function createAllowedApps(file) {
  const read = () => { try { const value = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(value) ? value.filter(name => typeof name === "string") : []; } catch { return []; } };
  return {
    has: name => read().includes(name),
    add: name => {
      const all = [...new Set([...read(), name])].slice(-50);
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file + ".tmp", JSON.stringify(all), {mode: 0o600});
      fs.renameSync(file + ".tmp", file);
    },
  };
}

/** The Windows dialog for an approval. `always` is offered for an app, never for something that commits. */
export function approvalDialog({kind, app, action}) {
  return kind === "app"
    ? {type: "question", title: "Cove", message: `Let Cove use ${app}?`, detail: `Cove will read ${app} and work in it for this request only. It asks again before anything is saved, sent, paid or deleted. Press Ctrl+Alt+Backspace to stop it at any time.`,
      buttons: ["Allow", "Don’t allow"], defaultId: 1, cancelId: 1, noLink: true, checkboxLabel: `Don’t ask again for ${app}`}
    : {type: "warning", title: "Cove", message: `${action} in ${app}?`, detail: "This may save, send, submit, pay or delete something. Check the app first.",
      buttons: ["Yes, do it", "No, stop here"], defaultId: 1, cancelId: 1, noLink: true};
}

export function createAppControl({locate, ask, allowed, spawn = nodeSpawn, onJob = () => {}, timeoutMs = CALL_TIMEOUT, idleMs = IDLE_MS}) {
  let child = null, starting = null, buffer = "", nextId = 1, tools = [], idle = null, job = "", queue = Promise.resolve(), run = 0;
  const pending = new Map();

  function setJob(name) { if (name !== job) { job = name; onJob(job); } }

  /** Ends the job at once: closing the helper is what stops Cove, even in the middle of a step. */
  function stop(reason = STOPPED) {
    run++;
    clearTimeout(idle);
    const old = child;
    child = null; starting = null; buffer = "";
    if (old) { try { old.kill(); } catch { /* already gone */ } }
    for (const {reject, timer} of pending.values()) { clearTimeout(timer); reject(Error(reason)); }
    pending.clear();
    setJob("");
  }

  function receive(from, chunk) {
    if (from !== child) return;
    buffer += chunk;
    if (buffer.length > MAX_LINE) { stop("The app helper sent an oversized reply."); return; }
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      let message; try { message = JSON.parse(line); } catch { continue; }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id); clearTimeout(waiter.timer);
      if (message.error) waiter.reject(Error(String(message.error.message || "The app helper refused that."))); else waiter.resolve(message.result);
    }
  }

  function request(method, params = {}) {
    if (!child) return Promise.reject(Error("The app helper isn’t running."));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      // A helper that doesn't answer may be stuck inside the app: close it rather than act on an unknown state.
      const timer = setTimeout(() => stop("The app didn’t answer in time, so Cove stopped."), timeoutMs);
      pending.set(id, {resolve, reject, timer});
      child.stdin.write(JSON.stringify({jsonrpc: "2.0", id, method, params}) + "\n");
    });
  }

  function start() {
    if (child && !starting) return Promise.resolve();
    if (starting) return starting;
    const exe = locate();
    if (!exe) return Promise.reject(Error("Update the Pacifica Windows app to let Cove use your other apps."));
    const mine = spawn(exe, ["serve", "--host", "--client", "cove"], {windowsHide: true, stdio: ["pipe", "pipe", "ignore"]});
    child = mine; buffer = "";
    mine.stdout.setEncoding("utf8");
    mine.stdout.on("data", chunk => receive(mine, chunk));
    mine.stdin.on("error", () => {});
    const lost = () => { if (child === mine) stop("The app helper closed."); };
    mine.on("error", lost); mine.on("exit", lost);
    starting = (async () => {
      await request("initialize", {protocolVersion: PROTOCOL, capabilities: {}, clientInfo: {name: "pacifica", version: "1"}});
      tools = (await request("tools/list")).tools;
      starting = null;
    })();
    return starting;
  }

  function touch() { clearTimeout(idle); idle = setTimeout(() => stop("The job sat idle, so Cove let go of the app."), idleMs); idle.unref?.(); }

  async function answer(needs) {
    if (needs.kind === "app" && allowed.has(needs.app)) return true;
    const reply = await ask(needs);
    if (reply.allow && reply.always && needs.kind === "app") allowed.add(needs.app);
    return reply.allow === true;
  }

  async function perform(name, args, mine) {
    if (mine !== run) throw Error(STOPPED);
    await start();
    touch();
    // The operation id stays the same after an approval, so a step can't happen twice.
    const needsId = tools.find(tool => tool.name === name)?.inputSchema?.required?.includes("operation");
    const params = {name, arguments: needsId ? {...args, operation: randomUUID()} : args};
    let result = await request("tools/call", params);
    const needs = result?.structuredContent?.needsApproval;
    if (needs) {
      clearTimeout(idle);
      const yes = await answer(needs);
      if (mine !== run) throw Error(STOPPED);
      touch();
      if (!yes) return {isError: true, structuredContent: {declined: `${needs.action} (${needs.app})`, error: "David said no. That step was not done."}};
      result = await request("tools/call", {...params, _meta: {"pacifica/approval": needs.id}});
    }
    if (!result.isError && name === "use_app") setJob(result.structuredContent.app);
    if (!result.isError && name === "finish_job") setJob("");
    return {isError: result.isError === true, structuredContent: result.structuredContent};
  }

  return {
    status: () => ({available: Boolean(locate()), app: job}),
    tools: async () => { await start(); touch(); return tools; },
    /** One step at a time. Steps waiting when David presses Stop are dropped with it. */
    call: (name, args = {}) => {
      const mine = run;
      const {operation: _operation, ...rest} = args && typeof args === "object" && !Array.isArray(args) ? args : {};
      const next = queue.then(() => perform(String(name), rest, mine));
      queue = next.catch(() => {});
      return next;
    },
    stop,
  };
}
