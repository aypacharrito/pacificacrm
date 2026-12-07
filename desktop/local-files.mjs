import fs from "node:fs";
import path from "node:path";

/* "Find my insurance license" on the owner's own PC. Read-only and local: Pacifica reads Bedrock's file index
 * (Bedrock → All my files: names plus text from PDFs and documents, private-looking files already left out) and,
 * when Bedrock isn't installed or hasn't indexed yet, walks the usual folders by file name for a few seconds.
 * The page only gets names, folders and an opaque id; opening goes through this module, never a raw path. */

const ROOT_NAMES = ["Desktop", "Documents", "Downloads", "Pictures"];
const SKIP_DIRS = /^(node_modules|\.git|\.cache|AppData|\$Recycle\.Bin|System Volume Information|__pycache__|\.venv|venv|dist|build)$/i;
const PRIVATE = /(password|passwd|secret|credential|private[ _-]?key|recovery|seed[ _-]?phrase|wallet|\.env$|\.pem$|\.key$|\.kdbx$|\.pfx$|id_rsa)/i;
const KINDS = {".pdf": "PDF", ".jpg": "Photo", ".jpeg": "Photo", ".png": "Image", ".heic": "Photo", ".webp": "Image", ".doc": "Document", ".docx": "Document",
  ".xls": "Spreadsheet", ".xlsx": "Spreadsheet", ".csv": "Spreadsheet", ".txt": "Text", ".rtf": "Document", ".ppt": "Slides", ".pptx": "Slides", ".zip": "Archive"};
const VARIANTS = {license: ["licence", "lic"], licence: ["license"], certificate: ["cert", "certif"], cert: ["certificate"], insurance: ["ins"],
  declaration: ["dec", "declarations"], declarations: ["dec page", "declaration"], policy: ["pol"], id: ["identification"], dmv: ["drivers license"]};

export function searchTerms(terms) {
  const clean = [...new Set((Array.isArray(terms) ? terms : String(terms || "").split(/\s+/))
    .map(term => String(term || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s.-]/gu, " ").replace(/\s+/g, " ").trim())
    .filter(term => term.length >= 2 && term.length <= 40 && !/^(my|the|a|an|on|in|of|for|and|file|files|find|pc|computer|laptop|document|documents)$/.test(term)))].slice(0, 8);
  return clean.map(term => [term, ...(VARIANTS[term] || [])]);
}

/** Scores one file. Each search word (or a variant) counts once: name matches count most, then text, then folder. */
export function scoreFile(row, groups) {
  const name = path.basename(row.path).toLowerCase(), folder = path.dirname(row.path).toLowerCase(), text = String(row.text || "").toLowerCase();
  let score = 0, matched = 0;
  for (const group of groups) {
    const hit = group.some(word => name.includes(word)) ? 6 : group.some(word => text.includes(word)) ? 3 : group.some(word => folder.includes(word)) ? 2 : 0;
    if (hit) { score += hit; matched++; }
  }
  // Any word can match (the AI already adds variants like licence or CDI); files matching more words rank higher.
  if (!groups.length || !matched || score < 3) return 0;
  const ext = path.extname(name);
  return score + (ext === ".pdf" ? 2 : KINDS[ext] ? 1 : 0) + matched * 2;
}

function snippet(text, groups) {
  const body = String(text || "").replace(/\s+/g, " ");
  if (!body) return "";
  const lower = body.toLowerCase();
  const at = Math.min(...groups.flat().map(word => lower.indexOf(word)).filter(index => index >= 0), Infinity);
  if (!Number.isFinite(at)) return "";
  const start = Math.max(0, at - 60);
  return (start ? "…" : "") + body.slice(start, start + 180).trim() + (start + 180 < body.length ? "…" : "");
}

export function bedrockIndexPath(env = process.env) {
  const configured = env.BEDROCK_DATA_DIR || env.FLINTLOAD_DATA_DIR;
  if (configured) return path.join(configured, "PC Map", "files.json");
  const local = env.LOCALAPPDATA || env.XDG_DATA_HOME;
  if (!local) return "";
  for (const name of ["Bedrock", "FlintLoad", "Mneme"]) {
    const file = path.join(local, name, "PC Map", "files.json");
    if (fs.existsSync(file)) return file;
  }
  return path.join(local, "Bedrock", "PC Map", "files.json");
}

