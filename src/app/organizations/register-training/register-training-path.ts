import { publicProgramPath } from '../public-program/public-program-path';

export function registerTrainingPath(
  orgSlug: string,
  trainingSlug: string,
  classId?: string,
): string {
  const path = `/app${publicProgramPath('training', orgSlug, trainingSlug)}/register`;
  return classId === undefined ? path : `${path}?${CLASS_QUERY}=${encodeURIComponent(classId)}`;
}

export const CLASS_QUERY = 'class';
