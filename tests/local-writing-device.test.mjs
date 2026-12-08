import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {localWritingDevice} from "../desktop/local-writing.mjs";

const gib = 1024 ** 3;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "pacifica-models-"));
const local = path.join(home, "AppData", "Local");
fs.mkdirSync(path.join(local, "Programs/Jarvis/runtime/Scripts"), {recursive: true});
fs.writeFileSync(path.join(local, "Programs/Jarvis/runtime/Scripts/python.exe"), "");
fs.mkdirSync(path.join(local, "ForgeMind/models"), {recursive: true});
fs.mkdirSync(path.join(home, "Downloads"), {recursive: true});
fs.writeFileSync(path.join(local, "ForgeMind/models/Qwen3.5-9B-Q4_K_M.gguf"), "x".repeat(10));
fs.writeFileSync(path.join(home, "Downloads/Qwen3.5-4B-Q4_K_M.gguf"), "x".repeat(10));
const pick = values => localWritingDevice({home, env: {}, minSize: 1, ...values})?.label;

test("prefers the 9B model when the PC can hold it", () => {
  assert.equal(pick({free: 16 * gib, gpu: 0}), "Qwen3.5 9B");
});

test("a GPU with room runs the 9B even when free RAM is low", () => {
  assert.equal(pick({free: 0, gpu: 8 * gib}), "Qwen3.5 9B");
});

test("no model is chosen when neither RAM nor GPU has room", () => {
  assert.equal(pick({free: 0, gpu: 0}), undefined);
});
