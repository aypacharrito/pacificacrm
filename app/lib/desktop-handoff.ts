import {createHash, randomBytes} from "node:crypto";
import {workspaceRedis} from "./workspace-redis";

// The Windows app signs in through the user's own browser: the app makes a PKCE-style verifier, the
// browser (already signed in to Pacifica) mints a one-time code bound to its challenge, the OS hands
// the code back to the app through pacifica://, and only the app that holds the verifier can trade it
// for a short-lived Clerk sign-in ticket. A code is single-use and lives two minutes.
export const challengePattern = /^[A-Za-z0-9_-]{43}$/;
const codeLife = 120;
const key = (code: string) => "pacifica:desktop-handoff:" + createHash("sha256").update(code).digest("hex");
const b64 = (value: Buffer) => value.toString("base64url");
export const challengeFor = (verifier: string) => b64(createHash("sha256").update(verifier).digest());

export async function mintHandoff(userId: string, challenge: string) {
  if (!challengePattern.test(challenge)) throw new Error("Invalid challenge.");
  const code = b64(randomBytes(32));
  const saved = await workspaceRedis(["SET", key(code), JSON.stringify({userId, challenge}), "EX", codeLife, "NX"]);
  if (saved !== "OK") throw new Error("Sign-in handoff could not be saved.");
  return code;
}

export async function claimHandoff(code: string, verifier: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) return null;
  const raw = await workspaceRedis(["GETDEL", key(code)]);
  if (typeof raw !== "string") return null;
  let value: {userId?: unknown; challenge?: unknown};
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value.userId !== "string" || value.challenge !== challengeFor(verifier)) return null;
  return value.userId;
}
