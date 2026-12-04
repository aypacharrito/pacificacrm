import fs from "node:fs";
import path from "node:path";

// Pacifica ships Bedrock's own setup and opens it once on a Windows PC that doesn't have Bedrock yet.
export function bedrockSetupToRun({platform = process.platform, env = process.env, resourcesPath, userData, exists = fs.existsSync}) {
  if (platform !== "win32" || !env.LOCALAPPDATA || !resourcesPath || !userData) return null;
  if (exists(path.join(env.LOCALAPPDATA, "Programs", "Bedrock", "Bedrock.exe"))) return null;
  const setup = path.join(resourcesPath, "Get-Bedrock.exe");
  if (!exists(setup) || exists(path.join(userData, "bedrock-offered"))) return null;
  return setup;
}

export async function offerBedrock({resourcesPath, userData, openPath}) {
  const setup = bedrockSetupToRun({resourcesPath, userData});
  if (!setup) return false;
  // Mark first so a closed or declined setup isn't reopened on every launch.
  fs.mkdirSync(userData, {recursive: true});
  fs.writeFileSync(path.join(userData, "bedrock-offered"), new Date().toISOString());
  return !(await openPath(setup));
}
