import { adminPath } from './admin-path';

export function campPath(orgSlug: string, campSlug: string): string {
  return adminPath(orgSlug, `camps/${encodeURIComponent(campSlug)}`);
}
