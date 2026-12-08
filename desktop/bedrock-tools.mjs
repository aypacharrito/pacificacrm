import fs from "node:fs";
import path from "node:path";
import {spawn as nodeSpawn} from "node:child_process";
import {randomUUID} from "node:crypto";

/* Pacifica ↔ Bedrock tools. Bedrock runs on this PC and serves its skills' tools over MCP (JSON-RPC on stdio).
 * This module starts Bedrock's own Python with `-m bedrock_app.agent`, authenticates with the owner's Bedrock grant
 * (stored encrypted with Windows DPAPI through Electron safeStorage, never in the page), lists tools and calls them.
 *
 * - One child process, reused; requests are matched by id, each with a deadline; the process is restarted on exit.
 * - Changes are retry-safe: a tool that needs an operation ID gets one here and keeps it across the single retry.
 * - The page only sees tool definitions and results. It never sees the token, Bedrock's paths or the process. */

const TOKEN = /^flt_[0-9a-f]{32}\.[A-Za-z0-9_-]{40,60}$/;
const PROTOCOL = "2025-11-25";
const CALL_TIMEOUT = 60_000;
const IDLE_MS = 5 * 60_000;
const MAX_LINE = 32 * 1024 * 1024;

/** Newest installed Bedrock engine with the tools package: {python, app} or null. */
export function locateBedrock(env = process.env, exists = fs.existsSync, list = dir => fs.readdirSync(dir)) {
  const configured = env.BEDROCK_ENGINE_DIR;
  const roots = configured ? [configured] : env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, "Programs", "Bedrock")] : [];
  const candidates = [];
  for (const root of roots) {
    candidates.push(root);
    try {
      const versions = path.join(root, "versions");
      for (const name of list(versions)) if (/^\d+\.\d+\.\d+$/.test(name)) candidates.push(path.join(versions, name));
    } catch { /* no versions folder */ }
  }
  const score = dir => (path.basename(dir).match(/^(\d+)\.(\d+)\.(\d+)$/) || [0, -1, 0, 0]).slice(1).map(Number);
  candidates.sort((a, b) => { const x = score(a), y = score(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
  for (const dir of candidates) {
    const python = path.join(dir, "runtime", "python.exe");
    const app = path.join(dir, "app");
    if (exists(python) && exists(path.join(app, "bedrock_app", "tools", "core.py"))) return {python, app};
  }
  return null;
}

export function bedrockDataDir(env = process.env, exists = fs.existsSync) {
  if (env.BEDROCK_DATA_DIR) return env.BEDROCK_DATA_DIR;
  const local = env.LOCALAPPDATA || env.XDG_DATA_HOME;
  if (!local) return "";
  for (const name of ["Bedrock", "FlintLoad", "Mneme"]) {
    const dir = path.join(local, name);
    if (exists(path.join(dir, "projects.json"))) return dir;
  }
  return "";
}

function needsOperation(tool) {
  return Array.isArray(tool?.inputSchema?.required) && tool.inputSchema.required.includes("operation");
}

export function createBedrockTools({file, crypto, env = process.env, spawn = nodeSpawn, locate = locateBedrock,
  dataDir = bedrockDataDir, timeoutMs = CALL_TIMEOUT, idleMs = IDLE_MS} = {}) {
  let child = null, buffer = "", nextId = 1, tools = null, idleTimer = null, starting = null;
  const pending = new Map();

  const readToken = () => {
    try {
      if (!file || !fs.existsSync(file) || !crypto?.available()) return "";
      const token = crypto.decrypt(fs.readFileSync(file));
      return TOKEN.test(token) ? token : "";
    } catch { return ""; }
  };

  function stop(reason = "Bedrock closed.") {
    clearTimeout(idleTimer);
    if (child) { try { child.kill(); } catch { /* already gone */ } }
    child = null; tools = null; starting = null; buffer = "";
    for (const {reject, timer} of pending.values()) { clearTimeout(timer); reject(new Error(reason)); }
    pending.clear();
  }

  function receive(chunk) {
    buffer += chunk;
    if (buffer.length > MAX_LINE) { stop("Bedrock sent an oversized reply."); return; }
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      let message; try { message = JSON.parse(line); } catch { continue; }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id); clearTimeout(waiter.timer);
      if (message.error) waiter.reject(Object.assign(new Error(String(message.error.message || "Bedrock refused the request.")), {code: message.error.code}));
      else waiter.resolve(message.result);
    }
  }

  function request(method, params = {}, wait = timeoutMs) {
    if (!child) return Promise.reject(new Error("Bedrock is not running."));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(Object.assign(new Error("Bedrock took too long to answer."), {timeout: true})); }, wait);
      pending.set(id, {resolve, reject, timer});
      child.stdin.write(JSON.stringify({jsonrpc: "2.0", id, method, params}) + "\n");
    });
  }

  function touch() { clearTimeout(idleTimer); if (idleMs > 0) { idleTimer = setTimeout(() => stop("Bedrock went idle."), idleMs); idleTimer.unref?.(); } }

  async function start() {
    if (child) { touch(); return; }
    if (starting) return starting;
    starting = (async () => {
      const token = readToken();
      if (!token) throw Object.assign(new Error("Connect Bedrock first: paste a Bedrock access token for Pacifica."), {code: "not_connected"});
      const engine = locate(env);
      if (!engine) throw Object.assign(new Error("Bedrock 0.16 or newer isn't installed on this PC."), {code: "not_installed"});
      const data = dataDir(env);
      if (!data) throw Object.assign(new Error("Open Bedrock once so it can create its workspace."), {code: "no_workspace"});
      const proc = spawn(engine.python, ["-B", "-m", "bedrock_app.agent", "--data", data], {
        cwd: engine.app, windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
        env: {...env, BEDROCK_GRANT: token, PYTHONPATH: engine.app, PYTHONIOENCODING: "utf-8"}});
      child = proc;
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", receive);
      proc.on("exit", () => { if (child === proc) stop("Bedrock stopped."); });
      proc.on("error", () => { if (child === proc) stop("Bedrock could not start."); });
      await request("initialize", {protocolVersion: PROTOCOL, capabilities: {}, clientInfo: {name: "pacifica", version: "1"}}, 20_000);
      child?.stdin.write(JSON.stringify({jsonrpc: "2.0", method: "notifications/initialized"}) + "\n");
      touch();
    })();
    try { await starting; } catch (error) { stop(); throw error; } finally { starting = null; }
  }

  async function list() {
    await start();
    if (!tools) tools = (await request("tools/list")).tools || [];
    return tools;
  }

  async function call(name, args = {}) {
    if (typeof name !== "string" || !/^[a-z_]{3,64}$/.test(name) || !args || typeof args !== "object" || Array.isArray(args))
      return {isError: true, structuredContent: {error: {code: "invalid_arguments", message: "Unknown tool or arguments."}}};
    const known = (await list()).find(tool => tool.name === name);
    if (!known) return {isError: true, structuredContent: {error: {code: "not_found", message: `Bedrock has no tool named ${name} for this grant.`}}};
    const payload = {...args};
    if (needsOperation(known) && !payload.operation) payload.operation = randomUUID();
    for (let attempt = 0; ; attempt++) {
      try {
        await start();
        touch();
        return await request("tools/call", {name, arguments: payload});
      } catch (error) {
        // One retry after a crash or timeout. Safe for changes too: the same operation ID replays the first result.
        if (attempt >= 1 || error.code === "not_connected" || error.code === "not_installed" || error.code === "no_workspace") throw error;
        stop("Restarting Bedrock.");
      }
    }
  }

  async function connect(token) {
    if (typeof token !== "string" || !TOKEN.test(token.trim())) throw new Error("That isn't a Bedrock access token. In Bedrock, open Skills → Grant access and copy the token.");
    if (!crypto?.available()) throw new Error("Windows can't encrypt the token on this account.");
    stop("Reconnecting.");
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, crypto.encrypt(token.trim()));
    try { return {ok: true, tools: (await list()).length}; }
    catch (error) { fs.rmSync(file, {force: true}); stop(); throw error; }
  }

  function disconnect() { stop("Disconnected."); fs.rmSync(file, {force: true}); return {ok: true}; }

  async function status() {
    const installed = Boolean(locate(env));
    const connected = Boolean(readToken());
    return {installed, connected, running: Boolean(child)};
  }

  return {status, connect, disconnect, list, call, stop};
}
