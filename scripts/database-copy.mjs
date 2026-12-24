/**
 * Copies Pacifica's whole database to a file, or a file back into a database.
 *   node scripts/database-copy.mjs export backup.ndjson
 *   node scripts/database-copy.mjs restore backup.ndjson
 * Needs PACIFICA_DATABASE_COPY_KEY (the same value the server has) and, unless it is the live site, PACIFICA_URL.
 * The file holds one JSON record per line: {name, kind, expires, value}. It contains customer data: keep it private.
 */
import {appendFile, open, writeFile} from 'node:fs/promises';

const [action, file] = process.argv.slice(2);
const key = process.env.PACIFICA_DATABASE_COPY_KEY;
if (!['export', 'restore'].includes(action) || !file || !key) throw Error('Usage: PACIFICA_DATABASE_COPY_KEY=… node scripts/database-copy.mjs export|restore <file>');
const address = new URL('/api/cron/database', process.env.PACIFICA_URL || 'https://pacificacrm.com');
async function send(url, init = {}) {
  const response = await fetch(url, {...init, headers: {authorization: 'Bearer ' + key, 'content-type': 'application/json'}});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(`The server answered ${response.status}: ${body.error || 'no details'}`);
  return body.result;
}

let count = 0;
if (action === 'export') {
  await writeFile(file, '', {flag: 'wx', mode: 0o600}); // never write over an earlier backup
  for (let cursor = 0; cursor !== null;) {
    address.searchParams.set('cursor', String(cursor));
    const page = await send(address);
    await appendFile(file, page.records.map(record => JSON.stringify(record) + '\n').join(''));
    count += page.records.length;
    cursor = page.next;
  }
  console.log(`Saved ${count} records.`);
} else {
  let batch = [], size = 0, added = 0;
  const flush = async () => {
    if (batch.length) added += await send(address, {method: 'POST', body: `[${batch.join(',')}]`});
    batch = []; size = 0;
  };
  for await (const line of (await open(file)).readLines()) {
    if (!line) continue;
    batch.push(line); size += line.length; count++;
    if (size > 4_000_000 || batch.length >= 500) await flush();
  }
  await flush();
  console.log(`Restored ${added} of ${count} records. The others already existed or had expired.`);
}
