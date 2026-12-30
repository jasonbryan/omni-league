import { vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { ProgramType } from './lib/programs';
import {
  archiveProgram,
  defaultDivision,
  insertDraftCamp,
  insertDraftLeague,
  insertDraftTraining,
} from './lib/tenantWrites';
import { CAMP_SLUGS, registrationWorld, TRAINING_SLUGS } from './registrationWorld.setup';

export const TYPES = ['league', 'tournament', 'camp', 'training'] as const;

/** Every published program of the world ends by this day, and nothing in it has begun by `OPEN_NOW`. */
export const AFTER_THE_LAST_DAY = '2030-09-10';

/** Noon UTC, when the date at UTC−12 has just begun. */
export const on = (date: string) => vi.setSystemTime(Date.parse(`${date}T12:00:00Z`));

/** Organization A with a published and a draft program of each type, that nobody is in. */
export async function archiveWorld() {
  const world = await registrationWorld();
  const { t, as, a, admin, gulf, draft, campId, trainingId } = world;
  const ids = await t.run(async (ctx) => {
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', a).eq('slug', 'coed-4s'),
      )
      .unique())!;
    const shared = { sport: 'beachVolleyball' as const, locationIds: league.locationIds };
    const draftLeagueId = await insertDraftLeague(ctx, a, {
      ...shared,
      name: 'Draft League',
      slug: 'draft-league',
      division: defaultDivision('beachVolleyball'),
    });
    const draftCampId = await insertDraftCamp(ctx, a, {
      ...shared,
      name: 'Draft Camp',
      slug: 'draft-camp',
      minimumAge: 9,
      maximumAge: 99,
    });
    const draftTrainingId = await insertDraftTraining(ctx, a, {
      ...shared,
      name: 'Draft Training',
      slug: 'draft-training',
      coachName: 'Dana Ruiz',
    });
    const programs: Record<'published' | 'draft', Record<ProgramType, Id<'programs'>>> = {
      published: {
        league: league.programId,
        tournament: (await ctx.db.get('tournaments', gulf))!.programId,
        camp: (await ctx.db.get('camps', campId))!.programId,
        training: (await ctx.db.get('trainings', trainingId))!.programId,
      },
      draft: {
        league: (await ctx.db.get('leagues', draftLeagueId))!.programId,
        tournament: (await ctx.db.get('tournaments', draft))!.programId,
        camp: (await ctx.db.get('camps', draftCampId))!.programId,
        training: (await ctx.db.get('trainings', draftTrainingId))!.programId,
      },
    };
    return { leagueId: league._id, draftLeagueId, draftCampId, draftTrainingId, programs };
  });
  const who = as(admin);
  const lists = async (withArchived?: boolean) => {
    const args = { organizationId: a, ...(withArchived !== undefined && { withArchived }) };
    const row = ({ programId, status }: { programId: Id<'programs'>; status: string }) => ({
      programId,
      status,
    });
    return {
      league: (await who.query(api.leagues.listForAdmin, args)).map(row),
      tournament: (await who.query(api.tournaments.listForOrganization, args)).map(row),
      camp: (await who.query(api.camps.listForOrganization, args)).map(row),
      training: (await who.query(api.trainings.listForOrganization, args)).map(row),
    };
  };
  return {
    ...world,
    ...ids,
    lists,
    archive: (programId: Id<'programs'>, caller = who) =>
      caller.mutation(api.programs.archive, { programId }),
    restore: (programId: Id<'programs'>, caller = who) =>
      caller.mutation(api.programs.restore, { programId }),
    /** Archives whoever is in the program, which the mutation would refuse. */
    archiveAnyway: (programId: Id<'programs'>) =>
      t.run(async (ctx) => archiveProgram(ctx, (await ctx.db.get('programs', programId))!)),
    programOf: (programId: Id<'programs'>) => t.run((ctx) => ctx.db.get('programs', programId)),
    /** Every row of every table an archive could reach. */
    rows: () =>
      t.run(async (ctx) => ({
        organizations: await ctx.db.query('organizations').collect(),
        programs: await ctx.db.query('programs').collect(),
        leagues: await ctx.db.query('leagues').collect(),
        seasons: await ctx.db.query('seasons').collect(),
        tournaments: await ctx.db.query('tournaments').collect(),
        camps: await ctx.db.query('camps').collect(),
        trainings: await ctx.db.query('trainings').collect(),
        sportLocations: (await ctx.db.query('sportLocations').collect()).map(
          ({ organizationId, sport, locationId, leagueCount }) => ({
            organizationId,
            sport,
            locationId,
            leagueCount,
          }),
        ),
      })),
  };
}

