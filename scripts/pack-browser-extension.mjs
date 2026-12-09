// Packs browser-extension/ into public/downloads/pacifica-for-chrome.zip (stored, no compression needed for a few files).
// Run: node scripts/pack-browser-extension.mjs
import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {crc32} from 'node:zlib';

const root = new URL('../browser-extension/', import.meta.url).pathname;
const out = new URL('../public/downloads/pacifica-for-chrome.zip', import.meta.url).pathname;
const walk = dir => readdirSync(dir).sort().flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
const files = walk(root).map(path => ({name: 'pacifica-for-chrome/' + relative(root, path).replace(/\\/g, '/'), data: readFileSync(path)}));
const parts = [], central = [];
let offset = 0;
for (const file of files) {
  const name = Buffer.from(file.name), crc = crc32(file.data) >>> 0;
  const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6);
  head.writeUInt16LE(0, 8); head.writeUInt32LE(0x5b210000, 10); head.writeUInt32LE(crc, 14); head.writeUInt32LE(file.data.length, 18); head.writeUInt32LE(file.data.length, 22);
  head.writeUInt16LE(name.length, 26);
  parts.push(head, name, file.data);
  const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8);
  entry.writeUInt32LE(0x5b210000, 12); entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(file.data.length, 20); entry.writeUInt32LE(file.data.length, 24);
  entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
  central.push(entry, name);
  offset += head.length + name.length + file.data.length;
}
const size = central.reduce((sum, part) => sum + part.length, 0);
const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
writeFileSync(out, Buffer.concat([...parts, ...central, end]));
console.log(`Packed ${files.length} files into ${relative(process.cwd(), out)}`);
