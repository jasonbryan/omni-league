import { organizationPath } from '../organization-path';
import type { PublicProgramType } from './public-program-names';

const SEGMENTS: Record<PublicProgramType, string> = {
  tournament: 'tournaments',
  camp: 'camps',
  training: 'training',
};

/** Built from the slugs, never copied from the current URL, which can carry a query string or a fragment. */
export function publicProgramPath(type: PublicProgramType, orgSlug: string, slug: string): string {
  return `${organizationPath(orgSlug)}/${SEGMENTS[type]}/${encodeURIComponent(slug)}`;
}
