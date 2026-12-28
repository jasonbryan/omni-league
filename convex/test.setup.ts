/// <reference types="vite/client" />
import type { TestConvex } from 'convex-test';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { defaultDivision, programEndFields } from './lib/tenantWrites';
import type schema from './schema';
import type { Sport } from './lib/sports';
// The docs' "./**/!(*.*.*)*.*s" pattern matches nothing on Vite 8.
export const modules = import.meta.glob(['./**/*.{js,ts}', '!./**/*.*.{js,ts}']);

export async function setTeamCounts(
  t: { run: TestConvex<typeof schema>['run'] },
  counts: Record<string, { teamCount: number; waitlistCount?: number }>,
): Promise<void> {
  await t.run(async (ctx) => {
    for (const season of await ctx.db.query('seasons').collect()) {
      const count = counts[season.slug];
      if (count) await ctx.db.patch('seasons', season._id, count);
    }
  });
}

export function organizationRequiredFields(name: string) {
  return {
    sortName: name.toLowerCase(),
    hasPublishedLeague: false,
    leagueCount: 0,
    draftLeagueCount: 0,
    locationCount: 0,
    staffCount: 0,
    pendingInviteCount: 0,
    sportLeagueCounts: {},
    sportLocationCounts: {},
  };
}

export function leagueRequiredFields(sport: Sport, name: string) {
  return { ...defaultDivision(sport), searchText: name };
}

export function tournamentProgramFields(
  organizationId: Id<'organizations'>,
  slug: string,
  endDate?: string,
) {
  return {
    ...defaultDivision('soccer'),
    organizationId,
    type: 'tournament' as const,
    name: slug,
    sortName: slug,
    slug,
    searchText: slug,
    sport: 'soccer' as const,
    status: 'published' as const,
    locationIds: [],
    ...programEndFields('tournament', endDate),
  };
}

export function insertTournamentProgram(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  name: string,
  slug: string,
  endDate?: string,
): Promise<Id<'programs'>> {
  return ctx.db.insert('programs', {
    ...tournamentProgramFields(organizationId, slug, endDate),
    name,
  });
}

export function insertCampProgram(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  name: string,
  slug: string,
  endDate?: string,
): Promise<Id<'programs'>> {
  return ctx.db.insert('programs', {
    ...tournamentProgramFields(organizationId, slug),
    ...programEndFields('camp', endDate),
    type: 'camp',
    name,
  });
}

export function insertTrainingProgram(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  name: string,
  slug: string,
  endDate?: string,
): Promise<Id<'programs'>> {
  return ctx.db.insert('programs', {
    ...tournamentProgramFields(organizationId, slug),
    ...programEndFields('training', endDate),
    type: 'training',
    name,
  });
}

type SeededLeague = Omit<Doc<'leagues'>, '_id' | '_creationTime' | 'programId'>;

export async function insertLeagueWithProgram(
  ctx: Pick<MutationCtx, 'db'>,
  input: Omit<SeededLeague, 'status' | 'sortName' | 'publishedSeasonCount'> &
    Partial<Pick<SeededLeague, 'status' | 'sortName' | 'publishedSeasonCount'>>,
): Promise<Id<'leagues'>> {
  const league = {
    publishedSeasonCount: 0,
    ...input,
    status: input.status ?? 'published',
    sortName: input.sortName ?? input.name.toLowerCase(),
  };
  const programId = await ctx.db.insert('programs', {
    organizationId: league.organizationId,
    type: 'league',
    name: league.name,
    sortName: league.name.toLowerCase(),
    slug: league.slug,
    sport: league.sport,
    status: league.status,
    locationIds: league.locationIds,
    gender: league.gender,
    playersPerSide: league.playersPerSide,
    level: league.level,
    customLevelId: league.customLevelId,
    ageGroup: league.ageGroup,
    searchText: league.searchText,
    current: true,
  });
  const leagueId = await ctx.db.insert('leagues', { ...league, programId });
  await ctx.db.patch('programs', programId, { leagueId });
  return leagueId;
}

/** What an insert takes to write a stored row again. */
export function fieldsOf<Row extends { _id: unknown; _creationTime: number }>(
  row: Row,
): Omit<Row, '_id' | '_creationTime'> {
  const fields: Partial<Row> = { ...row };
  delete fields._id;
  delete fields._creationTime;
  return fields as Omit<Row, '_id' | '_creationTime'>;
}
