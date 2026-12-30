/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AFTER_THE_LAST_DAY,
  archiveWorld,
  on,
  publicAnswers,
  TYPES,
  type ArchiveWorld,
} from './archiveWorld.setup';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { ARCHIVE_REFUSALS } from './lib/archiveInput';
import { insertCampRegistration } from './lib/campRegistrationWrites';
import { insertCampWaitlistEntry } from './lib/campWaitlistWrites';
import type { Participant } from './lib/individualRegistration';
import { hashInviteToken } from './lib/inviteToken';
import { saveGameResult } from './lib/leagueGameWrites';
import { outcomeOfScore } from './lib/leagueResults';
import type { ProgramType } from './lib/programs';
import {
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
} from './lib/rosterWrites';
import type { Score } from './lib/sports';
import { saveStatLines } from './lib/statLineWrites';
import { archiveProgram, insertDraftTournament, insertSeason } from './lib/tenantWrites';
import {
  insertTrainingClassRegistration,
  insertTrainingSeriesRegistration,
} from './lib/trainingRegistrationWrites';
import { insertTrainingWaitlistEntry } from './lib/trainingWaitlistWrites';
import {
  checkoutEvent,
  deliver,
  homePayment,
  refundEvent,
  refusal,
  stubPaymentEnv,
} from './paymentWorld.setup';
import { CHECKOUT_SUBJECTS, checkoutWorld, type CheckoutSubject } from './registrationWorld.setup';
import { NEW_TOURNAMENT, OPEN_NOW } from './tournamentWorld.setup';

const NAMES: Record<ProgramType, string> = {
  league: 'Coed 4s',
  tournament: 'Gulf Coast Beach Open',
  camp: 'Gulf Skills Camp',
  training: 'Serving Clinic',
};

const PROGRAM_OF_SUBJECT: Record<CheckoutSubject, ProgramType> = {
  season: 'league',
  'free agent': 'league',
  tournament: 'tournament',
  camp: 'camp',
  series: 'training',
  class: 'training',
};

const SELF: Participant = { kind: 'self' };
const SCORE: Score = { kind: 'sets', sets: [{ a: 21, b: 17 }] };

