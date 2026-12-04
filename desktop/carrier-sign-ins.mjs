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
      data = {logins: value?.logins && typeof value.logins === 'object' ? value.logins : {}, auto: Array.isArray(value?.auto) ? value.auto.filter(item => typeof item === 'string') : []};
    } catch { data = {logins:{}, auto:[]}; }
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
    write();
  }
  function remove(key) { if (load().logins[key]) { delete data.logins[key]; write(); } }
  const autoSave = scope => load().auto.includes(scope);
  function setAutoSave(scope, on) {
    const list = load().auto.filter(item => item !== scope);
    if (on) list.push(scope);
    data.auto = list;
    write();
  }
  return {available, get, set, remove, autoSave, setAutoSave};
}
