import type { RawGetResponse } from './raw-get';

export function cameFromNetlify(response: Pick<RawGetResponse, 'headers'>): boolean {
  const server = response.headers['server'];
  return typeof server === 'string' && server.toLowerCase() === 'netlify';
}
