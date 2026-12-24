import {DatabaseSync} from 'node:sqlite';
import {Database} from '../app/lib/database/engine.ts';

/** Pacifica's database engine over Node's own SQLite: the same engine, without Cloudflare. */
export function openDatabase(now) {
  const sqlite = new DatabaseSync(':memory:');
  const statements = new Map();
  return new Database({
    all(query, ...values) {
      if (!statements.has(query)) statements.set(query, sqlite.prepare(query));
      return statements.get(query).all(...values);
    },
    transaction(work) {
      sqlite.exec('BEGIN');
      try { const result = work(); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  }, now);
}
