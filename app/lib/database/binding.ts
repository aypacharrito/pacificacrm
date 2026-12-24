import {env} from 'cloudflare:workers';

type Namespace = {
  idFromName(name: string): unknown;
  get(id: unknown, options?: {locationHint: string}): {fetch(url: string, init: RequestInit): Promise<Response>};
};

/** Sends one request to Pacifica's database (worker/database.ts). Loaded only inside Cloudflare's runtime. */
export function databaseFetch(path: '/command' | '/export' | '/restore', body: unknown, signal?: AbortSignal) {
  const namespace = (env as {PACIFICA_DB?: Namespace}).PACIFICA_DB;
  if (!namespace) throw Error('The PACIFICA_DB binding is missing.');
  // The location is used once, when the database is first created: Western North America, next to the office.
  return namespace.get(namespace.idFromName('pacifica'), {locationHint: 'wnam'})
    .fetch('https://database.internal' + path, {method: 'POST', body: JSON.stringify(body), signal});
}