beforeEach(() => {
  vi.useFakeTimers({ now: OPEN_NOW });
  stubPaymentEnv();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(TYPES)('archiving a %s', (type) => {
  test.each(['published', 'draft'] as const)(
    'takes a %s one nobody is in out of the list, and restore gives its state back',
    async (status) => {
      const w = await archiveWorld();
      const programId = w.programs[status][type];
      const row = { programId, status };
      const before = await w.rows();
      expect((await w.lists())[type]).toContainEqual(row);

      expect(await w.archive(programId)).toEqual({ status: 'archived' });
      expect((await w.lists())[type]).toHaveLength(type === 'tournament' ? 2 : 1);
      expect((await w.lists())[type].map((listed) => listed.programId)).not.toContain(programId);
      expect((await w.lists(true))[type]).toContainEqual({ programId, status: 'archived' });

      expect(await w.restore(programId)).toEqual({ status });
      expect((await w.lists())[type]).toContainEqual(row);
      expect(await w.rows()).toEqual(before);
    },
  );

  test('takes a published one off every public page, list, and search until it is restored', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    const names = (answers: Record<string, unknown>) =>
      Object.entries(answers)
        .filter(([, answer]) => JSON.stringify(answer).includes(NAMES[type]))
        .map(([query]) => query);
    const before = await publicAnswers(w, type);
    expect(names(before).length).toBeGreaterThanOrEqual(5);

    await w.archive(programId);
    const after = await publicAnswers(w, type);
    expect(names(after)).toEqual([]);
    for (const [query, answer] of Object.entries(after)) {
      if (query === 'organizations.getPublicPage') continue;
      if (/getPublicPage|getForRegistration|forSeason/.test(query)) {
        expect(answer, query).toBeNull();
      }
    }

    await w.restore(programId);
    expect(await publicAnswers(w, type)).toEqual(before);
  });

  test('is refused while it is in progress, and after its last day it is not', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    const LAST_DAY = {
      league: '2030-08-30',
      tournament: '2030-06-02',
      camp: '2030-06-14',
      training: '2030-06-18',
    }[type];
    on(LAST_DAY);
    vi.setSystemTime(Date.now() + 23 * 60 * 60_000);
    expect(await refusal(w.archive(programId))).toEqual({
      code: 'programInProgress',
      message: ARCHIVE_REFUSALS.programInProgress,
    });
    expect((await w.programOf(programId))!.status).toBe('published');
    vi.setSystemTime(Date.now() + 60 * 60_000);
    expect(await w.archive(programId)).toEqual({ status: 'archived' });
  });

  test('is refused to everyone but the owner and an admin, and so is restoring', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    const coach = await w.t.run(async (ctx) => {
      const program = (await ctx.db.get('programs', programId))!;
      const userId = await ctx.db.insert('users', {
        authUserId: 'auth-coach',
        name: 'Coach',
        adultConfirmedAt: 1,
      });
      await ctx.db.insert('memberships', {
        userId,
        organizationId: w.a,
        role: 'assigned',
        leagueIds: [],
        programIds: [],
      });
      await ctx.db.insert('programCoaches', {
        organizationId: w.a,
        programId,
        name: 'Coach',
        position: 0,
        userId,
      });
      const manager = await ctx.db.insert('users', {
        authUserId: 'auth-manager',
        name: 'Manager',
        adultConfirmedAt: 1,
      });
      await ctx.db.insert('memberships', {
        userId: manager,
        organizationId: w.a,
        role: 'assigned',
        leagueIds: program.leagueId ? [program.leagueId] : [],
        programIds: program.leagueId ? [] : [program._id],
      });
      return { name: 'coach', authUserId: 'auth-coach' };
    });
    const callers = {
      manager: w.as({ name: 'manager', authUserId: 'auth-manager' }),
      coach: w.as(coach),
      'admin of another organization': w.as(w.foreignAdmin),
      'someone with no role': w.as(w.stranger),
      'signed out': w.t,
    };
    for (const [label, caller] of Object.entries(callers)) {
      await expect(caller.mutation(api.programs.archive, { programId }), label).rejects.toThrow();
    }
    expect((await w.programOf(programId))!.status).toBe('published');
    await w.archive(programId, w.as(w.owner));
    for (const [label, caller] of Object.entries(callers)) {
      await expect(caller.mutation(api.programs.restore, { programId }), label).rejects.toThrow();
    }
    expect((await w.programOf(programId))!.status).toBe('archived');
    expect(await w.restore(programId, w.as(w.owner))).toEqual({ status: 'published' });
  });

  test('changes nothing the second time, for archive and for restore', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await w.archive(programId);
    const archived = await w.rows();
    expect(await w.archive(programId, w.as(w.owner))).toEqual({ status: 'archived' });
    expect(await w.rows()).toEqual(archived);
    await w.restore(programId);
    const restored = await w.rows();
    expect(await w.restore(programId, w.as(w.owner))).toEqual({ status: 'published' });
    expect(await w.rows()).toEqual(restored);
  });

  test('is refused to publish while archived, and a restored one keeps the fees it published with', async () => {
    const w = await archiveWorld();
    const draft = w.programs.draft[type];
    await w.archive(draft);
    const publish = {
      league: () => w.as(w.admin).mutation(api.leagues.publish, { leagueId: w.draftLeagueId }),
      tournament: () => w.as(w.admin).mutation(api.tournaments.publish, { tournamentId: w.draft }),
      camp: () => w.as(w.admin).mutation(api.camps.publish, { campId: w.draftCampId }),
      training: () =>
        w.as(w.admin).mutation(api.trainings.publish, { trainingId: w.draftTrainingId }),
    }[type];
    expect(await refusal(publish())).toMatchObject({ code: 'programArchived' });
    expect((await w.programOf(draft))!.status).toBe('archived');

    const published = w.programs.published[type];
    await w.t.run((ctx) => ctx.db.patch('seasons', w.season, { feePercentBps: 500 }));
    const fees = await feeFields(w, type);
    expect(fees).toMatchObject({ feePercentBps: 500 });
    await w.archive(published);
    vi.stubEnv('APPLICATION_FEE_PERCENT_BPS', '900');
    vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '900');
    await w.restore(published);
    expect(await feeFields(w, type)).toEqual(fees);
  });

  test('keeps the web address taken', async () => {
    const w = await archiveWorld();
    await w.archive(w.programs.published[type]);
    const who = w.as(w.admin);
    const address = { organizationId: w.a };
    const free = {
      league: () => who.query(api.leagues.isSlugAvailable, { ...address, slug: 'coed-4s' }),
      tournament: () =>
        who.query(api.tournaments.isSlugAvailable, { ...address, slug: 'gulf-coast-beach-open' }),
      camp: () => who.query(api.camps.isSlugAvailable, { ...address, slug: 'gulf-skills-camp' }),
      training: () =>
        who.query(api.trainings.isSlugAvailable, { ...address, slug: 'serving-clinic' }),
    }[type];
    expect(await free()).toBe(false);
  });

  test('still opens for an organizer, who sees it is archived', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await w.archive(programId);
    const who = w.as(w.admin);
    const orgSlug = 'org-a';
    const page = {
      league: () => who.query(api.leagues.getOrganizerContext, { orgSlug, leagueSlug: 'coed-4s' }),
      tournament: () =>
        who.query(api.tournaments.getForManagement, {
          orgSlug,
          tournamentSlug: 'gulf-coast-beach-open',
        }),
      camp: () => who.query(api.camps.getForManagement, { orgSlug, campSlug: 'gulf-skills-camp' }),
      training: () =>
        who.query(api.trainings.getForManagement, { orgSlug, trainingSlug: 'serving-clinic' }),
    }[type];
    expect(await page()).toMatchObject({ programId, status: 'archived' });
  });
});

