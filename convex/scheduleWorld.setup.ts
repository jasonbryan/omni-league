/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { expect, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { LeagueGameValues } from './lib/leagueGameInput';
import { feesOf } from './lib/priceWrites';
import { addRosterEntry, insertTeamWithCaptain } from './lib/rosterWrites';
import { insertSeason, insertTenant } from './lib/tenantWrites';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import { tournamentWorld, type Person } from './tournamentWorld.setup';

export const SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'current-season' };
const DATES = {
  startDate: '2027-03-01',
  endDate: '2027-05-31',
  registrationDeadline: '2027-02-22',
};
const SEASON = { ...DATES, playersPerSide: 4, minimumRosterSize: 4 };
const NAMES = ['Shore Thing', 'Sandstorm', 'Tide Pool', 'Driftline', 'Sunburnt'] as const;
export type TeamName = (typeof NAMES)[number];

/** Noon UTC, when the date at UTC−12 has just begun. */
export const on = (date: string) => vi.setSystemTime(Date.parse(`${date}T12:00:00Z`));

/** A season of five teams, Sunburnt the only one not confirmed, and `player` a teammate of Shore Thing's captain. With `fees`, the organization owes the fee of every entry of the seasons, so each is active. */
export async function scheduleWorld({
  fees = false,
  transactionLimits = false,
}: { fees?: boolean; transactionLimits?: boolean } = {}) {
  const world = await tournamentWorld({ transactionLimits });
  const { t, as, captain, player, admin } = world;
  const made = await t.run(async (ctx) => {
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', world.a).eq('slug', 'coed-4s'),
      )
      .unique())!;
    const seasonNamed = async (name: string, slug: string, status: 'draft' | 'published') =>
      (await ctx.db.get(
        'seasons',
        await insertSeason(
          ctx,
          league,
          { ...SEASON, name, slug, ...(fees && { fees: feesOf(TEST_FEE_SETTINGS) }) },
          status,
        ),
      ))!;
    const season = await seasonNamed('Current season', 'current-season', 'published');
    const draftSeason = await seasonNamed('Draft season', 'draft-season', 'draft');
    const otherSeason = await seasonNamed('Fall season', 'fall-season', 'published');
    const teamIn = async (parent: Doc<'seasons'>, name: string, captainUserId: Id<'users'>) =>
      insertTeamWithCaptain(ctx, parent, { name, captainUserId });
    const captainOf = async (name: string): Promise<Person> => {
      const authUserId = `auth-${name}`;
      const userId = await ctx.db.insert('users', { authUserId, name, adultConfirmedAt: 1 });
      return { name, authUserId, userId };
    };
    const teams = {} as Record<TeamName, Id<'teams'>>;
    const captains = {} as Record<TeamName, Person>;
    for (const name of NAMES) {
      captains[name] = name === 'Shore Thing' ? captain : await captainOf(name);
      teams[name] = await teamIn(season, name, captains[name].userId);
      if (name !== 'Sunburnt') await ctx.db.patch('teams', teams[name], { confirmedAt: 1 });
    }
    await addRosterEntry(ctx, (await ctx.db.get('teams', teams['Shore Thing']))!, {
      userId: player.userId,
      source: 'invite',
      addedByUserId: player.userId,
    });
    await ctx.db.patch('teams', teams['Shore Thing'], { confirmedAt: 1 });
    const draftTeams = [
      await teamIn(draftSeason, 'Draft A', captain.userId),
      await teamIn(draftSeason, 'Draft B', player.userId),
    ];
    const elsewhere = await insertTenant(ctx, {
      organization: { name: 'Org C', slug: 'org-c' },
      locations: [{ name: 'C Beach', address: '3 C St' }],
      leagues: [],
    });
    return {
      league,
      season: season._id,
      draftSeason: draftSeason._id,
      teams,
      captains,
      draftTeams,
      otherSeasonTeam: await teamIn(otherSeason, 'Fall Team', captain.userId),
      tournamentTeam: await ctx.db.insert('teams', {
        organizationId: world.a,
        tournamentId: world.gulf,
        name: 'Beach Bombers',
        sortName: 'beach bombers',
        captainUserId: captain.userId,
        rosterCount: 1,
        pendingInviteCount: 0,
        createdAt: 1,
      }),
      foreignTeam: await ctx.db.insert('teams', {
        organizationId: world.b,
        name: 'Foreign Team',
        sortName: 'foreign team',
        captainUserId: captain.userId,
        rosterCount: 1,
        pendingInviteCount: 0,
        createdAt: 1,
      }),
      foreignLocation: (await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', elsewhere))
        .first())!._id,
    };
  });
  const { league, season, teams } = made;
  const organizer = as(world.leagueOrganizer);
  const gameOf = (
    teamA: TeamName,
    teamB: TeamName,
    date: string,
    startTime = '18:00',
  ): LeagueGameValues => ({
    teamAId: teams[teamA],
    teamBId: teams[teamB],
    date,
    startTime,
    locationId: league.locationIds[0],
  });
  const add = async (...game: Parameters<typeof gameOf>) =>
    (await organizer.mutation(api.leagueGames.create, { seasonId: season, ...gameOf(...game) }))
      .gameId;
  const publish = (expected: number) =>
    organizer.mutation(api.leagueGames.publishSchedule, { seasonId: season, expected });
  const list = () => organizer.query(api.leagueGames.listForOrganizer, { seasonId: season });
  const stored = (gameId: Id<'leagueGames'>) =>
    t.run(async (ctx) => ctx.db.get('leagueGames', gameId));
  const cutoff = async () =>
    (await t.run((ctx) => ctx.db.get('seasons', season)))!.earliestPublishedGameDate;
  return {
    ...world,
    ...made,
    admin,
    organizer,
    gameOf,
    add,
    /** A published game, on its own in the season. */
    addPublished: async (...game: Parameters<typeof gameOf>) => {
      const gameId = await add(...game);
      await publish(1);
      return gameId;
    },
    publish,
    list,
    stored,
    cutoff,
  };
}

export const refusalOf = async (call: Promise<unknown>): Promise<unknown> => {
  const failure: unknown = await call.then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(ConvexError);
  return (failure as ConvexError<Record<string, string>>).data;
};

export type ScheduleWorld = Awaited<ReturnType<typeof scheduleWorld>>;
