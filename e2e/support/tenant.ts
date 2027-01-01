import { randomBytes } from 'node:crypto';
import { addCalendarDays, dateAtUtcMinus12 } from '../../convex/lib/registration';
import { convexRun } from './convex';
import { seedTournament, type TournamentSeed } from './tournament';

export type Sport = 'beachVolleyball' | 'soccer' | 'softball';

export const SPORT_NAMES: Record<Sport, string> = {
  beachVolleyball: 'Beach volleyball',
  soccer: 'Soccer',
  softball: 'Softball',
};

export interface DivisionSeed {
  gender: 'coed' | 'mens' | 'womens';
  playersPerSide: number;
  level: 'rec' | 'b' | 'bb' | 'a' | 'aa' | 'open' | 'intermediate' | 'competitive';
  ageGroup: 'adult' | 'over30' | 'over35' | 'over40' | 'over50' | 'over55' | 'over60' | 'u10';
  minimumRosterSize?: number;
}

export interface LeagueSeed {
  name: string;
  sport: Sport;
  locations: string[];
  status?: 'draft' | 'published';
  division?: DivisionSeed;
}

export interface TenantSeed {
  cityState?: string;
  name?: string;
  locations?: { name: string; address: string }[];
  leagues?: LeagueSeed[];
  tournaments?: TournamentSeed[];
}

export interface Tenant {
  name: string;
  slug: string;
  path: string;
  locations: { name: string; address: string }[];
  leagues: LeagueSeed[];
}

const byName = <T extends { name: string }>(items: T[]): T[] =>
  [...items].sort((a, b) => {
    const [x, y] = [a.name.toLowerCase(), b.name.toLowerCase()];
    return x < y ? -1 : x > y ? 1 : 0;
  });

export interface TenantArgs {
  organization: { name: string; slug: string; cityState?: string };
  locations: { name: string; address: string }[];
  leagues: LeagueSeed[];
}

export function newTenant(seed: TenantSeed = {}): { tenant: Tenant; args: TenantArgs } {
  const id = randomBytes(4).toString('hex');
  const name = `${seed.name ?? 'E2E Org'} ${id}`;
  const slug = `e2e-${id}`;
  const locations = seed.locations ?? [];
  const leagues = seed.leagues ?? [];
  const organization = {
    name,
    slug,
    ...(seed.cityState !== undefined && { cityState: seed.cityState }),
  };
  return {
    tenant: {
      name,
      slug,
      path: `/organizations/${slug}`,
      locations: byName(locations),
      leagues: byName(leagues),
    },
    args: { organization, locations, leagues },
  };
}

export async function seedTenant(seed: TenantSeed = {}): Promise<Tenant> {
  const { tenant, args } = newTenant(seed);
  await convexRun('testing:seedLeague', { ...args });
  for (const tournament of seed.tournaments ?? []) await seedTournament(tenant, tournament);
  return tenant;
}

export async function connectAccount(tenant: Tenant): Promise<void> {
  await convexRun('testing:seedConnectedAccount', { organizationSlug: tenant.slug });
}

export function numberedLocations(count: number): { name: string; address: string }[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `Location ${String(i + 1).padStart(2, '0')}`,
    address: `${i + 1} Test Road, Corpus Christi, TX 78412`,
  }));
}

export interface SeasonSeed {
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  registrationDeadline?: string;
  playersPerSide?: number;
  minimumRosterSize?: number;
  maxTeams?: number;
  maxRosterSize?: number;
  teamPriceCents?: number;
  playerPriceCents?: number;
  status?: 'draft' | 'published';
}

export function seasonArgs(season: SeasonSeed) {
  return {
    name: season.name,
    slug: season.slug,
    startDate: season.startDate,
    endDate: season.endDate,
    registrationDeadline: season.registrationDeadline ?? '2025-12-01',
    playersPerSide: season.playersPerSide ?? 4,
    minimumRosterSize: season.minimumRosterSize ?? season.playersPerSide ?? 4,
    ...(season.maxTeams !== undefined && { maxTeams: season.maxTeams }),
    ...(season.maxRosterSize !== undefined && { maxRosterSize: season.maxRosterSize }),
    ...(season.teamPriceCents !== undefined && { teamPriceCents: season.teamPriceCents }),
    ...(season.playerPriceCents !== undefined && { playerPriceCents: season.playerPriceCents }),
    status: season.status ?? 'published',
  };
}

export function numberedSeasons(count: number): SeasonSeed[] {
  return Array.from({ length: count }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    const year = 2026 + Math.floor(i / 12);
    const month = String((i % 12) + 1).padStart(2, '0');
    return {
      name: `Season ${n}`,
      slug: `season-${n}`,
      startDate: `${year}-${month}-01`,
      endDate: `${year}-${month}-28`,
    };
  });
}

export async function seedSeasons(
  tenant: Tenant,
  leagueSlug: string,
  seasons: SeasonSeed[],
): Promise<void> {
  await convexRun('testing:seedSeasons', {
    organizationSlug: tenant.slug,
    leagueSlug,
    seasons: seasons.map(seasonArgs),
  });
}

export function tallLocations(): { name: string; address: string }[] {
  return numberedLocations(5).map((location, i) => ({
    ...location,
    address:
      `${location.address}, Building ${i + 1}, Suite ${i + 1}00, at the north gate of the ` +
      'Corpus Christi Municipal Recreation District grounds, past the visitor parking lot',
  }));
}

export function dateFromToday(days: number): string {
  return addCalendarDays(dateAtUtcMinus12(Date.now()), days);
}
