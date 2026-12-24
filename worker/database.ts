import {Database, type SavedRecord} from '../app/lib/database/engine';

type DurableObjectState = {storage: {
  sql: {exec(query: string, ...values: unknown[]): {toArray(): unknown[]}};
  transactionSync<T>(work: () => T): T;
}};

/**
 * Holds Pacifica's database in Cloudflare. This is the only file that knows about Durable Objects: the commands and
 * tables live in app/lib/database/engine.ts and need nothing but SQLite, so another host only replaces this wrapper.
 *
 * It has no public address. Only Pacifica's own Worker can reach it, through the PACIFICA_DB binding, and it answers in
 * the same {result} or {error} form as the Redis service it replaced.
 */
export class PacificaDatabase {
  private readonly database: Database;
  constructor(state: DurableObjectState) {
    this.database = new Database({
      all: (query, ...values) => state.storage.sql.exec(query, ...values).toArray() as never,
      transaction: work => state.storage.transactionSync(work),
    });
  }
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      const body = await request.json();
      if (path === '/command') return Response.json({result: this.database.run(body)});
      if (path === '/export') return Response.json({result: this.database.exportPage(Number((body as {cursor?: number}).cursor) || 0)});
      if (path === '/restore') return Response.json({result: this.database.restore(body as SavedRecord[])});
      return Response.json({error: 'ERR unknown request'}, {status: 404});
    } catch (error) {
      return Response.json({error: error instanceof Error ? error.message : 'ERR database failed'}, {status: 400});
    }
  }
}
