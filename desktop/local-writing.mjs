import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFile} from "node:child_process";

const gib = 1024 ** 3;
const models = [
  ["Qwen3.5-4B-Q4_K_M.gguf", "Qwen3.5 4B"],
  ["Qwen3.5-9B-Q4_K_M.gguf", "Qwen3.5 9B"],
];
export const maxDraftLength = 1000;

function regularFile(file) {
  try { const stat = fs.statSync(file); return stat.isFile() ? stat : null; }
  catch { return null; }
}

export function localWritingDevice({home = os.homedir(), env = process.env, free = os.freemem()} = {}) {
  const local = path.join(home, "AppData", "Local");
  const runtimes = [env.PACIFICA_MODEL_PYTHON, path.join(local, "Bedrock/AI/Scripts/python.exe"),
    path.join(home, ".bedrock/ai/Scripts/python.exe"), path.join(local, "Programs/Jarvis/runtime/Scripts/python.exe")];
  const python = runtimes.find(file => file && path.isAbsolute(file) && regularFile(file));
  if (!python) return null;
  const directories = [path.join(local,"Bedrock/Models"), path.join(home,".bedrock/models"),
    path.join(local,"ForgeMind/models"), path.join(home,"Downloads")];
  for (const [name, label] of models) {
    const paths = env.PACIFICA_MODEL_PATH ? [env.PACIFICA_MODEL_PATH] : directories.map(dir => path.join(dir,name));
    for (const file of paths) {
      if (!path.isAbsolute(file) || path.basename(file).toLowerCase() !== name.toLowerCase()) continue;
      const stat = regularFile(file);
      if (stat && stat.size >= gib && free >= stat.size + 1.25 * gib) return {python, file, label};
    }
  }
  return null;
}

export function proofreadOnDevice(device, worker, draft, signal) {
  if (!device || typeof draft?.text !== "string" || !draft.text.trim() || draft.text.length > maxDraftLength)
    throw new Error("Local proofreading supports drafts up to 1,000 characters on a configured computer.");
  const language = ["en", "es", "fr", "pt"].includes(draft.language) ? draft.language : "auto";
  return runLocalText(device, worker, {text:draft.text, language}, signal);
}

export function summarizeOnDevice(device, worker, text, signal) {
  if (!device || typeof text !== "string" || !text.trim() || text.length > 2400)
    throw new Error("Use up to 2,400 characters from a source on a computer with a configured local model.");
  return runLocalText(device, worker, {task:"research", text}, signal);
}

function runLocalText(device, worker, request, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(device.python, ["-I","-B","-X","utf8",worker], {
      windowsHide:true, timeout:90000, maxBuffer:128*1024, signal, encoding:"utf8",
      env:Object.fromEntries(["SystemRoot","WINDIR","PATH","TEMP","TMP","USERPROFILE","LOCALAPPDATA"].map(k=>[k,process.env[k]]).filter(([,v])=>v)),
    }, (error, stdout) => {
      if (error) return reject(new Error(request.task === "research" ? "The local model could not finish the source note." : "Local proofreading could not finish. Your draft was kept."));
      try {
        const result = JSON.parse(stdout);
        if (typeof result.text !== "string" || !result.text.trim() || result.text.length > 1600)
          throw new Error();
        if (request.task === "research") {
          if (typeof result.quote !== "string" || !result.quote.trim() || !request.text.includes(result.quote)) throw new Error();
          resolve({text:result.text, quote:result.quote, model:device.label});
        } else resolve({text:result.text, model:device.label});
      } catch { reject(new Error("The local model returned no usable result.")); }
    });
    child.stdin.on("error", () => {}); // The child may exit before accepting input.
    child.stdin.end(JSON.stringify({model:device.file, ...request}));
  });
}
