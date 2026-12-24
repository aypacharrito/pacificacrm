import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {openDatabase} from './database-helper.mjs';

test('text records: conditions, expiry, counters and large values', () => {
  let now = 1_000_000;
  const db = openDatabase(() => now), run = (...command) => db.run(command);
  assert.equal(run('PING'), 'PONG');
  assert.equal(run('GET', 'missing'), null);
  assert.equal(run('SET', 'a', 'one'), 'OK');
  assert.equal(run('SET', 'a', 'two', 'NX'), null);
  assert.equal(run('SET', 'b', 'two', 'XX'), null);
  assert.equal(run('SET', 'a', 'three', 'XX', 'EX', 10), 'OK');
  assert.equal(run('TTL', 'a'), 10);
  assert.deepEqual(run('MGET', 'a', 'missing'), ['three', null]);
  now += 10_000;
  assert.equal(run('GET', 'a'), null, 'an expired record is gone');
  assert.equal(run('SET', 'lock', 'x', 'EX', 60, 'NX'), 'OK');
  now += 60_000;
  assert.equal(run('SET', 'lock', 'y', 'NX', 'PX', 5000), 'OK', 'an expired lock can be taken');
  assert.equal(run('INCR', 'n'), 1);
  assert.equal(run('EXPIRE', 'n', 100), 1);
  assert.equal(run('INCR', 'n'), 2);
  assert.equal(run('TTL', 'n'), 100, 'counting keeps the expiry');
  run('SET', 'n', '5');
  assert.equal(run('TTL', 'n'), -1, 'a plain save clears the expiry');
  // Longer than one Cloudflare row, with an emoji sitting exactly on the split.
  const large = 'x'.repeat(599_999) + '😀' + 'é'.repeat(2_000_000);
  run('SET', 'large', large);
  assert.equal(run('GET', 'large'), large);
  run('SET', 'large', 'small');
  assert.equal(run('GETDEL', 'large'), 'small', 'nothing is left from the longer value');
  assert.equal(run('DEL', 'large', 'n', 'n'), 1);
  assert.equal(run('SET', 'empty', ''), 'OK');
  assert.equal(run('GET', 'empty'), '');
});

test('collections match the behavior the CRM relies on', () => {
  const db = openDatabase(), run = (...command) => db.run(command);
  assert.equal(run('HSET', 'h', 'a', '1', 'b', '2'), 2);
  assert.equal(run('HSET', 'h', 'a', '3'), 0);
  assert.deepEqual(run('HMGET', 'h', 'a', 'x', 'b'), ['3', null, '2']);
  assert.equal(run('HINCRBY', 'h', 'a', 4), 7);
  assert.deepEqual(run('HGETALL', 'h'), ['a', '7', 'b', '2']);
  assert.deepEqual(run('HGETALL', 'none'), []);
  assert.equal(run('SADD', 's', 'x', 'y', 'x'), 2);
  assert.equal(run('SREM', 's', 'x', 'z'), 1);
  assert.equal(run('SPOP', 's'), 'y');
  assert.equal(run('EXISTS', 's'), 0, 'an emptied collection no longer exists');
  assert.equal(run('SPOP', 's'), null);
  assert.equal(run('LPUSH', 'l', '1', '2', '3'), 3);
  assert.deepEqual(run('LRANGE', 'l', 0, 1), ['3', '2']);
  assert.deepEqual(run('LRANGE', 'l', -2, -1), ['2', '1']);
  assert.equal(run('LTRIM', 'l', 0, 1), 'OK');
  assert.deepEqual(run('LRANGE', 'l', 0, -1), ['3', '2']);
  assert.equal(run('ZADD', 'z', 5, 'a', 3, 'b', 9, 'c'), 3);
  assert.equal(run('ZADD', 'z', 'XX', 'LT', 7, 'a'), 0);
  assert.equal(run('ZADD', 'z', 'XX', 1, 'new'), 0);
  assert.deepEqual(run('ZRANGEBYSCORE', 'z', 0, 8, 'LIMIT', 0, 8), ['b', 'a']);
  run('ZADD', 'z', 'XX', 'LT', 1, 'a');
  assert.deepEqual(run('ZRANGEBYSCORE', 'z', 0, 8, 'LIMIT', 0, 1), ['a']);
  run('ZADD', 'order', 0, '2026-01|b', 0, '2026-01|a', 0, '2026-02|c');
  assert.deepEqual(run('ZREVRANGEBYLEX', 'order', '+', '-', 'LIMIT', 0, 2), ['2026-02|c', '2026-01|b']);
  assert.deepEqual(run('ZREVRANGEBYLEX', 'order', '(2026-01|b', '-', 'LIMIT', 0, 9), ['2026-01|a']);
  assert.throws(() => run('GET', 'h'), /WRONGTYPE/);
  assert.throws(() => run('FLUSHALL'), /unknown command/, 'there is no command that empties the database');
  assert.throws(() => run('GET'), /wrong number/);
});

