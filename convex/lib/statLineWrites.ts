// The only file that writes `statLines`. Access, and the rules in `statLineInput.ts`, are the caller's.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { StatValues } from './statLineInput';

type ReadCtx = Pick<QueryCtx, 'db'>;
type WriteCtx = Pick<MutationCtx, 'db'>;

export interface NewStatLine {
  rosterEntryId: Id<'rosterEntries'>;
  values: StatValues;
}

export function statLinesOfGame(
  ctx: ReadCtx,
  gameId: Id<'leagueGames'>,
): Promise<Doc<'statLines'>[]> {
  return ctx.db
    .query('statLines')
    .withIndex('by_gameId_and_teamId', (q) => q.eq('gameId', gameId))
    .collect();
}

export async function gameHasStatLines(ctx: ReadCtx, gameId: Id<'leagueGames'>): Promise<boolean> {
  const line = await ctx.db
    .query('statLines')
    .withIndex('by_gameId_and_teamId', (q) => q.eq('gameId', gameId))
    .first();
  return line !== null;
}

/** When the team's lines were last saved, which is the same on each of them. */
export const enteredAtOf = (lines: readonly Doc<'statLines'>[]): number | null =>
  lines[0]?.enteredAt ?? null;

/** Puts `lines` in place of `replaced`. The `kept` ones take the new time and nothing else, so a page that showed the team's lines before this save is refused. */
export async function saveStatLines(
  ctx: WriteCtx,
  game: Doc<'leagueGames'>,
  {
    teamId,
    enteredByUserId,
    lines,
    replaced = [],
    kept = [],
  }: {
    teamId: Id<'teams'>;
    enteredByUserId: Id<'users'>;
    lines: readonly NewStatLine[];
    replaced?: readonly Doc<'statLines'>[];
    kept?: readonly Doc<'statLines'>[];
  },
): Promise<number | null> {
  // Later than the save it replaces, even within one millisecond, so an Undo shown the earlier one is refused.
  const enteredAt = Math.max(Date.now(), (enteredAtOf([...replaced, ...kept]) ?? 0) + 1);
  for (const { _id } of replaced) await ctx.db.delete('statLines', _id);
  for (const { _id } of kept) await ctx.db.patch('statLines', _id, { enteredAt });
  for (const { rosterEntryId, values } of lines) {
    await ctx.db.insert('statLines', {
      organizationId: game.organizationId,
      seasonId: game.seasonId,
      gameId: game._id,
      teamId,
      rosterEntryId,
      values,
      enteredByUserId,
      enteredAt,
    });
  }
  return lines.length + kept.length > 0 ? enteredAt : null;
}

export async function deleteStatLinesOfGame(
  ctx: WriteCtx,
  gameId: Id<'leagueGames'>,
): Promise<void> {
  for (const { _id } of await statLinesOfGame(ctx, gameId)) await ctx.db.delete('statLines', _id);
}

export async function deleteStatLinesOfEntry(
  ctx: WriteCtx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<void> {
  const lines = await ctx.db
    .query('statLines')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', rosterEntryId))
    .collect();
  for (const { _id } of lines) await ctx.db.delete('statLines', _id);
}
