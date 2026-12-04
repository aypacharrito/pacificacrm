import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {bedrockSetupToRun} from "../desktop/bedrock-setup.mjs";

const env = {LOCALAPPDATA: "C:\\Users\\dad\\AppData\\Local"};
const base = {platform: "win32", env, resourcesPath: "C:\\Pacifica\\resources", userData: "C:\\Users\\dad\\AppData\\Roaming\\Pacifica"};
const setup = path.join(base.resourcesPath, "Get-Bedrock.exe");
const installed = path.join(env.LOCALAPPDATA, "Programs", "Bedrock", "Bedrock.exe");
const marker = path.join(base.userData, "bedrock-offered");
const only = (...files) => file => files.includes(file);

test("offers the bundled Bedrock setup on a Windows PC without Bedrock", () => {
  assert.equal(bedrockSetupToRun({...base, exists: only(setup)}), setup);
});

test("does not offer Bedrock when it is installed, already offered, missing, or off Windows", () => {
  assert.equal(bedrockSetupToRun({...base, exists: only(setup, installed)}), null);
  assert.equal(bedrockSetupToRun({...base, exists: only(setup, marker)}), null);
  assert.equal(bedrockSetupToRun({...base, exists: only()}), null);
  assert.equal(bedrockSetupToRun({...base, platform: "darwin", exists: only(setup)}), null);
});