test('scanning pages through every match', () => {
  const db = openDatabase();
  for (let i = 0; i < 25; i++) db.run(['SET', (i % 2 ? 'keep:' : 'skip:') + i, 'x']);
  const found = [];
  let cursor = '0';
  do {
    const [next, names] = db.run(['SCAN', cursor, 'MATCH', 'keep:*', 'COUNT', 5]);
    found.push(...names);
    cursor = next;
  } while (cursor !== '0');
  assert.equal(new Set(found).size, 12);
  assert.equal(found.length, 12);
});

test('scripts are all or nothing, and unsupported ones never start', () => {
  const db = openDatabase(), run = (...command) => db.run(command);
  run('SET', 'a', 'old');
  run('HSET', 'hash', 'f', 'v');
  assert.throws(() => run('EVAL', "redis.call('SET',KEYS[1],'new') return redis.call('GET',KEYS[2])", 2, 'a', 'hash'), /WRONGTYPE/);
  assert.equal(run('GET', 'a'), 'old', 'the first half was undone');
  for (const script of ["redis.call('SET',KEYS[1],'new') while true do end", "redis.call('SET',KEYS[1],'new') return os.time()", "redis.call('SET',KEYS[1],'new') )"])
    assert.throws(() => run('EVAL', script, 1, 'a'));
  assert.equal(run('GET', 'a'), 'old');
  assert.equal(run('EVAL', "local n=redis.call('GET',KEYS[1]); if n and n>=ARGV[1] then return 0 end; return 1", 1, 'none', '1'), 1);
  assert.equal(run('EVAL', 'return false', 0), null);
  assert.deepEqual(run('EVAL', "return {'a', 1.9, #ARGV, 'x'..2}", 0, 'p', 'q'), ['a', 1, 2, 'x2']);
});

test('a full export restores into an empty database and never replaces newer records', () => {
  let now = 1_000_000;
  const from = openDatabase(() => now), to = openDatabase(() => now);
  from.run(['SET', 'text', 'é😀'.repeat(700_000)]);
  from.run(['SET', 'short', '1', 'EX', 50]);
  from.run(['HSET', 'hash', 'a', '1']);
  from.run(['SADD', 'set', 'x', 'y']);
  from.run(['RPUSH', 'list', '1', '2', '1']);
  from.run(['ZADD', 'sorted', 2.5, 'm', -1, 'n']);
  for (let i = 0; i < 700; i++) from.run(['SET', 'many:' + i, String(i)]);
  to.run(['SET', 'many:1', 'newer']);
  const copy = target => {
    let added = 0, pages = 0;
    for (let cursor = 0; cursor !== null;) {
      const page = JSON.parse(JSON.stringify(from.exportPage(cursor)));
      added += target.restore(page.records);
      cursor = page.next;
      pages++;
    }
    assert.ok(pages > 1);
    return added;
  };
  assert.equal(copy(to), 705);
  assert.equal(to.run(['GET', 'many:1']), 'newer');
  for (const command of [['GET', 'text'], ['TTL', 'short'], ['HGETALL', 'hash'], ['SMEMBERS', 'set'], ['LRANGE', 'list', 0, -1], ['ZRANGEBYSCORE', 'sorted', '-inf', '+inf'], ['ZSCORE', 'sorted', 'm']])
    assert.deepEqual(to.run(command), from.run(command), command[0]);
  assert.equal(copy(to), 0, 'restoring twice changes nothing');
});

