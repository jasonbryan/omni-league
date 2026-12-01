import type { RawGetResponse } from './raw-get';

/**
 * Netlify merges repeated slashes in the path before the edge function runs, so a `//` path never
 * reaches the handler there. A host in front of the local SSR server (`E2E_BASE_URL` on a
 * `localhost` port) sends no `server: Netlify` header and passes the path on unchanged.
 */
export function cameFromNetlify(response: Pick<RawGetResponse, 'headers'>): boolean {
  const server = response.headers['server'];
  return typeof server === 'string' && server.toLowerCase() === 'netlify';
}
