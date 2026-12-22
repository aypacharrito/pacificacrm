import fs from 'node:fs';
import path from 'node:path';

// Saved carrier sign-ins. Username and password are encrypted together with the
// operating system's key store (Electron safeStorage: DPAPI on Windows, Keychain on
// macOS) and stored per member + carrier. Nothing is written in plain text.
const LIMIT = 256;
export function cleanLogin(value) {
  if (!value || typeof value !== 'object') return null;
  const username = typeof value.username === 'string' ? value.username.trim() : '';
  const password = typeof value.password === 'string' ? value.password : '';
  if (username.length > LIMIT || password.length > LIMIT || /[\u0000-\u001f]/.test(username + password)) return null;
  return {username, password};
}

export function createSignInVault({file, crypto}) {
  let data = null;
  function load() {
    if (data) return data;
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      data = {logins: value?.logins && typeof value.logins === 'object' ? value.logins : {}, refused: value?.refused && typeof value.refused === 'object' ? value.refused : {}};
    } catch { data = {logins:{}, refused:{}}; }
    return data;
  }
  function write() {
    fs.mkdirSync(path.dirname(file), {recursive:true});
    const temporary = file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(data), {mode:0o600});
    fs.renameSync(temporary, file);
  }
  const available = () => { try { return Boolean(crypto.available()); } catch { return false; } };
  function get(key) {
    const sealed = load().logins[key];
    if (typeof sealed !== 'string' || !available()) return null;
    try { return cleanLogin(JSON.parse(crypto.decrypt(Buffer.from(sealed, 'base64')))); } catch { return null; }
  }
  function set(key, login) {
    const value = cleanLogin(login);
    if (!value?.username || !value.password) throw Error('Enter a username and password first.');
    if (!available()) throw Error('This computer can’t encrypt saved passwords.');
    load().logins[key] = Buffer.from(crypto.encrypt(JSON.stringify(value))).toString('base64');
    delete data.refused[key];
    write();
  }
  function remove(key) { if (load().logins[key]) { delete data.logins[key]; delete data.refused[key]; write(); } }
  // The carrier turned this saved password down (or locked the account). Remembered across restarts, so opening
  // Pacifica again never tries it again; a new password, or the owner signing in himself, clears it.
  const refused = key => load().refused[key] === true;
  function refuse(key, value = true) {
    if (refused(key) === value) return;
    if (value) load().refused[key] = true; else delete load().refused[key];
    try { write(); } catch { /* still remembered until Pacifica closes */ }
  }
  return {available, get, set, remove, refused, refuse};
}