async function feeFields(w: ArchiveWorld, type: ProgramType) {
  const rows = await w.rows();
  const programId = w.programs.published[type];
  const row =
    type === 'league'
      ? rows.seasons.find(({ _id }) => _id === w.season)
      : [...rows.tournaments, ...rows.camps, ...rows.trainings].find(
          (one) => one.programId === programId,
        );
  return Object.fromEntries(Object.entries(row!).filter(([field]) => field.startsWith('fee')));
}

type Arrange = (ctx: MutationCtx, w: ArchiveWorld) => Promise<unknown>;

const seasonOf = async (ctx: MutationCtx, w: ArchiveWorld) =>
  (await ctx.db.get('seasons', w.season))!;
const trainingOf = async (ctx: MutationCtx, w: ArchiveWorld) =>
  (await ctx.db.get('trainings', w.trainingId))!;

/** Everyone who can be in a program or wait for it, each on their own. */
const PEOPLE: Record<ProgramType, Record<string, Arrange>> = {
  league: {
    'a season team': async (ctx, w) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, w), {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      }),
    'a team on a season’s waitlist': (ctx, w) =>
      ctx.db.patch('seasons', w.season, { waitlistCount: 1 }),
    'a waiting free agent': async (ctx, w) =>
      insertFreeAgent(ctx, await seasonOf(ctx, w), w.player.userId),
    'a placed free agent': (ctx, w) =>
      ctx.db.insert('freeAgents', {
        organizationId: w.a,
        seasonId: w.season,
        userId: w.player.userId,
        status: 'placed',
        registeredAt: 1,
      }),
  },
  tournament: {
    'a team': async (ctx, w) =>
      insertTournamentTeamWithCaptain(ctx, (await ctx.db.get('tournaments', w.gulf))!, {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      }),
    'a team on the waitlist': (ctx, w) => ctx.db.patch('tournaments', w.gulf, { waitlistCount: 1 }),
  },
  camp: {
    'a registration': async (ctx, w) =>
      insertCampRegistration(ctx, (await ctx.db.get('campSessions', w.sessionId))!, {
        userId: w.player.userId,
        participant: SELF,
      }),
    'someone on the waitlist': (ctx, w) =>
      insertCampWaitlistEntry(ctx, w.sessionId, { userId: w.player.userId, participant: SELF }),
  },
  training: {
    'a series registration': async (ctx, w) =>
      insertTrainingSeriesRegistration(
        ctx,
        await trainingOf(ctx, w),
        await ctx.db.query('trainingClasses').collect(),
        { userId: w.player.userId, participant: SELF },
      ),
    'a single-class registration': async (ctx, w) =>
      insertTrainingClassRegistration(
        ctx,
        await trainingOf(ctx, w),
        (await ctx.db.get('trainingClasses', w.classIds[2]))!,
        { userId: w.player.userId, participant: SELF },
      ),
    'someone waiting for the series': async (ctx, w) =>
      insertTrainingWaitlistEntry(ctx, await trainingOf(ctx, w), {
        userId: w.player.userId,
        participant: SELF,
      }),
    'someone waiting for one class': async (ctx, w) =>
      insertTrainingWaitlistEntry(ctx, await trainingOf(ctx, w), {
        userId: w.player.userId,
        participant: SELF,
        classId: w.classIds[1],
      }),
  },
};

