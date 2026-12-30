import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { ArchiveRefusalCode } from './archiveInput';
import { sessionsOf } from './campPublicList';
import { programStatus, runsOf, type ProgramRun } from './programStatus';
import { dateAtUtcMinus12 } from './registration';
import { classesToAttend } from './trainingRegistrationReads';
import { waitingQueueOf } from './trainingWaitlistQueue';

type Ctx = Pick<QueryCtx, 'db'>;

// Far more seasons than a league holds, so the reads stay bounded.
const LEAGUE_SEASONS_LIMIT = 200;

/** A league's published seasons, the latest start first. */
export function publishedSeasonsOf(
  ctx: Ctx,
  leagueId: Id<'leagues'>,
  limit: number,
): Promise<Doc<'seasons'>[]> {
  return ctx.db
    .query('seasons')
    .withIndex('by_leagueId_and_status_and_startDate', (q) =>
      q.eq('leagueId', leagueId).eq('status', 'published'),
    )
    .order('desc')
    .take(limit);
}

/** The first session's start and the last session's end, absent while there is no session. */
export async function campDates(ctx: Ctx, camp: Doc<'camps'>): Promise<Partial<ProgramRun>> {
  const first = await ctx.db
    .query('campSessions')
    .withIndex('by_campId_and_startDate', (q) => q.eq('campId', camp._id))
    .first();
  return {
    ...(first && { startDate: first.startDate }),
    ...(camp.lastSessionEndDate !== undefined && { endDate: camp.lastSessionEndDate }),
  };
}

/** The first and last scheduled class, absent while none is scheduled. */
export async function trainingDates(
  ctx: Ctx,
  training: Doc<'trainings'>,
): Promise<Partial<ProgramRun>> {
  const endDate = training.lastClassDate;
  if (endDate === undefined) return {};
  const classes = ctx.db
    .query('trainingClasses')
    .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', training._id));
  for await (const { status, date } of classes) {
    if (status === 'scheduled') return { startDate: date, endDate };
  }
  return { endDate };
}

async function seasonHasPeople(ctx: Ctx, season: Doc<'seasons'>): Promise<boolean> {
  if (season.teamCount > 0 || season.waitlistCount > 0) return true;
  const freeAgent = await ctx.db
    .query('freeAgents')
    .withIndex('by_seasonId_and_userId', (q) => q.eq('seasonId', season._id))
    .first();
  return freeAgent !== null;
}

interface ProgramUse {
  runs: ProgramRun[];
  /** Someone is registered or waiting for a date that has not passed. */
  hasPeopleToCome: () => Promise<boolean>;
}

async function leagueUse(ctx: Ctx, leagueId: Id<'leagues'>, today: string): Promise<ProgramUse> {
  const seasons = await publishedSeasonsOf(ctx, leagueId, LEAGUE_SEASONS_LIMIT);
  return {
    runs: seasons,
    hasPeopleToCome: async () => {
      for (const season of seasons) {
        if (season.endDate >= today && (await seasonHasPeople(ctx, season))) return true;
      }
      return false;
    },
  };
}

async function tournamentUse(
  ctx: Ctx,
  programId: Id<'programs'>,
  today: string,
): Promise<ProgramUse | null> {
  const tournament = await ctx.db
    .query('tournaments')
    .withIndex('by_programId', (q) => q.eq('programId', programId))
    .unique();
  return (
    tournament && {
      runs: runsOf(tournament),
      hasPeopleToCome: () =>
        Promise.resolve(
          tournament.endDate >= today &&
            ((tournament.teamCount ?? 0) > 0 || (tournament.waitlistCount ?? 0) > 0),
        ),
    }
  );
}

async function campUse(
  ctx: Ctx,
  programId: Id<'programs'>,
  today: string,
): Promise<ProgramUse | null> {
  const camp = await ctx.db
    .query('camps')
    .withIndex('by_programId', (q) => q.eq('programId', programId))
    .unique();
  return (
    camp && {
      runs: runsOf(await campDates(ctx, camp)),
      hasPeopleToCome: async () =>
        (await sessionsOf(ctx, camp._id)).some(
          ({ endDate, registeredCount, waitlistCount }) =>
            endDate >= today && (registeredCount > 0 || waitlistCount > 0),
        ),
    }
  );
}

async function trainingUse(
  ctx: Ctx,
  programId: Id<'programs'>,
  today: string,
): Promise<ProgramUse | null> {
  const training = await ctx.db
    .query('trainings')
    .withIndex('by_programId', (q) => q.eq('programId', programId))
    .unique();
  return (
    training && {
      runs: runsOf(await trainingDates(ctx, training)),
      hasPeopleToCome: async () => {
        const classes = await classesToAttend(ctx, training._id, today);
        if (classes.length === 0) return false;
        return (
          classes.some(({ registeredCount }) => registeredCount > 0) ||
          (await waitingQueueOf(ctx, training._id, classes)).length > 0
        );
      },
    }
  );
}

function useOf(ctx: Ctx, program: Doc<'programs'>, today: string): Promise<ProgramUse | null> {
  switch (program.type) {
    case 'league':
      return program.leagueId ? leagueUse(ctx, program.leagueId, today) : Promise.resolve(null);
    case 'tournament':
      return tournamentUse(ctx, program._id, today);
    case 'camp':
      return campUse(ctx, program._id, today);
    case 'training':
      return trainingUse(ctx, program._id, today);
  }
}

/** Why the program cannot be archived now, or null when it can. */
export async function archiveRefusalOf(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ArchiveRefusalCode | null> {
  const now = Date.now();
  const use = await useOf(ctx, program, dateAtUtcMinus12(now));
  if (!use) return null;
  if (programStatus(program.status, use.runs, now) === 'inProgress') return 'programInProgress';
  return (await use.hasPeopleToCome()) ? 'programHasPeople' : null;
}
