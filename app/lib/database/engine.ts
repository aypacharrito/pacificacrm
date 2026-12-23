import {createHash} from 'node:crypto';
import {runScript} from './script';

/** The part of Cloudflare's SQLite storage this uses. Tests supply the same shape from Node's own SQLite. */
export type Storage = {
  all: <Row>(query: string, ...values: Array<string | number | null>) => Row[];
  /** Runs work as one change: everything is kept, or nothing is. */
  transaction: <T>(work: () => T) => T;
};

type Kind = 'string' | 'hash' | 'set' | 'zset' | 'list';
const tables: Record<Kind, string> = {string: 'strings', hash: 'hashes', set: 'sets', zset: 'zsets', list: 'lists'};
const schema = [
  'CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, expires INTEGER, sha1 TEXT)',
  'CREATE INDEX IF NOT EXISTS keys_expires ON keys(expires) WHERE expires IS NOT NULL',
  'CREATE TABLE IF NOT EXISTS strings (key INTEGER NOT NULL, part INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(key,part))',
  'CREATE TABLE IF NOT EXISTS hashes (key INTEGER NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(key,field))',
  'CREATE TABLE IF NOT EXISTS sets (key INTEGER NOT NULL, member TEXT NOT NULL, PRIMARY KEY(key,member)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS zsets (key INTEGER NOT NULL, member TEXT NOT NULL, score REAL NOT NULL, PRIMARY KEY(key,member)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS zsets_score ON zsets(key,score,member)',
  'CREATE TABLE IF NOT EXISTS lists (key INTEGER NOT NULL, position INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(key,position))',
];

