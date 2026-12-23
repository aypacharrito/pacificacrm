# Pacifica's database

Pacifica saves everything in its own database on Cloudflare: one [SQLite-backed Durable Object](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), reached only by Pacifica's Worker through the `PACIFICA_DB` binding. It replaced Upstash Redis in December 2026.

| File | What it does |
|---|---|
| `app/lib/workspace-redis.ts` | The one door every feature uses: `workspaceRedis([...command])`. Its shape did not change. |
| `app/lib/database/engine.ts` | The commands and tables. Needs only SQLite. |
| `app/lib/database/script.ts` | Runs the short atomic scripts sent with `EVAL`. Anything outside the supported part of Lua is refused before data changes. |
| `app/lib/database/binding.ts`, `worker/database.ts` | The only two files that know about Cloudflare. |

`PACIFICA_DATABASE=cloudflare` turns it on. `scripts/configure-pacifica-cloudflare.mjs` sets that for each release. Without it, the older `KV_REST_API_*` / `UPSTASH_REDIS_REST_*` settings are used.

Differences from Redis: a script that fails changes nothing at all, and there is no command that empties the database.

## Backups

- Cloudflare can return the database to any moment in the last 30 days ([point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)).
- A full copy: set `PACIFICA_DATABASE_COPY_KEY` (32+ random characters) on the Worker, run `node scripts/database-copy.mjs export backup.ndjson`, then remove the key. The file contains customer data.
- `restore` puts a copy back. It never replaces a record that already exists.

## Moving to another host, such as AWS

1. Export, as above.
2. Run `engine.ts` over SQLite there (`tests/database-helper.mjs` is a working example on plain Node), or load the records into any Redis: names and values are the same ones Redis would hold.
3. Replace `binding.ts`, or point the `UPSTASH_REDIS_REST_*` settings at a service that speaks the same REST form, and restore the copy.

Keep `WORKSPACE_ENCRYPTION_KEY`, `PACIFICA_CONNECTED_ENCRYPTION_KEY` and the other encryption keys: sealed records can't be read without them.

## Never

- Remove or rename `PacificaDatabase`, `PACIFICA_DB`, the name `pacifica` in `binding.ts`, or the `pacifica-database-v1` migration. The database is found by them.
