import { publicProgramPath } from '../public-program/public-program-path';

/** Built from the slugs, never copied from the current URL, which can carry other parameters or a fragment. */
export function registerTrainingPath(
  orgSlug: string,
  trainingSlug: string,
  classId?: string,
): string {
  const path = `/app${publicProgramPath('training', orgSlug, trainingSlug)}/register`;
  return classId === undefined ? path : `${path}?${CLASS_QUERY}=${encodeURIComponent(classId)}`;
}

export const CLASS_QUERY = 'class';
