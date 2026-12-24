import {cleanLink} from './cove-links';

/* Reads a public web page for Cove on the server: text only, no cookies, private networks refused, redirects checked
 * one by one. A page whose text only appears in a browser is reported as thin, so the PC can open it instead. */

export type PageRead =
  | {kind: 'page'; title: string; by: string; text: string}
  | {kind: 'pdf'; title: string; data: string}
  | {kind: 'video'} | {kind: 'thin'; title: string; text: string} | {kind: 'error'; error: string};

const MAX_HTML = 3_000_000, MAX_PDF = 4_000_000, MIN_TEXT = 400;

/** Addresses on the public internet only (by name; the hosting network can't reach a home network). */
export function publicHost(host: string) {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (name.includes(':') || !name.includes('.') || /\.(local|localhost|internal|lan|home|arpa|onion)$/.test(name)) return false;
  if (/^[\d.]+$/.test(name) || /^0x/.test(name)) return false; // a bare IP address is never an article
  return !/(^|\.)(nip\.io|sslip\.io|localtest\.me|lvh\.me)$/.test(name);
}

const named: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', copy: '©', reg: '®', trade: '™'};
const decode = (text: string) => text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, name: string) => {
  if (name[0] !== '#') return named[name.toLowerCase()] ?? all;
  const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

/** Cuts `<tag …>…</tag>` out in one pass, so a broken page can't make it slow. */
function drop(html: string, tag: string) {
  const lower = html.toLowerCase(), open = '<' + tag, close = '</' + tag;
  let out = '', from = 0;
  for (;;) {
    const start = lower.indexOf(open, from);
    if (start < 0) return out + html.slice(from);
    if (/[a-z0-9-]/.test(lower[start + open.length] || '')) { out += html.slice(from, start + open.length); from = start + open.length; continue; }
    const end = lower.indexOf(close, start);
    out += html.slice(from, start) + ' ';
    if (end < 0) return out;
    const done = lower.indexOf('>', end);
    if (done < 0) return out;
    from = done + 1;
  }
}

export function pageText(html: string) {
  let body = html.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const tag of ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'nav', 'footer', 'form', 'button', 'select']) body = drop(body, tag);
  const lower = body.toLowerCase();
  const text = (part: string) => decode(part.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/blockquote|\/pre)\b[^>]*>/gi, '\n').replace(/<li\b[^>]*>/gi, '• ').replace(/<[^>]*>/g, ' '))
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  for (const tag of ['article', 'main']) {
    const start = lower.indexOf('<' + tag), end = lower.lastIndexOf('</' + tag);
    if (start >= 0 && end > start) { const own = text(body.slice(start, end)); if (own.length >= MIN_TEXT) return own; }
  }
  const start = lower.indexOf('<body');
  return text(start >= 0 ? body.slice(start) : body);
}

const meta = (html: string, name: string) => {
  for (const tag of html.slice(0, 400_000).match(/<meta\b[^>]{0,3000}>/gi) || [])
    if (new RegExp(`(?:property|name)\\s*=\\s*["']?${name.replace(/[.:]/g, '\\$&')}["'\\s/>]`, 'i').test(tag)) {
      const value = tag.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (value) return decode(value[1] ?? value[2] ?? '').replace(/\s+/g, ' ').trim();
    }
  return '';
};

/** Public Google files have a plain-text or PDF address of their own. */
function readable(url: string) {
  const google = url.match(/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([\w-]{20,})/);
  if (!google) return url;
  return google[1] === 'document' ? `https://docs.google.com/document/d/${google[2]}/export?format=txt`
    : google[1] === 'spreadsheets' ? `https://docs.google.com/spreadsheets/d/${google[2]}/export?format=csv` : `https://docs.google.com/presentation/d/${google[2]}/export/txt`;
}

async function bytes(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return {data: new Uint8Array(), cut: false};
  const parts: Uint8Array[] = [];
  let size = 0, cut = false;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    parts.push(value); size += value.length;
    if (size > limit) { cut = true; await reader.cancel().catch(() => undefined); break; }
  }
  const data = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { data.set(part, at); at += part.length; }
  return {data, cut};
}

const fail = (error: string): PageRead => ({kind: 'error', error});

export async function readPage(link: string, get: typeof fetch = fetch): Promise<PageRead> {
  let url = readable(cleanLink(link));
  const signal = AbortSignal.timeout(15_000);
  try {
    for (let hop = 0; hop < 6; hop++) {
      if (!url || !publicHost(new URL(url).hostname)) return fail('Cove only reads public web pages.');
      const response = await get(url, {redirect: 'manual', cache: 'no-store', signal, headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-US,en;q=0.9,es;q=0.6'}});
      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
        await response.body?.cancel().catch(() => undefined);
        url = new URL(response.headers.get('location')!, url).href;
        if (/^https:\/\/accounts\.google\.com\//.test(url)) return fail('That file is private. Share it with “Anyone with the link”, or attach it here.');
        continue;
      }
      const type = (response.headers.get('content-type') || '').toLowerCase();
      if (/^(video|audio)\//.test(type) && response.ok) { await response.body?.cancel().catch(() => undefined); return {kind: 'video'}; }
      if (response.status === 404 || response.status === 410) return fail('That page doesn’t exist anymore.');
      // Sites that refuse servers often open fine in a browser on the PC.
      if (!response.ok) { await response.body?.cancel().catch(() => undefined); return {kind: 'thin', title: '', text: ''}; }
      if (type.includes('application/pdf')) {
        const {data, cut} = await bytes(response, MAX_PDF);
        return cut ? fail('That PDF is over 4 MB. Download it and attach the pages you need.') : {kind: 'pdf', title: decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'PDF').slice(0, 120), data: Buffer.from(data).toString('base64')};
      }
      if (type && !/text\/|json|xml/.test(type)) return fail('Cove can’t read that kind of file yet. It reads web pages, PDFs and videos.');
      const {data} = await bytes(response, MAX_HTML);
      const charset = type.match(/charset=["']?([\w-]+)/)?.[1] || 'utf-8';
      let html: string;
      try { html = new TextDecoder(charset).decode(data); } catch { html = new TextDecoder().decode(data); }
      if (!/html|xml/.test(type) && !/^\s*<(!doctype|html)/i.test(html)) return {kind: 'page', title: '', by: '', text: html.trim()};
      if (/^video/i.test(meta(html, 'og:type')) || meta(html, 'og:video') || meta(html, 'og:video:url')) return {kind: 'video'};
      const title = meta(html, 'og:title') || decode(html.match(/<title[^>]*>([^<]{0,400})/i)?.[1] || '').replace(/\s+/g, ' ').trim();
      const about = meta(html, 'og:description') || meta(html, 'description');
      const own = pageText(html), text = about && !own.includes(about) ? about + '\n\n' + own : own;
      return own.length < MIN_TEXT ? {kind: 'thin', title, text} : {kind: 'page', title, by: meta(html, 'author') || meta(html, 'og:site_name'), text};
    }
    return fail('That link keeps redirecting, so Cove couldn’t open it.');
  } catch (error) {
    return error instanceof Error && /timeout|abort/i.test(error.name) ? {kind: 'thin', title: '', text: ''} : fail('That website didn’t answer. Check the link and try again.');
  }
}