/** Cloudflare keeps at most 2 MB in one row. A character is at most 3 bytes here, so a part always fits. */
const partSize = 600_000;
function split(value: string) {
  const parts: string[] = [];
  for (let start = 0; start < value.length || !parts.length;) {
    let end = Math.min(value.length, start + partSize);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--; // keep an emoji's two halves together
    parts.push(value.slice(start, end));
    start = end;
    if (!value.length) break;
  }
  return parts;
}

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex');
const syntax = () => Error('ERR syntax error');
const integer = (value: string | undefined) => {
  if (value === undefined || !/^-?\d{1,16}$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error('ERR value is not an integer or out of range');
  return Number(value);
};
const score = (value: string | undefined) => {
  if (value === '-inf') return -Infinity;
  if (value === '+inf' || value === 'inf') return Infinity;
  const number = value?.trim() ? Number(value) : NaN;
  if (Number.isNaN(number)) throw Error('ERR value is not a valid float');
  return number;
};
/** Commands take a fixed or minimum number of values after their name; a wrong count changes nothing. */
const sizes: Record<string, [number, number]> = {
  PING: [0, 0], GET: [1, 1], GETDEL: [1, 1], SET: [2, 6], MGET: [1, Infinity], DEL: [1, Infinity], EXISTS: [1, Infinity], TYPE: [1, 1],
  INCR: [1, 1], EXPIRE: [2, 2], PEXPIRE: [2, 2], TTL: [1, 1], PTTL: [1, 1], SCAN: [1, 5],
  HGET: [2, 2], HSET: [3, Infinity], HMGET: [2, Infinity], HGETALL: [1, 1], HEXISTS: [2, 2], HDEL: [2, Infinity], HINCRBY: [3, 3],
  SADD: [2, Infinity], SREM: [2, Infinity], SMEMBERS: [1, 1], SISMEMBER: [2, 2], SCARD: [1, 1], SPOP: [1, 1],
  ZADD: [3, Infinity], ZREM: [2, Infinity], ZSCORE: [2, 2], ZRANGEBYSCORE: [3, 6], ZREVRANGEBYLEX: [3, 6],
  LPUSH: [2, Infinity], RPUSH: [2, Infinity], LRANGE: [3, 3], LTRIM: [3, 3], LLEN: [1, 1], EVAL: [2, Infinity],
};

/** One saved record in a plain form any other database can load: how Pacifica's data moves to another host. */
export type SavedRecord = {name: string; expires: number | null} & (
  | {kind: 'string'; value: string}
  | {kind: 'hash'; value: Record<string, string>}
  | {kind: 'set' | 'list'; value: string[]}
  | {kind: 'zset'; value: Array<[member: string, score: number]>});
const sweepEvery = 10 * 60_000;

type KeyRow = {id: number; kind: Kind; expires: number | null; sha1: string | null};

/**
 * Pacifica's own database. It answers the same commands the Redis service did, so saved data keeps the same names and
 * the CRM's "only if nobody else changed it" saves keep working, but it stores everything in Cloudflare.
 * Every command is one transaction, and one copy of this runs at a time, so two saves can never interleave.
 */
export class Database {
  private swept = 0;
  constructor(private readonly storage: Storage, private readonly now = () => Date.now()) {
    for (const statement of schema) storage.all(statement);
  }

  run(command: unknown): unknown {
    if (!Array.isArray(command) || !command.length || !command.every(item => typeof item === 'string' || Number.isFinite(item)))
      throw Error('ERR invalid command');
    const words = command.map(String);
    this.sweep();
    return this.storage.transaction(() => this.execute(words));
  }

  /** The next records after `cursor`, up to about 4 MB at a time. `next` is null on the last page. */
  exportPage(cursor = 0): {records: SavedRecord[]; next: number | null} {
    const records: SavedRecord[] = [];
    let size = 0;
    while (size < 4_000_000 && records.length < 500) {
      const [row] = this.storage.all<KeyRow & {name: string}>(
        'SELECT id,name,kind,expires,sha1 FROM keys WHERE id>? AND (expires IS NULL OR expires>?) ORDER BY id LIMIT 1', cursor, this.now());
      if (!row) return {records, next: null};
      cursor = row.id;
      const {name, kind, expires} = row;
      if (kind === 'string') records.push({name, kind, expires, value: this.text(row)});
      else if (kind === 'hash') records.push({name, kind, expires, value: Object.fromEntries(this.storage.all<{field: string; value: string}>('SELECT field,value FROM hashes WHERE key=?', row.id).map(item => [item.field, item.value]))});
      else if (kind === 'set') records.push({name, kind, expires, value: this.storage.all<{member: string}>('SELECT member FROM sets WHERE key=?', row.id).map(item => item.member)});
      else if (kind === 'list') records.push({name, kind, expires, value: this.storage.all<{value: string}>('SELECT value FROM lists WHERE key=? ORDER BY position', row.id).map(item => item.value)});
      else records.push({name, kind, expires, value: this.storage.all<{member: string; score: number}>('SELECT member,score FROM zsets WHERE key=? ORDER BY score,member', row.id).map(item => [item.member, item.score])});
      size += JSON.stringify(records[records.length - 1]).length;
    }
    return {records, next: cursor};
  }
  /** Adds exported records. A name that already exists is left alone, so a restore can never undo newer work. */
  restore(records: SavedRecord[]) {
    return this.storage.transaction(() => {
      let added = 0;
      for (const {name, expires, ...record} of records) {
        if (expires !== null && expires <= this.now() || this.find(name)) continue;
        if (record.kind === 'string') this.execute(['SET', name, record.value]);
        else {
          const [command, values] = record.kind === 'hash' ? ['HSET', Object.entries(record.value).flat()]
            : record.kind === 'zset' ? ['ZADD', record.value.flatMap(([member, value]) => [String(value), member])]
              : [record.kind === 'set' ? 'SADD' : 'RPUSH', record.value];
          if (!values.length) continue;
          this.execute([command, name, ...values]);
        }
        if (expires !== null) this.storage.all('UPDATE keys SET expires=? WHERE name=?', expires, name);
        added++;
      }
      return added;
    });
  }

  /** Expired records are already invisible; this frees their space now and then. */
  private sweep() {
    const now = this.now();
    if (now - this.swept < sweepEvery) return;
    this.swept = now;
    this.storage.transaction(() => {
      for (const row of this.storage.all<{id: number; kind: Kind}>('SELECT id,kind FROM keys WHERE expires<=? LIMIT 500', now)) this.erase(row);
    });
  }

  private erase(row: {id: number; kind: Kind}) {
    this.storage.all(`DELETE FROM ${tables[row.kind]} WHERE key=?`, row.id);
    this.storage.all('DELETE FROM keys WHERE id=?', row.id);
  }
  private find(name: string, kind?: Kind): KeyRow | null {
    const [row] = this.storage.all<KeyRow>('SELECT id,kind,expires,sha1 FROM keys WHERE name=?', name);
    if (!row) return null;
    if (row.expires !== null && row.expires <= this.now()) { this.erase(row); return null; }
    if (kind && row.kind !== kind) throw Error('WRONGTYPE Operation against a key holding the wrong kind of value');
    return row;
  }
  private open(name: string, kind: Kind) {
    return this.find(name, kind)?.id
      ?? this.storage.all<{id: number}>('INSERT INTO keys(name,kind) VALUES(?,?) RETURNING id', name, kind)[0].id;
  }
  /** A collection with nothing left in it no longer exists. */
  private tidy(row: KeyRow) {
    if (!this.storage.all(`SELECT 1 FROM ${tables[row.kind]} WHERE key=? LIMIT 1`, row.id).length) this.erase(row);
  }
  private text(row: KeyRow) {
    return this.storage.all<{value: string}>('SELECT value FROM strings WHERE key=? ORDER BY part', row.id).map(part => part.value).join('');
  }
  private read(name: string) {
    const row = this.find(name, 'string');
    return row && this.text(row);
  }
  private write(name: string, value: string, expires: number | null, keepExpiry = false) {
    const old = this.find(name);
    if (old && old.kind !== 'string') this.erase(old);
    const id = this.open(name, 'string'), parts = split(value);
    parts.forEach((part, index) => this.storage.all(
      'INSERT INTO strings(key,part,value) VALUES(?,?,?) ON CONFLICT(key,part) DO UPDATE SET value=excluded.value', id, index, part));
    this.storage.all('DELETE FROM strings WHERE key=? AND part>=?', id, parts.length);
    if (keepExpiry) this.storage.all('UPDATE keys SET sha1=NULL WHERE id=?', id);
    else if (old?.expires || old?.sha1 || expires !== null) this.storage.all('UPDATE keys SET sha1=NULL,expires=? WHERE id=?', expires, id);
  }
  /** The fingerprint of a saved record, kept so an unchanged workspace isn't hashed again on every check. */
  private fingerprint(row: KeyRow, value: string) {
    if (row.sha1) return row.sha1;
    const hash = sha1(value);
    this.storage.all('UPDATE keys SET sha1=? WHERE id=?', hash, row.id);
    return hash;
  }

  private execute(words: string[]): unknown {
    const name = words[0].toUpperCase(), args = words.slice(1), [key, second, third] = args;
    const size = Object.hasOwn(sizes, name) ? sizes[name] : undefined;
    if (!size) throw Error(`ERR unknown command '${name.slice(0, 40)}'`);
    if (args.length < size[0] || args.length > size[1]) throw Error(`ERR wrong number of arguments for '${name.toLowerCase()}' command`);
    const {storage} = this;

    switch (name) {
      case 'PING': return 'PONG';
      case 'GET': return this.read(key);
      case 'GETDEL': {
        const value = this.read(key);
        if (value !== null) this.erase(this.find(key)!);
        return value;
      }
      case 'SET': return this.set(args);
      case 'MGET': return args.map(item => {
        const row = this.find(item);
        return row?.kind === 'string' ? this.text(row) : null;
      });
      case 'DEL': return args.reduce((count, item) => {
        const row = this.find(item);
        if (row) this.erase(row);
        return count + (row ? 1 : 0);
      }, 0);
      case 'EXISTS': return args.filter(item => this.find(item)).length;
      case 'TYPE': return this.find(key)?.kind ?? 'none';
      case 'INCR': {
        const next = integer(this.read(key) ?? '0') + 1;
        this.write(key, String(integer(String(next))), null, true);
        return next;
      }
      case 'EXPIRE': case 'PEXPIRE': {
        const row = this.find(key), life = integer(second) * (name === 'EXPIRE' ? 1000 : 1);
        if (!row) return 0;
        if (life <= 0) this.erase(row);
        else storage.all('UPDATE keys SET expires=? WHERE id=?', this.now() + life, row.id);
        return 1;
      }
      case 'TTL': case 'PTTL': {
        const row = this.find(key);
        if (!row) return -2;
        if (row.expires === null) return -1;
        const left = row.expires - this.now();
        return name === 'TTL' ? Math.round(left / 1000) : left;
      }
      case 'SCAN': return this.scan(args);

      case 'HGET': {
        const row = this.find(key, 'hash');
        return row && (storage.all<{value: string}>('SELECT value FROM hashes WHERE key=? AND field=?', row.id, second)[0]?.value ?? null);
      }
      case 'HMGET': {
        const row = this.find(key, 'hash');
        return args.slice(1).map(field => row && (storage.all<{value: string}>('SELECT value FROM hashes WHERE key=? AND field=?', row.id, field)[0]?.value ?? null));
      }
      case 'HGETALL': {
        const row = this.find(key, 'hash');
        return row ? storage.all<{field: string; value: string}>('SELECT field,value FROM hashes WHERE key=?', row.id).flatMap(item => [item.field, item.value]) : [];
      }
      case 'HEXISTS': {
        const row = this.find(key, 'hash');
        return row ? storage.all('SELECT 1 FROM hashes WHERE key=? AND field=?', row.id, second).length : 0;
      }
      case 'HSET': {
        if (args.length % 2 !== 1) throw Error("ERR wrong number of arguments for 'hset' command");
        const id = this.open(key, 'hash');
        let added = 0;
        for (let index = 1; index < args.length; index += 2) added += this.putField(id, args[index], args[index + 1]);
        return added;
      }
      case 'HINCRBY': {
        const row = this.find(key, 'hash');
        const old = row && storage.all<{value: string}>('SELECT value FROM hashes WHERE key=? AND field=?', row.id, second)[0]?.value;
        const next = integer(String(integer(old ?? '0') + integer(third)));
        this.putField(row?.id ?? this.open(key, 'hash'), second, String(next));
        return next;
      }
      case 'HDEL': return this.removeFrom(key, 'hash', 'field', args.slice(1));

      case 'SADD': {
        const id = this.open(key, 'set');
        return args.slice(1).reduce((count, member) =>
          count + storage.all('INSERT INTO sets(key,member) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING 1', id, member).length, 0);
      }
      case 'SREM': return this.removeFrom(key, 'set', 'member', args.slice(1));
      case 'SMEMBERS': {
        const row = this.find(key, 'set');
        return row ? storage.all<{member: string}>('SELECT member FROM sets WHERE key=?', row.id).map(item => item.member) : [];
      }
      case 'SISMEMBER': {
        const row = this.find(key, 'set');
        return row ? storage.all('SELECT 1 FROM sets WHERE key=? AND member=?', row.id, second).length : 0;
      }
      case 'SCARD': {
        const row = this.find(key, 'set');
        return row ? storage.all<{n: number}>('SELECT COUNT(*) AS n FROM sets WHERE key=?', row.id)[0].n : 0;
      }
      case 'SPOP': {
        const row = this.find(key, 'set');
        const [item] = row ? storage.all<{member: string}>('SELECT member FROM sets WHERE key=? ORDER BY RANDOM() LIMIT 1', row.id) : [];
        if (!item) return null;
        this.removeFrom(key, 'set', 'member', [item.member]);
        return item.member;
      }

      case 'ZADD': return this.zadd(args);
      case 'ZREM': return this.removeFrom(key, 'zset', 'member', args.slice(1));
      case 'ZSCORE': {
        const row = this.find(key, 'zset');
        const [item] = row ? storage.all<{score: number}>('SELECT score FROM zsets WHERE key=? AND member=?', row.id, second) : [];
        return item ? String(item.score) : null;
      }
      case 'ZRANGEBYSCORE': {
        const edge = (value: string): [boolean, number] => value.startsWith('(') ? [true, score(value.slice(1))] : [false, score(value)];
        const [after, low] = edge(second), [before, high] = edge(third), [skip, count] = this.limit(args.slice(3));
        const row = this.find(key, 'zset');
        return row ? storage.all<{member: string}>(
          `SELECT member FROM zsets WHERE key=? AND score${after ? '>' : '>='}? AND score${before ? '<' : '<='}? ORDER BY score,member LIMIT ? OFFSET ?`,
          row.id, low, high, count, skip).map(item => item.member) : [];
      }
      case 'ZREVRANGEBYLEX': {
        const conditions: string[] = [], values: string[] = [];
        const [skip, count] = this.limit(args.slice(3));
        let empty = false;
        const edge = (value: string, sign: '<' | '>', open: string) => {
          if (value === open) return;
          if (value === '+' || value === '-') { empty = true; return; }
          if (!/^[[(]/.test(value)) throw Error('ERR min or max not valid string range item');
          conditions.push(` AND member${sign}${value[0] === '[' ? '=' : ''}?`);
          values.push(value.slice(1));
        };
        edge(second, '<', '+');
        edge(third, '>', '-');
        const row = this.find(key, 'zset');
        return row && !empty ? storage.all<{member: string}>(
          `SELECT member FROM zsets WHERE key=?${conditions.join('')} ORDER BY score DESC,member DESC LIMIT ? OFFSET ?`,
          row.id, ...values, count, skip).map(item => item.member) : [];
      }

      case 'LPUSH': case 'RPUSH': {
        const id = this.open(key, 'list'), left = name === 'LPUSH';
        let position = storage.all<{edge: number | null}>(`SELECT ${left ? 'MIN' : 'MAX'}(position) AS edge FROM lists WHERE key=?`, id)[0].edge ?? 0;
        for (const value of args.slice(1)) storage.all('INSERT INTO lists(key,position,value) VALUES(?,?,?)', id, position += left ? -1 : 1, value);
        return this.count(id);
      }
      case 'LLEN': { const row = this.find(key, 'list'); return row ? this.count(row.id) : 0; }
      case 'LRANGE': {
        const from = integer(second), to = integer(third), row = this.find(key, 'list');
        if (!row) return [];
        const [start, count] = this.slice(row.id, from, to);
        return storage.all<{value: string}>('SELECT value FROM lists WHERE key=? ORDER BY position LIMIT ? OFFSET ?', row.id, count, start).map(item => item.value);
      }
      case 'LTRIM': {
        const from = integer(second), to = integer(third), row = this.find(key, 'list');
        if (!row) return 'OK';
        const [start, count] = this.slice(row.id, from, to);
        if (!count) { this.erase(row); return 'OK'; }
        const at = (offset: number) => storage.all<{position: number}>('SELECT position FROM lists WHERE key=? ORDER BY position LIMIT 1 OFFSET ?', row.id, offset)[0].position;
        storage.all('DELETE FROM lists WHERE key=? AND (position<? OR position>?)', row.id, at(start), at(start + count - 1));
        return 'OK';
      }

      case 'EVAL': {
        const count = integer(second);
        if (count < 0 || count > args.length - 2) throw Error("ERR Number of keys can't be greater than number of args");
        const seen = new Map<string, string>(); // what each value was read from, so its saved fingerprint can be used
        return runScript(key, args.slice(2, 2 + count), args.slice(2 + count), {
          call: command => {
            if (command[0]?.toUpperCase() === 'EVAL') throw Error('ERR a script cannot run another script');
            const reply = this.execute(command);
            if (command[0].toUpperCase() === 'GET' && typeof reply === 'string') seen.set(reply, command[1]);
            return reply;
          },
          sha1: value => {
            const source = seen.get(value);
            return source !== undefined && this.read(source) === value ? this.fingerprint(this.find(source)!, value) : sha1(value);
          },
        });
      }
    }
    throw Error(`ERR unknown command '${name}'`);
  }

  private set([key, value, ...options]: string[]) {
    let expires: number | null = null, when = '', keep = false;
    for (let index = 0; index < options.length; index++) {
      const option = options[index].toUpperCase();
      if (option === 'EX' || option === 'PX') {
        const life = integer(options[++index]) * (option === 'EX' ? 1000 : 1);
        if (expires !== null || life <= 0) throw Error("ERR invalid expire time in 'set' command");
        expires = this.now() + life;
      } else if ((option === 'NX' || option === 'XX') && !when) when = option;
      else if (option === 'KEEPTTL') keep = true;
      else throw syntax();
    }
    if (keep && expires !== null) throw syntax();
    if (when && Boolean(this.find(key)) !== (when === 'XX')) return null;
    this.write(key, value, expires, keep);
    return 'OK';
  }
  private scan([cursor, ...options]: string[]) {
    let match = '*', count = 10;
    for (let index = 0; index < options.length; index += 2) {
      const option = options[index].toUpperCase(), value = options[index + 1];
      if (option === 'MATCH' && value !== undefined) match = value;
      else if (option === 'COUNT') count = integer(value);
      else throw syntax();
    }
    if (count < 1) throw syntax();
    const rows = this.storage.all<{id: number; name: string}>(
      'SELECT id,name FROM keys WHERE id>? AND (expires IS NULL OR expires>?) AND name GLOB ? ORDER BY id LIMIT ?', integer(cursor), this.now(), match, count);
    return [rows.length < count ? '0' : String(rows[rows.length - 1].id), rows.map(row => row.name)];
  }
  private zadd([key, ...rest]: string[]) {
    const flags = new Set<string>();
    while (rest.length && ['NX', 'XX', 'LT', 'GT', 'CH'].includes(rest[0].toUpperCase())) flags.add(rest.shift()!.toUpperCase());
    if (!rest.length || rest.length % 2 || flags.has('NX') && (flags.has('XX') || flags.has('LT') || flags.has('GT')) || flags.has('LT') && flags.has('GT')) throw syntax();
    const pairs = Array.from({length: rest.length / 2}, (_, index) => ({value: score(rest[index * 2]), member: rest[index * 2 + 1]}));
    let id = this.find(key, 'zset')?.id, added = 0, changed = 0;
    for (const {value, member} of pairs) {
      const [old] = id === undefined ? [] : this.storage.all<{score: number}>('SELECT score FROM zsets WHERE key=? AND member=?', id, member);
      if (old ? flags.has('NX') || flags.has('LT') && value >= old.score || flags.has('GT') && value <= old.score || value === old.score : flags.has('XX')) continue;
      id ??= this.open(key, 'zset');
      this.storage.all('INSERT INTO zsets(key,member,score) VALUES(?,?,?) ON CONFLICT(key,member) DO UPDATE SET score=excluded.score', id, member, value);
      if (old) changed++; else added++;
    }
    return flags.has('CH') ? added + changed : added;
  }

  private putField(id: number, field: string, value: string) {
    const isNew = !this.storage.all('SELECT 1 FROM hashes WHERE key=? AND field=?', id, field).length;
    this.storage.all('INSERT INTO hashes(key,field,value) VALUES(?,?,?) ON CONFLICT(key,field) DO UPDATE SET value=excluded.value', id, field, value);
    return isNew ? 1 : 0;
  }
  private removeFrom(key: string, kind: Kind, column: 'field' | 'member', members: string[]) {
    const row = this.find(key, kind);
    if (!row) return 0;
    const removed = members.reduce((count, member) =>
      count + this.storage.all(`DELETE FROM ${tables[kind]} WHERE key=? AND ${column}=? RETURNING 1`, row.id, member).length, 0);
    if (removed) this.tidy(row);
    return removed;
  }
  private count(id: number) { return this.storage.all<{n: number}>('SELECT COUNT(*) AS n FROM lists WHERE key=?', id)[0].n; }
  /** Redis list positions (negative counts from the end) as a start and a length. */
  private slice(id: number, from: number, to: number): [number, number] {
    const length = this.count(id);
    const start = Math.max(0, from < 0 ? length + from : from), end = Math.min(length - 1, to < 0 ? length + to : to);
    return [start, Math.max(0, end - start + 1)];
  }
  private limit(options: string[]): [number, number] {
    if (!options.length) return [0, -1];
    if (options.length !== 3 || options[0].toUpperCase() !== 'LIMIT') throw syntax();
    return [Math.max(0, integer(options[1])), integer(options[2])];
  }
}