describe('archiving a program people are in', () => {
  const cases = TYPES.flatMap((type) =>
    Object.entries(PEOPLE[type]).map(([who, arrange]) => ({ type, who, arrange })),
  );

  test.each(cases)(
    'is refused for a $type with $who until its dates pass',
    async ({ type, arrange }) => {
      const w = await archiveWorld();
      const programId = w.programs.published[type];
      await w.t.run((ctx) => arrange(ctx, w));
      expect(await refusal(w.archive(programId))).toEqual({
        code: 'programHasPeople',
        message: ARCHIVE_REFUSALS.programHasPeople,
      });
      expect((await w.programOf(programId))!.status).toBe('published');
      on(AFTER_THE_LAST_DAY);
      expect(await w.archive(programId)).toEqual({ status: 'archived' });
    },
  );

  test('is refused between two seasons while a team is in the later one', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published.league;
    await w.t.run(async (ctx) => {
      const league = (await ctx.db.get('leagues', w.leagueId))!;
      const seasonId = await insertSeason(
        ctx,
        league,
        {
          name: 'Winter 2031',
          slug: 'winter-2031',
          startDate: '2031-01-10',
          endDate: '2031-03-10',
          registrationDeadline: '2031-01-01',
          playersPerSide: 4,
          minimumRosterSize: 4,
        },
        'published',
      );
      await insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', seasonId))!, {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      });
    });
    on(AFTER_THE_LAST_DAY);
    expect(await refusal(w.archive(programId))).toMatchObject({ code: 'programHasPeople' });
  });

  test('is allowed when everyone was in a cancelled class', async () => {
    const w = await archiveWorld();
    await w.t.run(async (ctx) => {
      for (const id of w.classIds)
        await ctx.db.patch('trainingClasses', id, { status: 'cancelled' });
      await ctx.db.patch('trainingClasses', w.classIds[0], { registeredCount: 1 });
      await ctx.db.patch('trainings', w.trainingId, { lastClassDate: undefined });
    });
    expect(await w.archive(w.programs.published.training)).toEqual({ status: 'archived' });
  });
});

test('an unknown program and another organization’s are refused alike', async () => {
  const w = await archiveWorld();
  const programId = w.programs.published.camp;
  const foreign = w.as(w.foreignAdmin);
  const refusedFor = (id: Id<'programs'>) =>
    foreign.mutation(api.programs.archive, { programId: id }).then(
      () => 'accepted',
      (error: unknown) => (error as Error).message,
    );
  const known = await refusedFor(programId);
  await w.t.run((ctx) => ctx.db.delete('programs', programId));
  expect(await refusedFor(programId)).toBe(known);
});

describe('the counts of an organization', () => {
  const organizationOf = async (w: ArchiveWorld) =>
    (await w.rows()).organizations.find(({ _id }) => _id === w.a)!;

  test('leave out an archived league, and its organization leaves the public list with the last one', async () => {
    const w = await archiveWorld();
    const before = await organizationOf(w);
    expect(before).toMatchObject({
      leagueCount: 1,
      draftLeagueCount: 1,
      hasPublishedLeague: true,
      sportLeagueCounts: { beachVolleyball: 1 },
      sportLocationCounts: { beachVolleyball: 1 },
    });
    await w.archive(w.programs.published.league);
    expect(await organizationOf(w)).toMatchObject({
      leagueCount: 0,
      draftLeagueCount: 1,
      hasPublishedLeague: false,
      sportLeagueCounts: {},
      sportLocationCounts: {},
    });
    expect((await w.rows()).sportLocations).toEqual([]);
    expect((await w.t.query(api.search.organizations, { page: 1 })).rows).toEqual([]);

    await w.archive(w.programs.draft.league);
    expect((await organizationOf(w)).draftLeagueCount).toBe(0);
    await w.restore(w.programs.draft.league);
    await w.restore(w.programs.published.league);
    expect(await organizationOf(w)).toEqual(before);
  });

  test('keep a location that another league of the sport still plays at', async () => {
    const w = await archiveWorld();
    await w.as(w.admin).mutation(api.leagues.publish, { leagueId: w.draftLeagueId });
    await w.archive(w.programs.published.league);
    expect((await w.rows()).sportLocations.map(({ leagueCount }) => leagueCount)).toEqual([1]);
    expect(await organizationOf(w)).toMatchObject({
      leagueCount: 1,
      hasPublishedLeague: true,
      sportLocationCounts: { beachVolleyball: 1 },
    });
  });
});

