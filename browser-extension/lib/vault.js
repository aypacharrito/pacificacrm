/* The extension's password vault. Each sign-in is encrypted with AES-GCM under a key Chrome keeps non-extractable in this
 * extension's IndexedDB, so the saved data on disk is never plain text and the key can't be read out. Passwords are only
 * decrypted inside the service worker at the moment it fills a sign-in form; they never go to Pacifica, Cove or the AI. */
import {cleanSite, maskUser} from './tools.js';

const openDb = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('pacifica-vault', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('keys');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function vaultKey() {
  const db = await openDb();
  const get = () => new Promise((resolve, reject) => { const r = db.transaction('keys').objectStore('keys').get('main'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  let key = await get();
  if (!key) {
    key = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    await new Promise((resolve, reject) => { const tx = db.transaction('keys', 'readwrite'); tx.objectStore('keys').put(key, 'main'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }
  return key;
}
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));

async function readAll() { return (await chrome.storage.local.get('vault')).vault || {}; }

/** Sites with a saved sign-in, for the side panel and for Cove (masked users only). */
export async function listSignIns() {
  const vault = await readAll();
  return Object.entries(vault).map(([site, entry]) => ({site, user: entry.mask, savedAt: entry.savedAt})).sort((a, b) => a.site.localeCompare(b.site));
}

export async function saveSignIn(siteText, username, password) {
  const site = cleanSite(siteText);
  if (!site || !String(username).trim() || !String(password)) throw Error('Enter the site, username and password.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(site)}, await vaultKey(),
    new TextEncoder().encode(JSON.stringify({username: String(username).trim(), password: String(password)})));
  const vault = await readAll();
  vault[site] = {iv: b64(iv), data: b64(data), mask: maskUser(String(username).trim()), savedAt: Date.now()};
  await chrome.storage.local.set({vault});
  return site;
}

export async function removeSignIn(site) {
  const vault = await readAll(); delete vault[site]; await chrome.storage.local.set({vault});
}

/** The saved sign-in for a site (or its parent domain). Service worker only. */
export async function signInFor(site) {
  const vault = await readAll();
  const match = Object.keys(vault).filter(saved => site === saved || site.endsWith('.' + saved)).sort((a, b) => b.length - a.length)[0];
  if (!match) return null;
  const entry = vault[match];
  const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(entry.iv), additionalData: new TextEncoder().encode(match)}, await vaultKey(), unb64(entry.data));
  return {site: match, ...JSON.parse(new TextDecoder().decode(plain))};
}
