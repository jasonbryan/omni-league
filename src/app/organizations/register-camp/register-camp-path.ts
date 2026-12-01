import { publicProgramPath } from '../public-program/public-program-path';

/** Built from the slugs and the session id, never copied from the current URL, which can carry other parameters or a fragment. */
export function registerCampPath(orgSlug: string, campSlug: string, sessionId?: string): string {
  const base = `/app${publicProgramPath('camp', orgSlug, campSlug)}/register`;
  return sessionId === undefined ? base : `${base}?session=${encodeURIComponent(sessionId)}`;
}
