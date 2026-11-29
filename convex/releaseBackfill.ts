import { v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalAction, internalMutation, type MutationCtx } from './_generated/server';
import { BACKFILL_TEAM_COUNT_SCAN_LIMIT, recountTeams, recountWaiting } from './lib/rosterWrites';
import {
  BACKFILL_SCAN_LIMIT,
  backfillCampFields,
  backfillTrainingFields,
  backfillProgramEndFields,
  recountPublishedSeasons,
} from './lib/tenantWrites';

// Unguarded by environment, unlike `seed:demo`, because it runs on production.

const phaseValidator = v.union(
  v.literal('leagues'),
  v.literal('seasons'),
  v.literal('teams'),
  v.literal('camps'),
  v.literal('trainings'),
  v.literal('programs'),
);
type Phase = Infer<typeof phaseValidator>;

// Programs run last, because they read the camps' and training programs' last dates.
const PHASES: readonly Phase[] = ['leagues', 'seasons', 'teams', 'camps', 'trainings', 'programs'];

// A batch is one transaction, which may read 16,384 documents. A row's recount reads up to `BACKFILL_SCAN_LIMIT - 1` rows of each table it counts: a season two, a league one. A season also reads its league. A camp reads its sessions, at most 200; a training program its classes, at most 52. A program reads its type row.
export const BATCH_SIZE: Record<Phase, number> = {
  leagues: 10,
  seasons: 5,
  teams: 100,
  camps: 20,
  trainings: 50,
  programs: 100,
};

const backfilledValidator = v.object({
  leagues: v.number(),
  teamCounts: v.number(),
  waitlistCounts: v.number(),
  pendingInviteCounts: v.number(),
  campFields: v.number(),
  trainingFields: v.number(),
  programFields: v.number(),
});
type Backfilled = Infer<typeof backfilledValidator>;

function noneBackfilled(): Backfilled {
  return {
    leagues: 0,
    teamCounts: 0,
    waitlistCounts: 0,
    pendingInviteCounts: 0,
    campFields: 0,
    trainingFields: 0,
    programFields: 0,
  };
}

/** A recount that stops at the scan limit is short, so the run fails and the row keeps no counter. */
function exactCount(counted: number, scanLimit: number, what: string): number {
  if (counted >= scanLimit) {
    throw new Error(`${what} reaches the scan limit of ${scanLimit}, so its count would be short`);
  }
  return counted;
}

async function backfillLeague(
  ctx: MutationCtx,
  league: Doc<'leagues'>,
  backfilled: Backfilled,
): Promise<void> {
  if (league.publishedSeasonCount !== undefined) return;
  const publishedSeasonCount = exactCount(
    await recountPublishedSeasons(ctx, league._id),
    BACKFILL_SCAN_LIMIT,
    `Published seasons of league ${league.slug}`,
  );
  await ctx.db.patch('leagues', league._id, { publishedSeasonCount });
  backfilled.leagues++;
}

async function backfillSeason(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  backfilled: Backfilled,
): Promise<void> {
  if (season.teamCount === undefined) {
    const teamCount = exactCount(
      await recountTeams(ctx, season._id),
      BACKFILL_TEAM_COUNT_SCAN_LIMIT,
      `Teams of season ${season.slug}`,
    );
    await ctx.db.patch('seasons', season._id, { teamCount });
    backfilled.teamCounts++;
  }
  if (season.waitlistCount === undefined) {
    const waitlistCount = exactCount(
      await recountWaiting(ctx, season._id),
      BACKFILL_TEAM_COUNT_SCAN_LIMIT,
      `Waiting entries of season ${season.slug}`,
    );
    await ctx.db.patch('seasons', season._id, { waitlistCount });
    backfilled.waitlistCounts++;
  }
}

const batchResultValidator = v.object({
  backfilled: backfilledValidator,
  continueCursor: v.string(),
  isDone: v.boolean(),
});
type BatchResult = Infer<typeof batchResultValidator>;

async function backfillPhase(
  ctx: MutationCtx,
  phase: Phase,
  cursor: string | null,
  backfilled: Backfilled,
): Promise<{ continueCursor: string; isDone: boolean }> {
  const paginationOpts = { numItems: BATCH_SIZE[phase], cursor };
  switch (phase) {
    case 'leagues': {
      const { page, continueCursor, isDone } = await ctx.db
        .query('leagues')
        .paginate(paginationOpts);
      for (const league of page) await backfillLeague(ctx, league, backfilled);
      return { continueCursor, isDone };
    }
    case 'seasons': {
      const { page, continueCursor, isDone } = await ctx.db
        .query('seasons')
        .paginate(paginationOpts);
      for (const season of page) await backfillSeason(ctx, season, backfilled);
      return { continueCursor, isDone };
    }
    case 'teams': {
      const { page, continueCursor, isDone } = await ctx.db.query('teams').paginate(paginationOpts);
      for (const team of page) {
        if (team.pendingInviteCount !== undefined) continue;
        // A team stored before team invites existed has none.
        await ctx.db.patch('teams', team._id, { pendingInviteCount: 0 });
        backfilled.pendingInviteCounts++;
      }
      return { continueCursor, isDone };
    }
    case 'camps': {
      const { page, continueCursor, isDone } = await ctx.db.query('camps').paginate(paginationOpts);
      for (const camp of page) {
        if (await backfillCampFields(ctx, camp)) backfilled.campFields++;
      }
      return { continueCursor, isDone };
    }
    case 'trainings': {
      const { page, continueCursor, isDone } = await ctx.db
        .query('trainings')
        .paginate(paginationOpts);
      for (const training of page) {
        if (await backfillTrainingFields(ctx, training)) backfilled.trainingFields++;
      }
      return { continueCursor, isDone };
    }
    case 'programs': {
      const { page, continueCursor, isDone } = await ctx.db
        .query('programs')
        .paginate(paginationOpts);
      for (const program of page) {
        if (await backfillProgramEndFields(ctx, program)) backfilled.programFields++;
      }
      return { continueCursor, isDone };
    }
  }
}

export const backfillBatch = internalMutation({
  args: { phase: phaseValidator, cursor: v.union(v.string(), v.null()) },
  returns: batchResultValidator,
  handler: async (ctx, { phase, cursor }): Promise<BatchResult> => {
    const backfilled = noneBackfilled();
    const { continueCursor, isDone } = await backfillPhase(ctx, phase, cursor, backfilled);
    return { backfilled, continueCursor, isDone };
  },
});

// Each batch commits on its own, so a run that stops partway keeps its progress and the next run continues from the rows still unset.
export const run = internalAction({
  args: {},
  returns: v.object({ batches: v.number(), backfilled: backfilledValidator }),
  handler: async (ctx): Promise<{ batches: number; backfilled: Backfilled }> => {
    const total = noneBackfilled();
    let batches = 0;
    for (const phase of PHASES) {
      let cursor: string | null = null;
      for (;;) {
        const batch: BatchResult = await ctx.runMutation(internal.releaseBackfill.backfillBatch, {
          phase,
          cursor,
        });
        batches++;
        for (const key of Object.keys(total) as (keyof Backfilled)[]) {
          total[key] += batch.backfilled[key];
        }
        if (batch.isDone) break;
        cursor = batch.continueCursor;
      }
    }
    return { batches, backfilled: total };
  },
});