export function defaultRoots(home) {
  if (!home) return [];
  const bases = [home, path.join(home, "OneDrive")];
  const seen = new Set(), roots = [];
  for (const base of bases) for (const name of ROOT_NAMES) {
    const folder = path.join(base, name);
    try { if (fs.statSync(folder).isDirectory() && !seen.has(folder.toLowerCase())) { seen.add(folder.toLowerCase()); roots.push(folder); } } catch { /* missing */ }
  }
  return roots;
}

async function walkByName(roots, groups, budgetMs, limit = 60000) {
  const deadline = Date.now() + budgetMs, found = [];
  const queue = roots.map(root => ({dir: root, depth: 0}));
  let visited = 0;
  while (queue.length && Date.now() < deadline && visited < limit) {
    const {dir, depth} = queue.shift();
    let handle;
    try { handle = await fs.promises.opendir(dir); } catch { continue; }
    try {
      for await (const entry of handle) {
        if (++visited >= limit || Date.now() >= deadline) break;
        if (entry.name.startsWith(".") || PRIVATE.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (depth < 7 && !SKIP_DIRS.test(entry.name)) queue.push({dir: full, depth: depth + 1}); continue; }
        if (!entry.isFile()) continue;
        const row = {path: full, text: ""};
        if (scoreFile(row, groups)) {
          try { const info = await fs.promises.stat(full); found.push({...row, size: info.size, modified: Math.floor(info.mtimeMs / 1000)}); } catch { /* vanished */ }
        }
      }
    } catch { /* unreadable folder */ }
  }
  return {rows: found, complete: !queue.length && visited < limit && Date.now() < deadline};
}

export function createLocalFiles({env = process.env, home = "", openPath, showItemInFolder, now = () => Date.now()} = {}) {
  const issued = new Map();
  let counter = 0;
  const issue = file => {
    const id = "f" + (++counter).toString(36) + Math.random().toString(36).slice(2, 8);
    issued.set(id, file);
    if (issued.size > 300) issued.delete(issued.keys().next().value);
    return id;
  };
  async function find(input) {
    const groups = searchTerms(input?.terms?.length ? input.terms : input?.query);
    if (!groups.length) return {ok: false, error: "Tell me what the file is called or what's in it.", results: []};
    let rows = [], source = "folders", indexedAt = 0, complete = true;
    const indexFile = bedrockIndexPath(env);
    try {
      if (indexFile && fs.existsSync(indexFile)) {
        const index = JSON.parse(await fs.promises.readFile(indexFile, "utf8"));
        if (Array.isArray(index.items) && index.items.length) {
          source = "bedrock"; indexedAt = Number(index.created) || 0;
          rows = index.items.filter(row => row && typeof row.path === "string" && row.group !== "App folders" && !PRIVATE.test(path.basename(row.path)));
        }
      }
    } catch { rows = []; source = "folders"; }
    // Bedrock's index can be a few hours old: a quick name walk also catches files saved since then.
    const fresh = source === "bedrock" ? Math.max(0, now() / 1000 - indexedAt) > 3600 : true;
    if (fresh) {
      const walked = await walkByName(defaultRoots(home), groups, source === "bedrock" ? 2500 : 6000);
      complete = walked.complete;
      const known = new Set(rows.map(row => row.path.toLowerCase()));
      rows = rows.concat(walked.rows.filter(row => !known.has(row.path.toLowerCase())));
    }
    const ranked = rows.map(row => ({row, score: scoreFile(row, groups)})).filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score || (b.row.modified || 0) - (a.row.modified || 0)).slice(0, 10);
    const seen = new Set();
    const results = ranked.filter(({row}) => { const key = (row.fp || row.path).toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
      .map(({row}) => ({id: issue(row.path), name: path.basename(row.path), folder: path.dirname(row.path), kind: KINDS[path.extname(row.path).toLowerCase()] || "File",
        size: Number(row.size) || 0, modified: Number(row.modified) || 0, cloud: row.cloud === true, snippet: snippet(row.text, groups)}));
    return {ok: true, source, indexedAt, complete, results};
  }
  async function open(id, reveal = false) {
    const file = typeof id === "string" ? issued.get(id) : undefined;
    if (!file || !fs.existsSync(file)) return {ok: false, error: "That file moved or was deleted. Search again."};
    if (reveal) { showItemInFolder(file); return {ok: true}; }
    const problem = await openPath(file);
    return problem ? {ok: false, error: "Windows couldn't open that file."} : {ok: true};
  }
  return {find, open};
}
