import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { AUTO_ARCHIVED_TYPES, type ProgramFinishDays } from './autoArchive';
import { dateAtUtcMinus12 } from './registration';
import { allPlayoffGames, championOf, playoffGames } from './tournamentBracket';
import { poolGames } from './tournamentPools';

type Ctx = Pick<QueryCtx, 'db'>;

// Far more seasons than a league holds, so the read stays bounded.
export const LEAGUE_SEASONS_LIMIT = 200;

export interface ProgramFinish extends ProgramFinishDays {
  /** False for a tournament that still waits for its bracket or its champion. */
  decided: boolean;
}

function finishOf(lastDay: string, resultEnteredAt: number | undefined, decided = true) {
  const resultDay = resultEnteredAt === undefined ? '' : dateAtUtcMinus12(resultEnteredAt);
  return { lastDay, finishDay: resultDay > lastDay ? resultDay : lastDay, decided };
}

async function leagueFinish(ctx: Ctx, leagueId: Id<'leagues'>): Promise<ProgramFinish | null> {
  const seasons = await ctx.db
    .query('seasons')
    .withIndex('by_leagueId_and_startDate', (q) => q.eq('leagueId', leagueId))
    .order('desc')
    .take(LEAGUE_SEASONS_LIMIT);
  if (!seasons.some(({ status }) => status === 'published')) return null;
  const lastDay = seasons.reduce((last, { endDate }) => (endDate > last ? endDate : last), '');
  const latest = await ctx.db
    .query('leagueGames')
    .withIndex('by_leagueId_and_resultEnteredAt', (q) => q.eq('leagueId', leagueId))
    .order('desc')
    .first();
  return finishOf(lastDay, latest?.resultEnteredAt);
}

async function tournamentFinish(
  ctx: Ctx,
  programId: Id<'programs'>,
): Promise<ProgramFinish | null> {
  const tournament = await ctx.db
    .query('tournaments')
    .withIndex('by_programId', (q) => q.eq('programId', programId))
    .unique();
  if (!tournament) return null;
  const playoff = await playoffGames(ctx, tournament._id);
  const games = [...allPlayoffGames(playoff), ...(await poolGames(ctx, tournament._id))];
  const latest = games.reduce<number | undefined>(
    (last, { resultEnteredAt }) =>
      resultEnteredAt !== undefined && resultEnteredAt > (last ?? 0) ? resultEnteredAt : last,
    undefined,
  );
  const decided = games.length === 0 || championOf(playoff) !== undefined;
  return finishOf(tournament.endDate, latest, decided);
}

/** When the program finishes by its dates and results so far, or null while it has no dates. */
export async function programFinishOf(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ProgramFinish | null> {
  switch (program.type) {
    case 'league':
      if (!program.leagueId) throw new Error(`Program ${program._id} has no league`);
      return leagueFinish(ctx, program.leagueId);
    case 'tournament':
      return tournamentFinish(ctx, program._id);
    case 'camp':
    case 'training':
      return program.endDate === undefined ? null : finishOf(program.endDate, undefined);
  }
}

/** What a restore remembers: the finish day the run must not archive the program for again. */
export async function finishDayToKeep(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<string | undefined> {
  const finish = await programFinishOf(ctx, program);
  const today = dateAtUtcMinus12(Date.now());
  return finish && finish.finishDay <= today ? finish.finishDay : undefined;
}

/** When the program finishes, while nothing keeps it from being archived by itself a week later. */
export async function autoArchiveOf(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ProgramFinishDays | null> {
  if (program.status !== 'published' || !AUTO_ARCHIVED_TYPES.includes(program.type)) return null;
  const finish = await programFinishOf(ctx, program);
  if (!finish?.decided) return null;
  const { lastDay, finishDay } = finish;
  if (program.keptFinishDay !== undefined && finishDay <= program.keptFinishDay) return null;
  return { lastDay, finishDay };
}

export const autoArchiveFields = {
  /** Set while the program will be archived by itself, for a caller who manages it. The page compares it with its own clock, because a query does not run again as time passes. */
  autoArchive: v.optional(v.object({ lastDay: v.string(), finishDay: v.string() })),
  /** Set on an archived program that nobody archived by hand. */
  archivedAutomatically: v.optional(v.literal(true)),
};

export async function autoArchiveAnswer(
  ctx: Ctx,
  program: Doc<'programs'>,
  { manages }: { manages: boolean },
) {
  const autoArchive = manages ? await autoArchiveOf(ctx, program) : null;
  return {
    ...(autoArchive && { autoArchive }),
    ...(program.archivedAutomatically && { archivedAutomatically: true as const }),
  };
}
