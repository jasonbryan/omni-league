import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation } from './_generated/server';
import { AUTO_ARCHIVED_TYPES, latestDueFinishDay } from './lib/autoArchive';
import { archiveRefusalOf } from './lib/programArchive';
import { autoArchiveOf } from './lib/programFinish';
import { programTypeValidator } from './lib/programs';
import { dateAtUtcMinus12 } from './lib/registration';
import { archiveProgram } from './lib/tenantWrites';

export const AUTO_ARCHIVE_BATCH = 20;

const dueToday = (finishDay: string) =>
  finishDay <= latestDueFinishDay(dateAtUtcMinus12(Date.now()));

export const start = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const lastEndDate = latestDueFinishDay(dateAtUtcMinus12(Date.now()));
    for (const type of AUTO_ARCHIVED_TYPES) {
      const firstPage = { type, lastEndDate, cursor: null };
      await ctx.scheduler.runAfter(0, internal.programAutoArchive.findDue, firstPage);
    }
    return null;
  },
});

/** Archives nothing itself, so a program that fails leaves no half of its archive behind. */
export const findDue = internalMutation({
  args: {
    type: programTypeValidator,
    // Fixed by the first page: a cursor is only good for the range it came from, and the day can turn during a run.
    lastEndDate: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { type, lastEndDate, cursor }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query('programs')
      .withIndex('by_status_and_type_and_endDate', (q) => {
        const published = q.eq('status', 'published').eq('type', type);
        // A league has no end date of its own, so every published one is read. The empty bound leaves out a camp or training program with no dates.
        return type === 'league'
          ? published
          : published.gte('endDate', '').lte('endDate', lastEndDate);
      })
      .paginate({ cursor, numItems: AUTO_ARCHIVE_BATCH });
    if (!isDone) {
      const nextPage = { type, lastEndDate, cursor: continueCursor };
      await ctx.scheduler.runAfter(0, internal.programAutoArchive.findDue, nextPage);
    }
    for (const program of page) {
      const programId = program._id;
      try {
        const finish = await autoArchiveOf(ctx, program);
        if (!finish || !dueToday(finish.finishDay)) continue;
      } catch (error) {
        console.error(`Program ${programId} was not checked for archiving`, error);
        continue;
      }
      await ctx.scheduler.runAfter(0, internal.programAutoArchive.archiveIfDue, { programId });
    }
    return null;
  },
});

/** Checks again, because the program can change after its page was read. */
export const archiveIfDue = internalMutation({
  args: { programId: v.id('programs') },
  returns: v.null(),
  handler: async (ctx, { programId }) => {
    const program = await ctx.db.get('programs', programId);
    const finish = program && (await autoArchiveOf(ctx, program));
    if (!finish || !dueToday(finish.finishDay)) return null;
    if (await archiveRefusalOf(ctx, program)) return null;
    await archiveProgram(ctx, program, { automatically: true });
    return null;
  },
});
