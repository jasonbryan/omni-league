/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { archiveWorld, TYPES } from './archiveWorld.setup';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { insertCampWaitlistEntry } from './lib/campWaitlistWrites';
import { hashInviteToken } from './lib/inviteToken';
import { PROGRAM_ARCHIVED_CODE, programArchivedMessage } from './lib/archiveInput';
import type { ProgramType } from './lib/programs';
import type { Score } from './lib/sports';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
} from './lib/rosterWrites';
import { insertTrainingWaitlistEntry } from './lib/trainingWaitlistWrites';
import { insertCampRegistration } from './lib/campRegistrationWrites';
import { insertTrainingSeriesRegistration } from './lib/trainingRegistrationWrites';
import { feesOf } from './lib/priceWrites';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import { deleteAccount, refusal, stubPaymentEnv } from './paymentWorld.setup';
import { SAM } from './registrationWorld.setup';
import { modules } from './test.setup';
import { OPEN_NOW } from './tournamentWorld.setup';
import { participantNamed } from './lib/minors';

beforeEach(() => {
  vi.useFakeTimers({ now: OPEN_NOW });
  stubPaymentEnv();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const SEASON_TOKEN = 'season-invite-token';
const TOURNAMENT_TOKEN = 'tournament-invite-token';
const SCORE: Score = { kind: 'sets', sets: [{ a: 21, b: 10 }] };

/** Only camps and training programs have coaches. */
const COACHED = ['camp', 'training'] as const;

/** A program of each type with a row for every write to name. */
async function fullWorld() {
  const w = await archiveWorld();
  const { a, season, gulf, captain, rival, player, guardian, stranger, traveller, admin } = w;
  const ids = await w.t.run(async (ctx) => {
    const league = (await ctx.db.get('leagues', w.leagueId))!;
    const seasonDoc = (await ctx.db.get('seasons', season))!;
    const tournament = (await ctx.db.get('tournaments', gulf))!;
    const training = (await ctx.db.get('trainings', w.trainingId))!;
    const session = (await ctx.db.get('campSessions', w.sessionId))!;
    const teamOf = async (id: Id<'teams'>) => (await ctx.db.get('teams', id))!;
    const added = { source: 'invite', addedByUserId: captain.userId } as const;

    const teamA = await insertTeamWithCaptain(ctx, seasonDoc, {
      name: 'Sand Sharks',
      captainUserId: captain.userId,
    });
    const teamB = await insertTeamWithCaptain(ctx, seasonDoc, {
      name: 'Net Results',
      captainUserId: rival.userId,
    });
    const tourA = await insertTournamentTeamWithCaptain(ctx, tournament, {
      name: 'Sand Sharks',
      captainUserId: captain.userId,
    });
    const tourB = await insertTournamentTeamWithCaptain(ctx, tournament, {
      name: 'Net Results',
      captainUserId: rival.userId,
    });
    const playerEntry = await addRosterEntry(ctx, await teamOf(teamA), {
      ...added,
      userId: player.userId,
    });
    const tournamentPlayerEntry = await addRosterEntry(ctx, await teamOf(tourA), {
      ...added,
      userId: player.userId,
    });
    const minorEntry = await addMinorEntry(ctx, await teamOf(teamA), {
      ...added,
      guardianUserId: guardian.userId,
      minorName: 'Leo Ray',
    });
    const invite = async (teamId: Id<'teams'>, token: string) =>
      insertTeamInvite(ctx, await teamOf(teamId), {
        email: `${token}@example.test`,
        tokenHash: await hashInviteToken(token),
        invitedByUserId: captain.userId,
        expiresAt: Date.now() + 60 * 60_000,
      });
    const seasonInvite = await invite(teamA, SEASON_TOKEN);
    const tournamentInvite = await invite(tourA, TOURNAMENT_TOKEN);
    const game = await ctx.db.insert('leagueGames', {
      organizationId: a,
      leagueId: league._id,
      seasonId: season,
      teamAId: teamA,
      teamBId: teamB,
      date: '2030-06-04',
      startTime: '18:00',
      locationId: league.locationIds[0],
      status: 'published',
      createdAt: 1,
    });
    const tournamentGame = await ctx.db.insert('tournamentGames', {
      tournamentId: gulf,
      stage: 'bracket',
      round: 1,
      slot: 1,
      teamIds: [tourA, tourB],
    });
    const waiting = (fields: { seasonId: Id<'seasons'> } | { tournamentId: Id<'tournaments'> }) =>
      ctx.db.insert('waitlistEntries', {
        organizationId: a,
        ...fields,
        userId: traveller.userId,
        teamName: 'Late Arrivals',
        sortName: 'late arrivals',
        status: 'waiting',
        requestedAt: 1,
      });
    const self = { userId: traveller.userId, participant: { kind: 'self' as const } };
    return {
      league,
      teamA,
      teamB,
      tourA,
      tourB,
      playerEntry,
      tournamentPlayerEntry,
      minorEntry,
      seasonInvite,
      tournamentInvite,
      game,
      tournamentGame,
      scoreReport: await ctx.db.insert('scoreReports', {
        gameId: tournamentGame,
        teamId: tourA,
        reportedByUserId: captain.userId,
        score: SCORE,
        reportedAt: 1,
      }),
      seasonWaiting: await waiting({ seasonId: season }),
      tournamentWaiting: await waiting({ tournamentId: gulf }),
      freeAgent: (await insertFreeAgent(ctx, seasonDoc, stranger.userId))._id,
      campWaiting: await insertCampWaitlistEntry(ctx, w.sessionId, self),
      trainingWaiting: await insertTrainingWaitlistEntry(ctx, training, self),
      campRegistration: await insertCampRegistration(ctx, session, {
        userId: guardian.userId,
        participant: await participantNamed(ctx, guardian.userId, SAM),
      }),
      trainingRegistration: await insertTrainingSeriesRegistration(
        ctx,
        training,
        await ctx.db.query('trainingClasses').collect(),
        { userId: guardian.userId, participant: await participantNamed(ctx, guardian.userId, SAM) },
      ),
      coaches: Object.fromEntries(
        await Promise.all(
          COACHED.map(async (type) => [
            type,
            await ctx.db.insert('programCoaches', {
              organizationId: a,
              programId: w.programs.published[type],
              name: 'Dana Ruiz',
              position: 5,
            }),
          ]),
        ),
      ) as Record<(typeof COACHED)[number], Id<'programCoaches'>>,
    };
  });
  return { ...w, ...ids, org: w.as(admin) };
}

type World = Awaited<ReturnType<typeof fullWorld>>;
type Write = (w: World) => Promise<unknown>;

const LEAGUE_VALUES = {
  name: 'Coed 4s',
  gender: 'coed',
  playersPerSide: 4,
  level: 'open',
  ageGroup: 'adult',
} as const;
const EDITABLE = {
  startDate: '2030-06-01',
  endDate: '2030-06-02',
  registrationDeadline: '2030-05-20',
  maximumTeams: 4,
  setsPerGame: 1,
} as const;
const PRICES = { teamPriceCents: 0, playerPriceCents: 0 };
const REGISTRATION = { participant: { kind: 'self' }, ageConfirmed: true } as const;
const SEASON_SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };
const TOURNAMENT_SLUGS = { orgSlug: 'org-a', tournamentSlug: 'gulf-coast-beach-open' };
const gameValues = (w: World) => ({
  teamAId: w.teamA,
  teamBId: w.teamB,
  date: '2030-06-11',
  startTime: '18:00',
  locationId: w.league.locationIds[0],
});

const coachWrites = (type: (typeof COACHED)[number]): Record<string, Write> => {
  const programId = (w: World) => w.programs.published[type];
  const one = (w: World) => ({ programId: programId(w), programCoachId: w.coaches[type] });
  return {
    'programCoaches.add': (w) =>
      w.org.action(api.programCoaches.add, { programId: programId(w), name: 'Ari Lane' }),
    'programCoaches.giveAccess': (w) =>
      w.org.action(api.programCoaches.giveAccess, { ...one(w), email: 'player@example.test' }),
    'programCoaches.rename': (w) =>
      w.org.mutation(api.programCoaches.rename, { ...one(w), name: 'Ari Lane' }),
    'programCoaches.remove': (w) => w.org.mutation(api.programCoaches.remove, one(w)),
    'programCoaches.undoRemove': (w) =>
      w.org.mutation(api.programCoaches.undoRemove, {
        programId: programId(w),
        name: 'Ari Lane',
        position: 9,
      }),
  };
};

/** Every write to a program, by who may make it while the program is current. */
const REFUSED: Record<ProgramType, Record<string, Write>> = {
  league: {
    'freeAgents.place': (w) =>
      w.org.mutation(api.freeAgents.place, { freeAgentId: w.freeAgent, teamId: w.teamA }),
    'leagueGames.create': (w) =>
      w.org.mutation(api.leagueGames.create, { seasonId: w.season, ...gameValues(w) }),
    'leagueGames.update': (w) =>
      w.org.mutation(api.leagueGames.update, { gameId: w.game, ...gameValues(w) }),
    'leagueGames.undoUpdate': (w) =>
      w.org.mutation(api.leagueGames.undoUpdate, {
        gameId: w.game,
        earlier: gameValues(w),
        written: { ...gameValues(w), status: 'published' },
      }),
    'leagueGames.remove': (w) =>
      w.org.mutation(api.leagueGames.remove, { gameId: w.game, shownStatus: 'published' }),
    'leagueGames.undoRemove': (w) =>
      w.org.mutation(api.leagueGames.undoRemove, { seasonId: w.season, game: gameValues(w) }),
    'leagueGames.removeDrafts': (w) =>
      w.org.mutation(api.leagueGames.removeDrafts, { seasonId: w.season, expected: 0 }),
    'leagueGames.undoRemoveDrafts': (w) =>
      w.org.mutation(api.leagueGames.undoRemoveDrafts, { seasonId: w.season, games: [] }),
    'leagueGames.generate': (w) =>
      w.org.mutation(api.leagueGames.generate, {
        seasonId: w.season,
        settings: {
          weekdays: [2],
          startTimes: ['18:00'],
          gamesAtOnce: 1,
          locationIds: w.league.locationIds,
          meetings: 1,
          firstDate: '2030-06-04',
          lastDate: '2030-08-20',
          teamIds: [w.teamA, w.teamB],
        },
        expected: [],
      }),
    'leagueGames.undoGenerate': (w) =>
      w.org.mutation(api.leagueGames.undoGenerate, { seasonId: w.season, made: [] }),
    'leagueGames.confirmResult': (w) =>
      w.org.mutation(api.leagueGames.confirmResult, {
        gameId: w.game,
        teamId: w.teamA,
        expected: 1,
      }),
    'leagueGames.enterResult': (w) =>
      w.org.mutation(api.leagueGames.enterResult, { gameId: w.game, score: SCORE }),
    'leagueGames.enterForfeit': (w) =>
      w.org.mutation(api.leagueGames.enterForfeit, { gameId: w.game, forfeitTeamId: w.teamA }),
    'leagueGames.clearResult': (w) =>
      w.org.mutation(api.leagueGames.clearResult, { gameId: w.game, expected: 1 }),
    'leagueGames.publishSchedule': (w) =>
      w.org.mutation(api.leagueGames.publishSchedule, { seasonId: w.season, expected: 0 }),
    'leagueScoreReports.report': (w) =>
      w.as(w.captain).mutation(api.leagueScoreReports.report, { gameId: w.game, score: SCORE }),
    'leagues.update': (w) =>
      w.org.mutation(api.leagues.update, { leagueId: w.leagueId, ...LEAGUE_VALUES }),
    'leagues.undoUpdate': (w) =>
      w.org.mutation(api.leagues.undoUpdate, {
        leagueId: w.leagueId,
        league: LEAGUE_VALUES,
        draftSeasons: [],
        written: LEAGUE_VALUES,
      }),
    'leagues.publish': (w) => w.org.mutation(api.leagues.publish, { leagueId: w.leagueId }),
    'rosterEntries.remove': (w) =>
      w.as(w.captain).mutation(api.rosterEntries.remove, { rosterEntryId: w.playerEntry }),
    'rosterEntries.addMinor': (w) =>
      w.as(w.guardian).mutation(api.rosterEntries.addMinor, {
        teamId: w.teamA,
        minorName: 'Ana Ray',
      }),
    'rosterEntries.renameMinor': (w) =>
      w.org.mutation(api.rosterEntries.renameMinor, {
        rosterEntryId: w.minorEntry,
        minorName: 'Leo Stone',
      }),
    'seasons.create': (w) =>
      w.org.mutation(api.seasons.create, {
        leagueId: w.leagueId,
        name: 'Fall 2030',
        slug: 'fall-2030',
        startDate: '2030-10-01',
        endDate: '2030-11-30',
        registrationDeadline: '2030-09-20',
      }),
    'seasons.setPrices': (w) =>
      w.org.mutation(api.seasons.setPrices, { seasonId: w.season, ...PRICES, expected: PRICES }),
    'seasons.setMaxTeams': (w) =>
      w.org.mutation(api.seasons.setMaxTeams, { seasonId: w.season, maxTeams: 8 }),
    'seasons.setMaxRosterSize': (w) =>
      w.org.mutation(api.seasons.setMaxRosterSize, { seasonId: w.season, maxRosterSize: 8 }),
    'seasons.setSetsPerGame': (w) =>
      w.org.mutation(api.seasons.setSetsPerGame, {
        seasonId: w.season,
        setsPerGame: 3,
        expected: 1,
      }),
    'seasons.publish': (w) => w.org.mutation(api.seasons.publish, { seasonId: w.season }),
    'statLines.save': (w) =>
      w.as(w.captain).mutation(api.statLines.save, { gameId: w.game, teamId: w.teamA, lines: [] }),
    'teamInvites.create': (w) =>
      w.as(w.captain).action(api.teamInvites.create, {
        teamId: w.teamA,
        email: 'new@example.test',
      }),
    'teamInvites.revoke': (w) =>
      w.as(w.captain).mutation(api.teamInvites.revoke, { inviteId: w.seasonInvite }),
    'waitlist.promote': (w) =>
      w.org.mutation(api.waitlist.promote, { waitlistEntryId: w.seasonWaiting }),
  },
  tournament: {
    'rosterEntries.remove': (w) =>
      w
        .as(w.captain)
        .mutation(api.rosterEntries.remove, { rosterEntryId: w.tournamentPlayerEntry }),
    'rosterEntries.addMinor': (w) =>
      w
        .as(w.captain)
        .mutation(api.rosterEntries.addMinor, { teamId: w.tourA, minorName: 'Ana Ray' }),
    'scoreReports.report': (w) =>
      w.as(w.captain).mutation(api.scoreReports.report, {
        gameId: w.tournamentGame,
        teamId: w.tourA,
        score: SCORE,
      }),
    'scoreReports.confirm': (w) =>
      w.org.mutation(api.scoreReports.confirm, { reportId: w.scoreReport, expected: 1 }),
    'teamInvites.create': (w) =>
      w.as(w.captain).action(api.teamInvites.create, {
        teamId: w.tourA,
        email: 'new@example.test',
      }),
    'teamInvites.revoke': (w) =>
      w.as(w.captain).mutation(api.teamInvites.revoke, { inviteId: w.tournamentInvite }),
    'tournamentGames.moveSeed': (w) =>
      w.org.mutation(api.tournamentGames.moveSeed, {
        tournamentId: w.gulf,
        teamId: w.tourA,
        direction: 'down',
      }),
    'tournamentGames.createBracket': (w) =>
      w.org.mutation(api.tournamentGames.createBracket, { tournamentId: w.gulf }),
    'tournamentGames.enterResult': (w) =>
      w.org.mutation(api.tournamentGames.enterResult, { gameId: w.tournamentGame, score: SCORE }),
    'tournamentGames.correctResult': (w) =>
      w.org.mutation(api.tournamentGames.correctResult, {
        gameId: w.tournamentGame,
        score: SCORE,
      }),
    'tournamentGames.undoResult': (w) =>
      w.org.mutation(api.tournamentGames.undoResult, { gameId: w.tournamentGame }),
    'tournamentGames.splitPools': (w) =>
      w.org.mutation(api.tournamentGames.splitPools, { tournamentId: w.gulf, poolCount: 2 }),
    'tournamentGames.undoSplitPools': (w) =>
      w.org.mutation(api.tournamentGames.undoSplitPools, {
        tournamentId: w.gulf,
        earlier: [],
        written: [],
        gameIds: [],
      }),
    'tournamentGames.movePoolTeam': (w) =>
      w.org.mutation(api.tournamentGames.movePoolTeam, {
        tournamentId: w.gulf,
        teamId: w.tourA,
        pool: 'A',
      }),
    'tournamentGames.createPoolGames': (w) =>
      w.org.mutation(api.tournamentGames.createPoolGames, { tournamentId: w.gulf }),
    'tournamentGames.createBracketFromPools': (w) =>
      w.org.mutation(api.tournamentGames.createBracketFromPools, {
        tournamentId: w.gulf,
        advancePerPool: 1,
        expectedRanking: [],
      }),
    'tournaments.setPrices': (w) =>
      w.org.mutation(api.tournaments.setPrices, {
        tournamentId: w.gulf,
        ...PRICES,
        expected: PRICES,
      }),
    'tournaments.publish': (w) => w.org.mutation(api.tournaments.publish, { tournamentId: w.gulf }),
    'tournaments.updateDetails': (w) =>
      w.org.mutation(api.tournaments.updateDetails, {
        tournamentId: w.gulf,
        ...EDITABLE,
        expected: EDITABLE,
      }),
    'tournaments.undoUpdateDetails': (w) =>
      w.org.mutation(api.tournaments.undoUpdateDetails, {
        tournamentId: w.gulf,
        earlier: EDITABLE,
        written: EDITABLE,
      }),
    'waitlist.promoteForTournament': (w) =>
      w.org.mutation(api.waitlist.promoteForTournament, { waitlistEntryId: w.tournamentWaiting }),
  },
  camp: {
    'campSessions.add': (w) =>
      w.org.mutation(api.campSessions.add, {
        campId: w.campId,
        name: 'Week 2',
        startDate: '2030-06-17',
        endDate: '2030-06-21',
        places: 8,
        registrationDeadline: '2030-06-10',
      }),
    'campSessions.updatePlaces': (w) =>
      w.org.mutation(api.campSessions.updatePlaces, { campSessionId: w.sessionId, places: 20 }),
    'campSessions.setPrice': (w) =>
      w.org.mutation(api.campSessions.setPrice, {
        campSessionId: w.sessionId,
        priceCents: 0,
        expected: { priceCents: 15_000 },
      }),
    'campSessions.remove': (w) =>
      w.org.mutation(api.campSessions.remove, { campSessionId: w.sessionId }),
    'campWaitlist.promote': (w) =>
      w.org.mutation(api.campWaitlist.promote, { campWaitlistEntryId: w.campWaiting }),
    'camps.publish': (w) => w.org.mutation(api.camps.publish, { campId: w.campId }),
    ...coachWrites('camp'),
  },
  training: {
    'trainingClasses.schedule': (w) =>
      w.org.mutation(api.trainingClasses.schedule, {
        trainingId: w.trainingId,
        weekday: 2,
        startTime: '18:00',
        endTime: '19:00',
        firstDate: '2030-07-02',
        weeks: 2,
        placesPerClass: 8,
        registrationDeadline: '2030-07-01',
        allowSingleRegistration: true,
      }),
    'trainingClasses.cancel': (w) =>
      w.org.mutation(api.trainingClasses.cancel, { trainingClassId: w.classIds[0] }),
    'trainingClasses.restore': (w) =>
      w.org.mutation(api.trainingClasses.restore, { trainingClassId: w.classIds[0] }),
    'trainingClasses.updatePlaces': (w) =>
      w.org.mutation(api.trainingClasses.updatePlaces, {
        trainingClassId: w.classIds[0],
        places: 20,
      }),
    'trainingClasses.updateAllPlaces': (w) =>
      w.org.mutation(api.trainingClasses.updateAllPlaces, { trainingId: w.trainingId, places: 20 }),
    'trainingClasses.restorePlaces': (w) =>
      w.org.mutation(api.trainingClasses.restorePlaces, { trainingId: w.trainingId, classes: [] }),
    'trainingWaitlist.promote': (w) =>
      w.org.mutation(api.trainingWaitlist.promote, { trainingWaitlistEntryId: w.trainingWaiting }),
    'trainings.setPrices': (w) =>
      w.org.mutation(api.trainings.setPrices, {
        trainingId: w.trainingId,
        seriesPriceCents: 0,
        classPriceCents: 0,
        expected: { seriesPriceCents: 12_000, classPriceCents: 2_000 },
      }),
    'trainings.publish': (w) => w.org.mutation(api.trainings.publish, { trainingId: w.trainingId }),
    ...coachWrites('training'),
  },
};

/** Refused with the answer of a program that is not published, to anyone from the public side. */
const REFUSED_TO_JOIN: Record<ProgramType, Record<string, Write>> = {
  league: {
    'teams.register': (w) =>
      w.as(w.stranger).mutation(api.teams.register, { ...SEASON_SLUGS, name: 'New Team' }),
    'freeAgents.register': (w) =>
      w.as(w.assignedOrganizer).mutation(api.freeAgents.register, SEASON_SLUGS),
    'teamInvites.accept': (w) =>
      w.as(w.assignedOrganizer).mutation(api.teamInvites.accept, { token: SEASON_TOKEN }),
  },
  tournament: {
    'teams.registerForTournament': (w) =>
      w.as(w.stranger).mutation(api.teams.registerForTournament, {
        ...TOURNAMENT_SLUGS,
        name: 'New Team',
      }),
    'teams.registerForTournamentOrWaitlist': (w) =>
      w.as(w.stranger).mutation(api.teams.registerForTournamentOrWaitlist, {
        ...TOURNAMENT_SLUGS,
        name: 'New Team',
      }),
    'teamInvites.accept': (w) =>
      w.as(w.stranger).mutation(api.teamInvites.accept, { token: TOURNAMENT_TOKEN }),
  },
  camp: {
    'campRegistrations.register': (w) =>
      w.as(w.stranger).mutation(api.campRegistrations.register, {
        sessionId: w.sessionId,
        ...REGISTRATION,
      }),
    'campWaitlist.join': (w) =>
      w.as(w.stranger).mutation(api.campWaitlist.join, { sessionId: w.sessionId, ...REGISTRATION }),
  },
  training: {
    'trainingRegistrations.register': (w) =>
      w.as(w.stranger).mutation(api.trainingRegistrations.register, {
        trainingId: w.trainingId,
        ...REGISTRATION,
      }),
    'trainingWaitlist.join': (w) =>
      w.as(w.stranger).mutation(api.trainingWaitlist.join, {
        trainingId: w.trainingId,
        ...REGISTRATION,
      }),
  },
};

/** Payments, a guardian's own minors, and taking access away go on. */
const KEPT: Record<string, { type: ProgramType; write: Write }[]> = {
  'payments.start': [
    {
      type: 'league',
      write: (w) => w.as(w.captain).action(api.payments.start, { kind: 'team', teamId: w.teamA }),
    },
    {
      type: 'tournament',
      write: (w) => w.as(w.captain).action(api.payments.start, { kind: 'team', teamId: w.tourA }),
    },
    {
      type: 'camp',
      write: (w) =>
        w.as(w.guardian).action(api.payments.start, {
          kind: 'registration',
          campRegistrationId: w.campRegistration,
        }),
    },
    {
      type: 'training',
      write: (w) =>
        w.as(w.guardian).action(api.payments.start, {
          kind: 'registration',
          trainingRegistrationId: w.trainingRegistration,
        }),
    },
  ],
  'payments.markOffline': [
    {
      type: 'league',
      write: (w) => w.org.mutation(api.payments.markOffline, { teamId: w.teamA }),
    },
    {
      type: 'tournament',
      write: (w) => w.org.mutation(api.payments.markOffline, { teamId: w.tourA }),
    },
    {
      type: 'camp',
      write: (w) =>
        w.org.mutation(api.payments.markOffline, { campRegistrationId: w.campRegistration }),
    },
    {
      type: 'training',
      write: (w) =>
        w.org.mutation(api.payments.markOffline, {
          trainingRegistrationId: w.trainingRegistration,
        }),
    },
  ],
  'programCoaches.endAccess': COACHED.map((type) => ({
    type,
    write: (w: World) =>
      w.org.mutation(api.programCoaches.endAccess, {
        programId: w.programs.published[type],
        programCoachId: w.coaches[type],
      }),
  })),
  'rosterEntries.remove': [
    {
      type: 'league',
      write: (w) =>
        w.as(w.guardian).mutation(api.rosterEntries.remove, { rosterEntryId: w.minorEntry }),
    },
  ],
  'rosterEntries.renameMinor': [
    {
      type: 'league',
      write: (w) =>
        w.as(w.guardian).mutation(api.rosterEntries.renameMinor, {
          rosterEntryId: w.minorEntry,
          minorName: 'Leo Stone',
        }),
    },
  ],
};

/** Writes to an organization, an account, or a new program, which no archived program is part of. */
const NOT_ABOUT_ONE_PROGRAM = [
  'camps.create',
  'customLevels.create',
  'customLevels.remove',
  'invites.accept',
  'invites.create',
  'invites.restore',
  'invites.revoke',
  'leagues.create',
  'locations.create',
  'locations.update',
  'memberships.remove',
  'memberships.setRole',
  'minors.add',
  'minors.remove',
  'minors.rename',
  'organizations.create',
  'organizations.generateLogoUploadUrl',
  'organizations.removeLogo',
  'organizations.setLogo',
  'organizations.updateDetails',
  'programs.archive',
  'programs.restore',
  'push.sendTest',
  'push.subscribe',
  'push.unsubscribe',
  'stripeConnect.checkStatus',
  'stripeConnect.startOnboarding',
  'tournaments.create',
  'trainings.create',
];

const casesOf = (table: Record<ProgramType, Record<string, Write>>) =>
  TYPES.flatMap((type) =>
    Object.entries(table[type]).map(([name, write]) => ({ type, name, write })),
  );

async function publicWrites(): Promise<string[]> {
  const names: string[] = [];
  for (const [path, load] of Object.entries(modules)) {
    const [, file] = /^\.\/(\w+)\.ts$/.exec(path) ?? [];
    if (!file) continue;
    const exported = (await load()) as Record<string, unknown>;
    for (const [name, value] of Object.entries(exported)) {
      const registered = value as { isPublic?: true; isMutation?: true; isAction?: true } | null;
      if (registered?.isPublic && (registered.isMutation || registered.isAction)) {
        names.push(`${file}.${name}`);
      }
    }
  }
  return names;
}

describe('the writes of an archived program', () => {
  test('every public write is known to be refused, kept, or about something else', async () => {
    const known = [REFUSED, REFUSED_TO_JOIN].flatMap((table) =>
      casesOf(table).map(({ name }) => name),
    );
    expect((await publicWrites()).sort()).toEqual(
      [...new Set([...known, ...Object.keys(KEPT), ...NOT_ABOUT_ONE_PROGRAM])].sort(),
    );
  });

  test.each(casesOf(REFUSED))('$name is refused for a $type', async ({ type, write }) => {
    const w = await fullWorld();
    await w.archiveAnyway(w.programs.published[type]);
    expect(await refusal(write(w))).toEqual({
      code: PROGRAM_ARCHIVED_CODE,
      message: programArchivedMessage(type),
    });
  });

  test.each(casesOf(REFUSED_TO_JOIN))(
    '$name is refused for a $type as for one that is not published',
    async ({ type, write }) => {
      const answerOf = async (hide: Write) => {
        const w = await fullWorld();
        await hide(w);
        return refusal(write(w));
      };
      const archived = await answerOf((w) => w.archiveAnyway(w.programs.published[type]));
      expect(archived).not.toBe('no refusal');
      expect(archived).toEqual(await answerOf((w) => w.t.run((ctx) => makeDraft(ctx, w, type))));
    },
  );

  test.each(
    Object.entries(KEPT).flatMap(([name, cases]) => cases.map((one) => ({ name, ...one }))),
  )('$name goes on for a $type', async ({ type, write }) => {
    const w = await fullWorld();
    await w.t.run(async (ctx) => {
      const priced = { teamPriceCents: 40_000, ...feesOf(TEST_FEE_SETTINGS) };
      await ctx.db.patch('seasons', w.season, priced);
      await ctx.db.patch('tournaments', w.gulf, priced);
      for (const coach of Object.values(w.coaches)) {
        await ctx.db.patch('programCoaches', coach, { userId: w.otherOrganizer.userId });
      }
    });
    await w.archiveAnyway(w.programs.published[type]);
    await expect(write(w)).resolves.toBeDefined();
    expect((await w.programOf(w.programs.published[type]))!.status).toBe('archived');
  });

  test('deleting an account still takes the person out of an archived program’s rosters', async () => {
    const w = await fullWorld();
    await w.archiveAnyway(w.programs.published.league);
    await deleteAccount(w, w.player);
    const entry = await w.t.run((ctx) => ctx.db.get('rosterEntries', w.playerEntry));
    expect(entry?.status).not.toBe('rostered');
  });
});

async function makeDraft(ctx: MutationCtx, w: World, type: ProgramType): Promise<void> {
  await ctx.db.patch('programs', w.programs.published[type], { status: 'draft' });
  if (type === 'league') await ctx.db.patch('leagues', w.leagueId, { status: 'draft' });
  if (type === 'tournament') await ctx.db.patch('tournaments', w.gulf, { status: 'draft' });
  if (type === 'camp') await ctx.db.patch('camps', w.campId, { status: 'draft' });
  if (type === 'training') await ctx.db.patch('trainings', w.trainingId, { status: 'draft' });
}
