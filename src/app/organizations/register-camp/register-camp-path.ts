import { publicProgramPath } from '../public-program/public-program-path';

export function registerCampPath(orgSlug: string, campSlug: string, sessionId?: string): string {
  const base = `/app${publicProgramPath('camp', orgSlug, campSlug)}/register`;
  return sessionId === undefined ? base : `${base}?session=${encodeURIComponent(sessionId)}`;
}