test('an organization is known to have had a public league once they are all archived, but not for an archived draft', async () => {
  const w = await archiveWorld();
  const { league } = w.programs.published;
  const context = () => w.as(w.admin).query(api.organizations.getAdminContext, { slug: 'org-a' });
  expect(await context()).not.toHaveProperty('publishedLeaguesArchived');
  await w.archive(league);
  expect(await context()).toMatchObject({ publishedLeaguesArchived: true });
  await w.restore(league);
  expect(await context()).not.toHaveProperty('publishedLeaguesArchived');

  await w.archive(league);
  await w.t.run((ctx) => ctx.db.patch('programs', league, { archivedFrom: 'draft' }));
  expect(await context()).not.toHaveProperty('publishedLeaguesArchived');
});

describe('an archived league', () => {
  test('takes no season team invite until it is restored', async () => {
    const w = await archiveWorld();
    const token = 'invite-token';
    await w.t.run(async (ctx) => {
      const teamId = await insertTeamWithCaptain(ctx, await seasonOf(ctx, w), {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      });
      await insertTeamInvite(ctx, (await ctx.db.get('teams', teamId))!, {
        email: 'player@example.test',
        tokenHash: await hashInviteToken(token),
        invitedByUserId: w.captain.userId,
        expiresAt: Date.now() + 60 * 60_000,
      });
    });
    const open = await w.t.query(api.teamInvites.getByToken, { token });
    expect(open).toMatchObject({ teamName: 'Sand Sharks' });
    await w.archiveAnyway(w.programs.published.league);
    expect(await w.t.query(api.teamInvites.getByToken, { token })).toEqual({
      status: 'invalid',
    });
    await expect(w.as(w.player).mutation(api.teamInvites.accept, { token })).rejects.toThrow(
      ConvexError,
    );
    await w.restore(w.programs.published.league);
    expect(await w.t.query(api.teamInvites.getByToken, { token })).toEqual(open);
  });

  test('is not asked to publish its draft seasons', async () => {
    const w = await archiveWorld();
    await w.t.run(async (ctx) =>
      insertSeason(ctx, (await ctx.db.get('leagues', w.leagueId))!, {
        name: 'Fall 2030',
        slug: 'fall-2030',
        startDate: '2030-10-01',
        endDate: '2030-11-30',
        registrationDeadline: '2030-09-20',
        playersPerSide: 4,
        minimumRosterSize: 4,
      }),
    );
    const attention = () =>
      w.as(w.admin).query(api.organizations.getAttention, { organizationId: w.a });
    expect((await attention()).draftSeasons.items).toHaveLength(1);
    await w.archive(w.programs.published.league);
    expect((await attention()).draftSeasons.items).toEqual([]);
  });
});

