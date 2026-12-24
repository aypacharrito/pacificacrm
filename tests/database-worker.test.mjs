import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';

test('the database keeps its records in Cloudflare’s own runtime, across a restart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'pacifica-database-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const {outputFiles: [{text: script}]} = await build({
    stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `export {PacificaDatabase} from './worker/database';
      import {databaseFetch} from './app/lib/database/binding';
      export default {fetch: async request => databaseFetch(new URL(request.url).pathname, await request.json())};`},
    bundle: true, write: false, format: 'esm', target: 'es2022', external: ['cloudflare:workers', 'node:*'],
  });
  const start = () => new Miniflare({
    modules: true, script, compatibilityDate: '2026-05-15', compatibilityFlags: ['nodejs_compat'], durableObjectsPersist: folder,
    durableObjects: {PACIFICA_DB: {className: 'PacificaDatabase', useSQLite: true}},
  });
  const send = async (worker, path, body) => {
    const response = await worker.dispatchFetch('http://pacifica.test' + path, {method: 'POST', body: JSON.stringify(body)});
    return {status: response.status, ...await response.json()};
  };

  const large = 'é😀x'.repeat(1_500_000); // about 10 MB, well past one row
  let worker = start();
  try {
    assert.equal((await send(worker, '/command', ['PING'])).result, 'PONG');
    assert.equal((await send(worker, '/command', ['SET', 'large', large])).result, 'OK');
    const swap = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";
    await send(worker, '/command', ['SET', 'race', 'start']);
    const results = await Promise.all(Array.from({length: 20}, (_, i) => send(worker, '/command', ['EVAL', swap, 1, 'race', 'start', 'winner ' + i])));
    assert.equal(results.filter(item => item.result === 1).length, 1, 'only one of twenty simultaneous saves wins');
    await send(worker, '/command', ['ZADD', 'z', 1, 'a']);
    const failed = await send(worker, '/command', ['EVAL', "redis.call('SET',KEYS[1],'half') return redis.call('GET',KEYS[2])", 2, 'race', 'z']);
    assert.equal(failed.status, 400);
    assert.match(failed.error, /WRONGTYPE/);
  } finally { await worker.dispose(); }

  worker = start();
  try {
    assert.equal((await send(worker, '/command', ['GET', 'large'])).result === large, true);
    assert.match((await send(worker, '/command', ['GET', 'race'])).result, /^winner/);
    const {result} = await send(worker, '/export', {cursor: 0});
    assert.equal(result.records[0].name, 'large');
    assert.equal((await send(worker, '/restore', result.records)).result, 0);
  } finally { await worker.dispose(); }
});
