import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {challengeFor, claimHandoff, mintHandoff} from '../app/lib/desktop-handoff';

test('a browser hand-off code works once and only with the matching verifier', async () => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test'; process.env.UPSTASH_REDIS_REST_TOKEN = 'x';
  delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN;
  const store = new Map<string, string>();
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const [command, key, value] = JSON.parse(String(init.body));
    let result: unknown = null;
    if (command === 'SET') { if (!store.has(key)) { store.set(key, value); result = 'OK'; } }
    if (command === 'GETDEL') { result = store.get(key) ?? null; store.delete(key); }
    return Response.json({result});
  }) as typeof fetch;
  const verifier = randomBytes(32).toString('base64url');
  const code = await mintHandoff('user_1', challengeFor(verifier));
  assert.equal(await claimHandoff(code, randomBytes(32).toString('base64url')), null, 'wrong verifier');
  const again = await mintHandoff('user_1', challengeFor(verifier));
  assert.equal(await claimHandoff(again, verifier), 'user_1');
  assert.equal(await claimHandoff(again, verifier), null, 'single use');
  await assert.rejects(mintHandoff('user_1', 'short'));
});
