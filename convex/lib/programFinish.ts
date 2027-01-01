import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { ProgramFinishDays } from './autoArchive';
import { dateAtUtcMinus12 } from './registration';
import { allPlayoffGames, championOf, playoffGames } from './tournamentBracket';
import { poolGames } from './tournamentPools';

type Ctx = Pick<QueryCtx, 'db'>;

export interface ProgramFinish extends ProgramFinishDays {
  decided: boolean;
}

function finishOf(lastDay: string, resultEnteredAt: number | undefined, decided = true) {
  const resultDay = resultEnteredAt === undefined ? '' : dateAtUtcMinus12(resultEnteredAt);
  return { lastDay, finishDay: resultDay > lastDay ? resultDay : lastDay, decided };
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

export async function programFinishOf(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ProgramFinish | null> {
  switch (program.type) {
    case 'league':
      return null;
    case 'tournament':
      return tournamentFinish(ctx, program._id);
    case 'camp':
    case 'training':
      return program.endDate === undefined ? null : finishOf(program.endDate, undefined);
  }
}

export async function finishDayToKeep(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<string | undefined> {
  const finish = await programFinishOf(ctx, program);
  const today = dateAtUtcMinus12(Date.now());
  return finish && finish.finishDay <= today ? finish.finishDay : undefined;
}

export async function autoArchiveOf(
  ctx: Ctx,
  program: Doc<'programs'>,
): Promise<ProgramFinishDays | null> {
  if (program.status !== 'published') return null;
  const finish = await programFinishOf(ctx, program);
  if (!finish?.decided) return null;
  const { lastDay, finishDay } = finish;
  if (program.keptFinishDay !== undefined && finishDay <= program.keptFinishDay) return null;
  return { lastDay, finishDay };
}

export const autoArchiveFields = {
  autoArchive: v.optional(v.object({ lastDay: v.string(), finishDay: v.string() })),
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
