import type { Score } from '../../convex/lib/sports';
import { convexRun } from './convex';
import type { Tenant } from './tenant';

export async function seedPoolsStructure(tenant: Tenant, tournamentSlug: string): Promise<void> {
  await convexRun('testing:setTournamentStructure', {
    organizationSlug: tenant.slug,
    tournamentSlug,
    structure: 'pools',
  });
}

export async function seedPoolPlay(
  tenant: Tenant,
  tournamentSlug: string,
  poolCount: number,
): Promise<void> {
  await convexRun('testing:seedTournamentPools', {
    organizationSlug: tenant.slug,
    tournamentSlug,
    poolCount,
  });
}

type SeededPoolResult = { score: Score } | { forfeitTeamName: string };

export async function seedPoolResult(
  tenant: Tenant,
  tournamentSlug: string,
  teams: readonly [string, string],
  result: SeededPoolResult,
): Promise<void> {
  await convexRun('testing:seedPoolResult', {
    organizationSlug: tenant.slug,
    tournamentSlug,
    teams: [...teams],
    ...result,
  });
}

export async function seedPoolBracket(
  tenant: Tenant,
  tournamentSlug: string,
  advancePerPool: number,
): Promise<void> {
  await convexRun('testing:seedPoolBracket', {
    organizationSlug: tenant.slug,
    tournamentSlug,
    advancePerPool,
  });
}
