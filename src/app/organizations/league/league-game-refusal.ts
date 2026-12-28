import { ConvexError } from 'convex/values';

/** What a function on a season's games refused, or `null` for any other failure. */
export function refusalOf(failure: unknown): { code: string; message: string } | null {
  if (!(failure instanceof ConvexError)) return null;
  const { code, message } = failure.data as Record<string, unknown>;
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null;
}

export const refusalMessageOf = (failure: unknown): string | null =>
  refusalOf(failure)?.message ?? null;
