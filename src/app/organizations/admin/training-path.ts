import { adminPath } from './admin-path';

export function trainingPath(orgSlug: string, trainingSlug: string): string {
  return adminPath(orgSlug, `training/${encodeURIComponent(trainingSlug)}`);
}
