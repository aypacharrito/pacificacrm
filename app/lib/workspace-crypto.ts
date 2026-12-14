import {createCipheriv, createDecipheriv, randomBytes} from "node:crypto";

/**
 * Encryption at rest for workspace records (contacts, dates of birth, license and policy numbers, call logs, settings).
 *
 * The record is sealed with AES-256-GCM before it leaves Pacifica for the database, so the storage provider (and
 * anyone who reads a backup or a leaked database token) only sees ciphertext. The database key name is bound in as
 * additional data, so one workspace's ciphertext can't be copied over another's. The key lives only in the server
 * environment (`WORKSPACE_ENCRYPTION_KEY`, 64 hex characters). Records written before the key was set stay readable
 * and are sealed the next time they are saved.
 */
const PREFIX = "pfenc:v1:";
const TAG_BYTES = 16;
const IV_BYTES = 12;

export class WorkspaceCryptoError extends Error {}

export function workspaceEncryptionKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = (env.WORKSPACE_ENCRYPTION_KEY || "").trim();
  return /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : null;
}

export const isSealedWorkspace = (raw: string) => raw.startsWith(PREFIX);

/** Seals a serialized record when a key is configured; returns it unchanged otherwise. */
export function sealWorkspaceRecord(serialized: string, keyName: string, key = workspaceEncryptionKey()): string {
  if (!key) return serialized;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {authTagLength: TAG_BYTES});
  cipher.setAAD(Buffer.from(keyName, "utf8"));
  const data = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

/** Opens a sealed record; plain JSON written before encryption was turned on passes through. */
export function openWorkspaceRecord(raw: string, keyName: string, key = workspaceEncryptionKey()): string {
  if (!isSealedWorkspace(raw)) return raw;
  if (!key) throw new WorkspaceCryptoError("This workspace is encrypted and the server has no WORKSPACE_ENCRYPTION_KEY.");
  const bytes = Buffer.from(raw.slice(PREFIX.length), "base64url");
  if (bytes.length < IV_BYTES + TAG_BYTES) throw new WorkspaceCryptoError("Encrypted workspace is damaged.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, IV_BYTES), {authTagLength: TAG_BYTES});
    decipher.setAAD(Buffer.from(keyName, "utf8"));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    throw new WorkspaceCryptoError("Encrypted workspace could not be opened with this key.");
  }
}
