import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// The packaged app only holds the files listed in build.files. A desktop module
// missing from that list passes every test here but crashes the installed app on
// launch with ERR_MODULE_NOT_FOUND (0.2.38 shipped without bedrock-tools.mjs).
const desktop = path.resolve("desktop");
const pkg = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8"));
const listed = new Set(pkg.build.files);
const LOCAL = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)["'`]\.\/([^"'`]+)["'`]/g;

function localImports(file) {
  const text = readFileSync(path.join(desktop, file), "utf8");
  return [...text.matchAll(LOCAL)].map((m) => m[1]);
}

test("every module the packaged desktop app loads is in build.files", () => {
  const seen = new Set();
  const queue = ["main.mjs", ...pkg.build.files.filter((f) => /\.(mjs|cjs)$/.test(f))];
  const missing = [];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!listed.has(file)) missing.push(file);
    if (!existsSync(path.join(desktop, file))) { missing.push(`${file} (file does not exist)`); continue; }
    if (/\.(mjs|cjs|js)$/.test(file)) queue.push(...localImports(file));
  }
  assert.deepEqual(missing, [], `add these to desktop/package.json build.files: ${missing.join(", ")}`);
});
