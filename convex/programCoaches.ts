import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  requireCoachEditor,
  requireCoachesEditor,
  requireCoachedProgramOrganizer,
} from './lib/access';
import {
  checkCoachName,
  checkNewCoach,
  LAST_COACH_MESSAGE,
  minimumCoaches,
  type CoachInputError,
} from './lib/coachInput';
import { coachesOf, coachNamesOf, insertCoach, restoreCoach } from './lib/programCoaches';

function refuse(error: CoachInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

export const listForManagement = query({
  args: { programId: v.id('programs') },
  returns: v.array(v.object({ programCoachId: v.id('programCoaches'), name: v.string() })),
  handler: async (ctx, { programId }) => {
    const { program } = await requireCoachedProgramOrganizer(ctx, programId);
    return (await coachesOf(ctx, program._id)).map(({ _id, name }) => ({
      programCoachId: _id,
      name,
    }));
  },
});

export const add = mutation({
  args: { programId: v.id('programs'), name: v.string() },
  returns: v.object({ programCoachId: v.id('programCoaches') }),
  handler: async (ctx, { programId, name }) => {
    const { program } = await requireCoachesEditor(ctx, programId);
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    return { programCoachId: await insertCoach(ctx, program, name.trim()) };
  },
});

export const rename = mutation({
  args: { programCoachId: v.id('programCoaches'), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { programCoachId, name }) => {
    const { program } = await requireCoachEditor(ctx, programCoachId);
    const others = (await coachesOf(ctx, program._id)).filter(({ _id }) => _id !== programCoachId);
    const refusal = checkCoachName(
      name,
      others.map((other) => other.name),
    );
    if (refusal) refuse(refusal);
    await ctx.db.patch('programCoaches', programCoachId, { name: name.trim() });
    return null;
  },
});

const removedCoach = { name: v.string(), position: v.number() };

export const remove = mutation({
  args: { programCoachId: v.id('programCoaches') },
  returns: v.object(removedCoach),
  handler: async (ctx, { programCoachId }) => {
    const { program, coach } = await requireCoachEditor(ctx, programCoachId);
    const { length } = await coachesOf(ctx, program._id);
    if (length <= minimumCoaches(program.type)) {
      throw new ConvexError({ code: 'lastCoach', message: LAST_COACH_MESSAGE });
    }
    await ctx.db.delete('programCoaches', programCoachId);
    return { name: coach.name, position: coach.position };
  },
});

/** Takes what `remove` returned. */
export const undoRemove = mutation({
  args: { programId: v.id('programs'), ...removedCoach },
  returns: v.null(),
  handler: async (ctx, { programId, name, position }) => {
    const { program } = await requireCoachesEditor(ctx, programId);
    if (!Number.isInteger(position) || position < 0) throw new Error('Not allowed');
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    await restoreCoach(ctx, program, { name: name.trim(), position });
    return null;
  },
});
