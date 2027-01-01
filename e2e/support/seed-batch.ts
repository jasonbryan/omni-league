import { convexRun } from './convex';
import { seasonArgs, type SeasonSeed, type TenantArgs } from './tenant';
import type { TestUser } from './users';

export interface BatchTeam {
  leagueSlug: string;
  seasonSlug: string;
  name: string;
  captainEmail: string;
  playerEmails?: string[];
  invites?: { email: string; expiresAt: number; token?: string }[];
  minors?: { guardianEmail: string; minorName: string }[];
}

export interface SeedBatch {
  tenant?: TenantArgs;
  organizationSlug?: string;
  users?: TestUser[];
  accounts?: TestUser[];
  memberships?: {
    email: string;
    role: 'owner' | 'admin' | 'assigned';
    leagueSlugs?: string[];
  }[];
  seasons?: (SeasonSeed & { leagueSlug: string })[];
  teams?: BatchTeam[];
  waitlist?: { leagueSlug: string; seasonSlug: string; teamName: string; captainEmail: string }[];
  freeAgents?: { leagueSlug: string; seasonSlug: string; email: string }[];
}

const LISTS = [
  'users',
  'accounts',
  'memberships',
  'seasons',
  'teams',
  'waitlist',
  'freeAgents',
] as const;

function mergeBatches(...parts: SeedBatch[]): SeedBatch {
  const merged: SeedBatch = {};
  for (const part of parts) {
    if (part.tenant) merged.tenant = part.tenant;
    if (part.organizationSlug !== undefined) merged.organizationSlug = part.organizationSlug;
    for (const key of LISTS) {
      const items = part[key];
      if (items) (merged[key] as unknown[]) = [...((merged[key] as unknown[]) ?? []), ...items];
    }
  }
  return merged;
}

export async function seedBatch(...parts: SeedBatch[]): Promise<{ teamIds: string[] }> {
  const batch = mergeBatches(...parts);
  const { teamIds } = (await convexRun('testing:seedBatch', {
    ...batch,
    accounts: batch.accounts?.map(({ name, email }) => ({ name, email })),
    seasons: batch.seasons?.map(({ leagueSlug, ...season }) => ({
      leagueSlug,
      ...seasonArgs(season),
    })),
  })) as { teamIds: string[] };
  return { teamIds };
}