test('the CRM saves, checks and archives on the Cloudflare database without a Redis address', async t => {
  const names = ['PACIFICA_DATABASE', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'PACIFICA_CONNECTED_ENCRYPTION_KEY'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const database = openDatabase();
  globalThis.testDatabaseFetch = async (path, body) => {
    assert.equal(path, '/command');
    try { return Response.json({result: database.run(JSON.parse(JSON.stringify(body)))}); }
    catch (error) { return Response.json({error: error.message}, {status: 400}); }
  };
  const hook = registerHooks({resolve(specifier, context, next) {
    if (specifier === './database/binding') return {url: 'data:text/javascript,export const databaseFetch=(...args)=>globalThis.testDatabaseFetch(...args)', shortCircuit: true};
    return next(specifier, context);
  }});
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('Nothing may leave for the old database'); };
  t.after(() => {
    hook.deregister();
    globalThis.fetch = realFetch;
    delete globalThis.testDatabaseFetch;
    for (const name of names) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
  });
  process.env.PACIFICA_DATABASE = 'cloudflare';
  // The old address may still be set on the live Worker. The new database must win.
  process.env.UPSTASH_REDIS_REST_URL = 'https://old.example.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'old';
  process.env.PACIFICA_CONNECTED_ENCRYPTION_KEY = 'ab'.repeat(32);

  const storage = await import('../app/lib/workspace-storage.ts');
  const history = await import('../app/lib/conversation-history.ts');
  const connected = await import('../app/lib/connected/store.ts');
  const phones = await import('../app/lib/phone-assignments.ts');

  // An open window saving its full copy into the empty database, as the live move relies on.
  const message = (id, sentAt, status = 'sent') => ({id, channel: 'sms', direction: 'outbound', body: 'Hola ' + id, status, sentAt, provider: 'telnyx', providerId: id});
  const lead = {id: 1, name: 'Ana Ejemplo', phone: '8185550100', smsOptOut: true, doNotCall: true, carrierPolicy: {kept: true}, communications: [message('m1', '2026-12-01T10:00:00.000Z'), message('m2', '2026-12-02T10:00:00.000Z')]};
  const window = storage.cleanWorkspacePayload({leads: [lead], callLogs: [{id: 'call'}]});
  assert.equal(await storage.readStoredWorkspace('tenant'), null);
  await storage.updateStoredWorkspace('tenant', current => storage.mergeStoredWorkspace(current, window), {create: true});
  const first = await storage.readStoredWorkspaceUnlessUnchanged('tenant', '');
  assert.equal(first.workspace.leads[0].smsOptOut, true);
  assert.equal(first.workspace.leads[0].doNotCall, true);
  assert.deepEqual(first.workspace.leads[0].carrierPolicy, {kept: true}, 'fields added later survive');
  assert.equal((await storage.readStoredWorkspaceUnlessUnchanged('tenant', first.sha)).unchanged, true);

  // Two saves from the same starting point: the second one keeps the first one's change.
  await Promise.all(['a', 'b'].map(id => storage.updateStoredWorkspace('tenant', current => ({...current, callLogs: [...current.callLogs, {id}]}))));
  const later = await storage.readStoredWorkspaceUnlessUnchanged('tenant', first.sha);
  assert.equal(later.unchanged, false);
  assert.deepEqual(later.workspace.callLogs.map(log => log.id).sort(), ['a', 'b', 'call']);
  assert.deepEqual((await storage.listStoredWorkspaces()).map(record => record.workspaceId), ['tenant']);

  await history.archiveConversation('tenant', '8185550100', 'sms', [message('m2', '2026-12-02T10:00:00.000Z', 'delivered')]);
  await history.archiveConversation('tenant', '8185550100', 'sms', [{...message('m2', '2026-12-02T10:00:00.000Z', 'queued'), body: ''}]);
  const page = await history.readConversation('tenant', '8185550100', 'sms', '', 1);
  assert.equal(page.messages[0].body, 'Hola m2');
  assert.equal(page.messages[0].status, 'delivered', 'an older status does not replace a newer one');
  assert.equal((await history.readConversation('tenant', '8185550100', 'sms', page.nextCursor)).messages[0].id, 'm1');

  assert.equal(await storage.acquireAutomationLease('job', 'one'), true);
  assert.equal(await storage.acquireAutomationLease('job', 'two'), false);
  await storage.releaseAutomationLease('job', 'two');
  assert.equal(await storage.acquireAutomationLease('job', 'two'), false, 'only the holder can release');
  await storage.releaseAutomationLease('job', 'one');
  assert.equal(await storage.acquireAutomationLease('job', 'two'), true);

  const owner = {workspace: 'tenant', member: 'tenant'}, id = 'a'.repeat(43);
  const grant = {id, owner, provider: 'google', email: 'ana@example.test', name: 'Ana', state: 'connected', enabled: {mail: true, calendar: true, mailWrite: false},
    granted: {mail: true, calendar: true, mailWrite: false}, folders: [], calendars: [], calendarChoices: {}, identity: {subject: 's', tenant: 't', email: 'ana@example.test', name: 'Ana'}, credentials: {secret: 'x', scopes: []}, version: '1', since: 1};
  const changes = await connected.accountLease(owner, id, lease => connected.saveGrant(grant, lease, 1, connected.emptyCache(), {mail: true, calendar: false}));
  assert.ok(changes.mail);
  assert.equal((await connected.listGrants(owner)).length, 1);
  assert.deepEqual(await connected.dueAccounts(), [{owner, id}]);
  await assert.rejects(connected.saveGrant(grant, 'someone-else'), /taken over/);
  await connected.accountLease(owner, id, lease => connected.deleteGrant(owner, id, lease));
  assert.equal((await connected.listGrants(owner)).length, 0);
  assert.deepEqual(await connected.dueAccounts(), []);

  assert.equal(phones.phoneAssignmentStorageConfigured(), true);
  await phones.telephonySet('sample', 'value', 60);
  assert.equal(await phones.telephonyGet('sample'), 'value');
});
