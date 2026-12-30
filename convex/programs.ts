import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { env, mutation, query, type MutationCtx } from './_generated/server';
import { requireOrgAdmin, requireUser } from './lib/access';
import { archiveRefused } from './lib/archiveInput';
import { archiveRefusalOf } from './lib/programArchive';
import { programStatusValidator, programTypeValidator } from './lib/programs';
import { publishableProgramTypes } from './lib/programTypesOpen';
import { archiveProgram, restoreProgram } from './lib/tenantWrites';

export const publishableTypes = query({
  args: {},
  returns: v.array(programTypeValidator),
  handler: async (ctx) => {
    await requireUser(ctx);
    return [...publishableProgramTypes(env)];
  },
});

/** Signed in first, so an unknown program and another organization's look alike. */
async function requireOwnProgram(
  ctx: MutationCtx,
  programId: Id<'programs'>,
): Promise<Doc<'programs'>> {
  await requireUser(ctx);
  const program = await ctx.db.get('programs', programId);
  if (!program) throw new Error('Not allowed');
  await requireOrgAdmin(ctx, program.organizationId, 'manageOrganization');
  return program;
}

const oneProgram = { programId: v.id('programs') };

/** What the program is now, so a page behind someone else's press shows the current state. */
const currentStatus = v.object({ status: programStatusValidator });

export const archive = mutation({
  args: oneProgram,
  returns: currentStatus,
  handler: async (ctx, { programId }) => {
    const program = await requireOwnProgram(ctx, programId);
    if (program.status !== 'archived') {
      const refusal = await archiveRefusalOf(ctx, program);
      if (refusal) throw archiveRefused(refusal);
      await archiveProgram(ctx, program);
    }
    return { status: 'archived' as const };
  },
});

export const restore = mutation({
  args: oneProgram,
  returns: currentStatus,
  handler: async (ctx, { programId }) => {
    const program = await requireOwnProgram(ctx, programId);
    return { status: await restoreProgram(ctx, program) };
  },
});