export type ArchiveWorld = Awaited<ReturnType<typeof archiveWorld>>;

/** What a signed-out visitor can ask that names a program of the type, each a name and its answer. */
export async function publicAnswers(
  { t, sessionId }: ArchiveWorld,
  type: ProgramType,
): Promise<Record<string, unknown>> {
  const orgSlug = 'org-a';
  const list = { organizationSlug: orgSlug, page: 1 };
  const all = { withCamps: true, withTraining: true };
  const shared = {
    'search.programsBrowse': await t.query(api.search.programsBrowse, { page: 1, type, ...all }),
  };
  const search = async (q: string) => ({
    'search.programs': await t.query(api.search.programs, { q, type, ...all }),
  });
  switch (type) {
    case 'league': {
      const league = { orgSlug, leagueSlug: 'coed-4s' };
      const season = { ...league, seasonSlug: 'summer-2030' };
      return {
        ...shared,
        ...(await search('coed 4s')),
        'search.leagues': await t.query(api.search.leagues, { q: 'coed 4s' }),
        'search.leaguesBySport': await t.query(api.search.leaguesBySport, {
          sport: 'beachVolleyball',
          page: 1,
        }),
        'leagues.getPublicPage': await t.query(api.leagues.getPublicPage, league),
        'seasons.listPublic': await t.query(api.seasons.listPublic, { ...league, page: 1 }),
        'seasons.getPublicPage': await t.query(api.seasons.getPublicPage, season),
        'seasons.getForRegistration': await t.query(api.seasons.getForRegistration, season),
        'seasons.listOpenForOrganization': await t.query(api.seasons.listOpenForOrganization, {
          orgSlug,
        }),
        'teams.listPublic': await t.query(api.teams.listPublic, { ...season, page: 1 }),
        'leagueGames.listPublic': await t.query(api.leagueGames.listPublic, season),
        'leagueStandings.forSeason': await t.query(api.leagueStandings.forSeason, season),
        'organizations.listPublicLeagues': await t.query(api.organizations.listPublicLeagues, {
          slug: orgSlug,
          page: 1,
        }),
        'organizations.listPublicLeagueFacets': await t.query(
          api.organizations.listPublicLeagueFacets,
          { slug: orgSlug },
        ),
        'search.organizations': await t.query(api.search.organizations, { page: 1 }),
        'organizations.getPublicPage': await t.query(api.organizations.getPublicPage, {
          slug: orgSlug,
        }),
      };
    }
    case 'tournament': {
      const slugs = { orgSlug, tournamentSlug: 'gulf-coast-beach-open' };
      return {
        ...shared,
        ...(await search('gulf coast beach')),
        'tournaments.getPublicPage': await t.query(api.tournaments.getPublicPage, slugs),
        'tournaments.getForRegistration': await t.query(api.tournaments.getForRegistration, slugs),
        'tournaments.listPublic': await t.query(api.tournaments.listPublic, list),
        'tournaments.listOpenForOrganization': await t.query(
          api.tournaments.listOpenForOrganization,
          { organizationSlug: orgSlug },
        ),
      };
    }
    case 'camp':
      return {
        ...shared,
        ...(await search('gulf skills')),
        'camps.getPublicPage': await t.query(api.camps.getPublicPage, CAMP_SLUGS),
        'camps.listPublic': await t.query(api.camps.listPublic, list),
        'camps.listOpenForOrganization': await t.query(api.camps.listOpenForOrganization, {
          organizationSlug: orgSlug,
        }),
        'campRegistrations.getForRegistration': await t.query(
          api.campRegistrations.getForRegistration,
          { ...CAMP_SLUGS, sessionId },
        ),
      };
    case 'training':
      return {
        ...shared,
        ...(await search('serving clinic')),
        'trainings.getPublicPage': await t.query(api.trainings.getPublicPage, TRAINING_SLUGS),
        'trainings.listPublic': await t.query(api.trainings.listPublic, list),
        'trainingRegistrations.getForRegistration': await t.query(
          api.trainingRegistrations.getForRegistration,
          TRAINING_SLUGS,
        ),
      };
  }
}
