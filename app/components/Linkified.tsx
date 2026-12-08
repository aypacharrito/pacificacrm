import {Fragment} from 'react';

// Plain text with its web addresses turned into links that open in the browser (the desktop app hands them to Edge).
const address = /\bhttps?:\/\/[^\s<>"']+/gi;
const trailing = /[.,;:!?)\]}'"]+$/;

export function linkParts(text: string): Array<string | {href: string; label: string}> {
  const parts: Array<string | {href: string; label: string}> = [];
  let last = 0;
  for (const match of text.matchAll(address)) {
    const raw = match[0], start = match.index ?? 0;
    const tail = raw.match(trailing)?.[0] || '';
    const label = tail ? raw.slice(0, -tail.length) : raw;
    let href = '';
    try { href = new URL(label).href; } catch { /* not a usable address */ }
    if (!href) continue;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({href, label});
    last = start + label.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export default function Linkified({text}: {text: string}) {
  return <>{linkParts(text).map((part, index) => typeof part === 'string'
    ? <Fragment key={index}>{part}</Fragment>
    : <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">{part.label}</a>)}</>;
}
