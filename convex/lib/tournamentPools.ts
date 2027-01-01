import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { inSeedOrder } from './bracket';
import {
  MAX_POOL_GAMES,
  poolIndexOf,
  poolNameAt,
  planPoolGames,
  snakeSplit,
  type Pool,
  type PoolIssue,
} from './pools';
import {
  deleteReportsOfGame,
  gameHasResult,
  markFirstGame,
  refuseBracket,
  tournamentTeams,
} from './tournamentBracket';

type ReadCtx = Pick<QueryCtx, 'db'>;

const STAGE = 'pool';

export function refusePool(issue: PoolIssue, extra: object = {}): never {
  refuseBracket(issue, extra);
}

export function poolGames(
  ctx: ReadCtx,
  tournamentId: Id<'tournaments'>,
): Promise<Doc<'tournamentGames'>[]> {
  return ctx.db
    .query('tournamentGames')
    .withIndex('by_tournamentId_and_stage_and_round_and_slot', (q) =>
      q.eq('tournamentId', tournamentId).eq('stage', STAGE),
    )
    .take(MAX_POOL_GAMES);
}

export function poolHasResult(games: readonly Doc<'tournamentGames'>[]): boolean {
  return games.some(gameHasResult);
}

export interface PoolSetup {
  seeds: Doc<'teams'>[];
  unconfirmed: Doc<'teams'>[];
  pools: Map<Pool, Doc<'teams'>[]>;
  unassigned: Doc<'teams'>[];
}

export async function poolSetup(ctx: ReadCtx, tournament: Doc<'tournaments'>): Promise<PoolSetup> {
  const { seeds, unconfirmed } = await tournamentTeams(ctx, tournament);
  const pools = new Map<Pool, Doc<'teams'>[]>();
  const unassigned: Doc<'teams'>[] = [];
  for (const team of seeds) {
    if (team.pool === undefined) unassigned.push(team);
    else pools.set(team.pool, [...(pools.get(team.pool) ?? []), team]);
  }
  return { seeds, unconfirmed, pools: inPoolOrder(pools), unassigned };
}

const inPoolOrder = <T>(pools: ReadonlyMap<Pool, T>): Map<Pool, T> =>
  new Map([...pools].sort(([a], [b]) => poolIndexOf(a) - poolIndexOf(b)));

export interface PoolPlay extends PoolSetup {
  games: Doc<'tournamentGames'>[];
  kept: Map<Id<'teams'>, Pool>;
}

export async function poolPlay(ctx: ReadCtx, tournament: Doc<'tournaments'>): Promise<PoolPlay> {
  const setup = await poolSetup(ctx, tournament);
  const games = await poolGames(ctx, tournament._id);
  const playsIn = new Map(
    games.flatMap(({ pool, teamIds }) =>
      teamIds.flatMap((teamId) => (pool && teamId ? [[teamId, pool] as const] : [])),
    ),
  );
  const kept = new Map<Id<'teams'>, Pool>();
  const pools = new Map(setup.pools);
  for (const team of setup.unconfirmed) {
    const pool = playsIn.get(team._id);
    if (pool === undefined) continue;
    kept.set(team._id, pool);
    pools.set(pool, inSeedOrder([...(pools.get(pool) ?? []), team]));
  }
  const settled = poolHasResult(games);
  const unassigned = setup.unassigned.filter((team) => {
    const pool = settled ? playsIn.get(team._id) : undefined;
    if (pool !== undefined) pools.set(pool, inSeedOrder([...(pools.get(pool) ?? []), team]));
    return pool === undefined;
  });
  return { ...setup, games, kept, unassigned, pools: inPoolOrder(pools) };
}

export interface PoolChange {
  teamId: Id<'teams'>;
  pool: Pool | null;
}

export async function assignPools(
  ctx: MutationCtx,
  setup: Pick<PoolSetup, 'seeds' | 'unconfirmed'>,
  poolCount: number,
): Promise<{ earlier: PoolChange[]; written: PoolChange[] }> {
  const earlier: PoolChange[] = [];
  const written: PoolChange[] = [];
  const assign = async (team: Doc<'teams'>, pool: Pool | null) => {
    if ((team.pool ?? null) === pool) return;
    earlier.push({ teamId: team._id, pool: team.pool ?? null });
    written.push({ teamId: team._id, pool });
    await ctx.db.patch('teams', team._id, { pool: pool ?? undefined });
  };
  for (const [index, seeds] of snakeSplit(setup.seeds.length, poolCount).entries()) {
    for (const seed of seeds) await assign(setup.seeds[seed - 1], poolNameAt(index));
  }
  for (const team of setup.unconfirmed) await assign(team, null);
  return { earlier, written };
}

export async function clearPools(ctx: MutationCtx, teams: readonly Doc<'teams'>[]): Promise<void> {
  for (const team of teams) {
    if (team.pool !== undefined) await ctx.db.patch('teams', team._id, { pool: undefined });
  }
}

export async function restorePools(
  ctx: MutationCtx,
  changes: readonly PoolChange[],
): Promise<void> {
  for (const { teamId, pool } of changes) {
    await ctx.db.patch('teams', teamId, { pool: pool ?? undefined });
  }
}

export async function moveToPool(ctx: MutationCtx, team: Doc<'teams'>, pool: Pool): Promise<void> {
  await ctx.db.patch('teams', team._id, { pool });
}

export async function replacePoolGames(
  ctx: MutationCtx,
  tournamentId: Id<'tournaments'>,
  pools: ReadonlyMap<Pool, readonly Doc<'teams'>[]>,
  replaced: readonly Doc<'tournamentGames'>[],
): Promise<number> {
  for (const game of replaced) {
    await deleteReportsOfGame(ctx, game._id);
    await ctx.db.delete('tournamentGames', game._id);
  }
  let gameCount = 0;
  for (const [pool, teams] of pools) {
    for (const game of planPoolGames(teams.length)) {
      await ctx.db.insert('tournamentGames', {
        tournamentId,
        stage: STAGE,
        pool,
        round: game.round,
        slot: game.slot,
        teamIds: game.entrants.map((place) => teams[place - 1]._id),
      });
      gameCount++;
    }
  }
  if (gameCount > 0) await markFirstGame(ctx, tournamentId);
  return gameCount;
}
