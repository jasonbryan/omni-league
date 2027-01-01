import { adminPath } from './admin-path';

export function tournamentPath(orgSlug: string, tournamentSlug: string): string {
  return adminPath(orgSlug, `tournaments/${encodeURIComponent(tournamentSlug)}`);
}