test('a manager still finds an archived program of theirs, marked archived', async () => {
  const w = await archiveWorld();
  await w.archive(w.programs.published.league);
  await w.archive(w.programs.published.tournament);
  const mine = async (who: Parameters<ArchiveWorld['as']>[0]) =>
    (await w.as(who).query(api.organizations.listMine, {}))[0];
  expect((await mine(w.leagueOrganizer)).leagues).toEqual([
    { name: 'Coed 4s', slug: 'coed-4s', archived: true },
  ]);
  expect((await mine(w.assignedOrganizer)).tournaments).toEqual([
    { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open', archived: true },
  ]);
  expect((await mine(w.otherOrganizer)).tournaments).toEqual([
    { name: 'Second Open', slug: 'second-open' },
  ]);
});

describe('what the people of an archived program keep', () => {
  test('a captain’s team page has its roster and says it is archived, with nothing to change', async () => {
    const w = await archiveWorld();
    const teamId = await w.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, w), {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      }),
    );
    const page = () => w.as(w.captain).query(api.teams.getForMember, { teamId });
    const before = (await page())!;
    expect(before).not.toHaveProperty('archived');
    on(AFTER_THE_LAST_DAY);
    await w.archive(w.programs.published.league);
    const after = (await page())!;
    expect(after.archived).toBe(true);
    expect(after.name).toBe('Sand Sharks');
    expect(after.roster.map(({ name }) => name)).toEqual(before.roster.map(({ name }) => name));
    expect(after.roster.every((row) => !row.viewerCanRemove && !row.viewerCanRename)).toBe(true);
    expect(await w.as(w.captain).query(api.teams.listMine, {})).toHaveLength(1);
    await w.restore(w.programs.published.league);
    expect(await page()).not.toHaveProperty('archived');
  });

  test('a tournament captain’s team page says it is archived too', async () => {
    const w = await archiveWorld();
    const teamId = await w.t.run(async (ctx) =>
      insertTournamentTeamWithCaptain(ctx, (await ctx.db.get('tournaments', w.gulf))!, {
        name: 'Sand Sharks',
        captainUserId: w.captain.userId,
      }),
    );
    on(AFTER_THE_LAST_DAY);
    await w.archive(w.programs.published.tournament);
    expect(await w.as(w.captain).query(api.teams.getForMember, { teamId })).toMatchObject({
      name: 'Sand Sharks',
      archived: true,
    });
  });

  test('a team still reads its games, results, and stat lines, and its captain can enter none', async () => {
    const w = await archiveWorld();
    const { teamId, gameId } = await w.t.run(async (ctx) => {
      const season = await seasonOf(ctx, w);
      const team = async (name: string, captainUserId: Id<'users'>) => {
        const id = await insertTeamWithCaptain(ctx, season, { name, captainUserId });
        return (await ctx.db.get('teams', id))!;
      };
      const sharks = await team('Sand Sharks', w.captain.userId);
      const rivals = await team('Net Results', w.rival.userId);
      const entry = await addRosterEntry(ctx, sharks, {
        userId: w.player.userId,
        source: 'invite',
        addedByUserId: w.captain.userId,
      });
      for (const { _id } of [sharks, rivals]) await ctx.db.patch('teams', _id, { confirmedAt: 1 });
      const { locationIds } = (await ctx.db.get('leagues', w.leagueId))!;
      const [played] = await Promise.all(
        ['2030-06-04', '2030-06-11'].map((date) =>
          ctx.db.insert('leagueGames', {
            ...{ organizationId: w.a, leagueId: w.leagueId, seasonId: w.season },
            ...{ teamAId: sharks._id, teamBId: rivals._id, date, startTime: '18:00' },
            ...{ locationId: locationIds[0], status: 'published', createdAt: 1 },
          }),
        ),
      );
      const game = (await ctx.db.get('leagueGames', played))!;
      const outcome = outcomeOfScore([sharks._id, rivals._id], SCORE);
      await saveGameResult(ctx, game, outcome, w.admin.userId);
      await saveStatLines(ctx, (await ctx.db.get('leagueGames', played))!, {
        teamId: sharks._id,
        enteredByUserId: w.captain.userId,
        lines: [{ rosterEntryId: entry, values: { aces: 3 } }],
      });
      return { teamId: sharks._id, gameId: played };
    });
    const seenBy = async (who: Parameters<ArchiveWorld['as']>[0]) => ({
      games: await w.as(who).query(api.leagueGames.forTeam, { teamId }),
      stats: await w.as(who).query(api.statLines.forGame, { gameId }),
    });
    const playerBefore = await seenBy(w.player);
    expect(playerBefore.games.games).toHaveLength(2);
    expect(playerBefore.games.games[1]).toMatchObject({ gameId, result: { score: SCORE } });
    expect(playerBefore.stats.teams[0].lines).toMatchObject([
      { name: 'Name player', values: { aces: 3 } },
    ]);
    const captainBefore = await seenBy(w.captain);
    expect(captainBefore.games).toHaveProperty('captain');
    expect(captainBefore.games.games[0].captain?.canReport).toBe(true);
    expect(captainBefore.stats.teams[0]).toHaveProperty('editor');

    on(AFTER_THE_LAST_DAY);
    await w.archive(w.programs.published.league);
    expect(await seenBy(w.player)).toEqual(playerBefore);
    // A captain is left with what a player sees.
    expect(await seenBy(w.captain)).toEqual(playerBefore);
    const { teams } = await w.as(w.admin).query(api.statLines.forGame, { gameId });
    expect(teams.every((team) => team.editor === undefined)).toBe(true);

    await w.restore(w.programs.published.league);
    expect(await seenBy(w.captain)).toEqual(captainBefore);
  });

  test('a tournament captain is asked for no score until it is restored', async () => {
    const w = await archiveWorld();
    const teamId = await w.t.run(async (ctx) => {
      const tournament = (await ctx.db.get('tournaments', w.gulf))!;
      const [own, rival] = await Promise.all(
        [w.captain, w.rival].map(({ name, userId }) =>
          insertTournamentTeamWithCaptain(ctx, tournament, { name, captainUserId: userId }),
        ),
      );
      await ctx.db.insert('tournamentGames', {
        ...{ tournamentId: w.gulf, stage: 'bracket', round: 1, slot: 1, teamIds: [own, rival] },
      });
      return own;
    });
    const asked = async () => ({
      onHome: (await w.as(w.captain).query(api.scoreReports.forTeam, { teamId }))!.games.length,
      onTeamPage: (await w.as(w.captain).query(api.teams.getForMember, { teamId }))!.tournament!
        .reportableGameCount,
    });
    expect(await asked()).toEqual({ onHome: 1, onTeamPage: 1 });
    on(AFTER_THE_LAST_DAY);
    await w.archive(w.programs.published.tournament);
    expect(await asked()).toEqual({ onHome: 0, onTeamPage: 0 });
    await w.restore(w.programs.published.tournament);
    expect(await asked()).toEqual({ onHome: 1, onTeamPage: 1 });
  });

  test.each(CHECKOUT_SUBJECTS)(
    'a paid and a refund webhook still apply to a %s payment, and both still show',
    async (subject) => {
      const { world, payment } = await checkoutWorld(subject);
      const type = PROGRAM_OF_SUBJECT[subject];
      const programId = await world.t.run(async (ctx) => {
        const program = (await ctx.db.query('programs').collect()).find(
          ({ name }) => name === NAMES[type],
        )!;
        await archiveProgram(ctx, program);
        return program._id;
      });
      const stored = async () => (await world.payments()).find(({ _id }) => _id === payment._id)!;
      const read = async () => {
        if ('classIds' in world) {
          // Home lists only registrations to come, which an archived program has none of.
          const organizer = world.as(world.admin);
          const [row] =
            subject === 'camp'
              ? await organizer.query(api.campRegistrations.listForSession, {
                  sessionId: world.sessionId,
                })
              : await organizer.query(api.trainingRegistrations.listForClass, {
                  trainingClassId: world.classIds[0],
                });
          return row.payment;
        }
        if (subject === 'free agent') return homePayment(world, world.player);
        return world.teamPayment();
      };
      const APPLIED = { status: 200, text: 'applied' };

      expect(await deliver(world, checkoutEvent(payment, 'completed'))).toEqual(APPLIED);
      expect((await stored()).status).toBe('paid');
      expect(await read()).toMatchObject({ state: 'paid' });

      const refund = refundEvent(await stored(), { amount_refunded: 500 });
      expect(await deliver(world, refund)).toEqual(APPLIED);
      expect(await stored()).toMatchObject({ status: 'paid', refundedAmount: 500 });
      expect(await read()).toMatchObject({
        state: 'paid',
        adjustments: ['Partly refunded ($5.00)'],
      });
      const program = await world.t.run((ctx) => ctx.db.get('programs', programId));
      expect(program?.status).toBe('archived');
    },
  );
});

test('200 archived programs never push a current one out of the list', async () => {
  const w = await archiveWorld();
  const current = w.programs.draft.tournament;
  await w.t.run(async (ctx) => {
    const locationIds = (await ctx.db.get('leagues', w.leagueId))!.locationIds;
    const archived = [];
    for (let index = 0; index < 201; index++) {
      archived.push(
        await insertDraftTournament(ctx, w.a, {
          ...NEW_TOURNAMENT,
          startDate: '2031-06-01',
          endDate: '2031-06-02',
          name: `Old ${index}`,
          slug: `old-${index}`,
          locationIds,
        }),
      );
    }
    for (const id of archived) {
      const { programId } = (await ctx.db.get('tournaments', id))!;
      await ctx.db.patch('programs', programId, { status: 'archived', archivedFrom: 'draft' });
      await ctx.db.patch('tournaments', id, { status: 'archived' });
    }
  });
  expect((await w.lists()).tournament).toHaveLength(3);
  const everything = (await w.lists(true)).tournament;
  expect(everything).toHaveLength(203);
  expect(everything).toContainEqual({ programId: current, status: 'draft' });
});
