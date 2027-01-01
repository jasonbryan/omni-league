import type { Score } from '../../convex/lib/sports';
import { convexRun } from './convex';
import type { Tenant } from './tenant';

export type SeededResult = { score: Score } | { forfeitSide: 0 | 1 };

export async function seedResult(
  tenant: Tenant,
  tournamentSlug: string,
  game: { stage?: 'bracket' | 'losers' | 'grandFinal'; round: number; slot: number },
  result: SeededResult,
): Promise<void> {
  await convexRun('testing:seedTournamentResult', {
    organizationSlug: tenant.slug,
    tournamentSlug,
    ...game,
    ...result,
  });
}
