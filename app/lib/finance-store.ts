import { randomUUID } from 'node:crypto';
import { transition, emptyBook, FinanceError, type Book, type Command } from './finance';
import {
  workspaceEncryptionKey,
  isSealedWorkspace,
  sealWorkspaceRecord,
  openWorkspaceRecord,
} from './workspace-crypto';
import directory from './finance-directory.json';

type Send = (command: (string | number)[]) => Promise<unknown>;
const cas = `
 if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] then return 0 end
 redis.call('SET',KEYS[1],ARGV[2],'EX',2592000)
 return 1`;
export async function financeStore(workspace: string, admin: boolean, send: Send) {
  const enc = workspaceEncryptionKey();
  if (!enc || !workspace) throw Error('Unavailable');
  const key = 'pacifica:finance:sim:v1:' + (admin ? 'admin:' : 'dealer:') + workspace;
  const raw = await send(['GET', key]);
  if (raw !== null && (typeof raw !== 'string' || !isSealedWorkspace(raw)))
    throw Error('Storage unavailable');
  const book: Book = raw ? JSON.parse(openWorkspaceRecord(raw, key, enc)) : emptyBook();
  return {
    read: () => book,
    apply: async (revision: string, command: Command) => {
      if (revision !== book.revision)
        throw new FinanceError('Record changed. Refresh to check the latest status.');
      const next = transition(book, command, Date.now(), randomUUID(), admin, directory.length);
      const data = JSON.stringify(next);
      if (Buffer.byteLength(data) > 700000)
        throw new FinanceError('Test storage full. Remove a finished test case.');
      if ((await send(['EVAL', cas, 1, key, raw || '', sealWorkspaceRecord(data, key, enc)])) !== 1)
        throw new FinanceError('Another change was saved. Refresh before continuing.');
      return next;
    },
  };
}
