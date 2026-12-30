import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { requireCampOrganizer, requireCampReader, requireCampSessionOrganizer } from './lib/access';
import { requireNotArchived } from './lib/archived';
import {
  CAMP_SESSION_MESSAGES,
  MAX_CAMP_SESSIONS,
  checkCampSessionFields,
  checkCampSessionPlaces,
  firstCampSessionError,
  type CampSessionInputError,
} from './lib/campSessionInput';
import { CAMP_SESSIONS_LIMIT } from './lib/campLookup';
import { sessionPriceLocked, setSessionPrice, takeNewSessionPrice } from './lib/campPriceWrites';
import { deleteCampSession, insertCampSession } from './lib/tenantWrites';

function refuse(error: CampSessionInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

export const add = mutation({
  args: {
    campId: v.id('camps'),
    name: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    dailyStartTime: v.optional(v.string()),
    dailyEndTime: v.optional(v.string()),
    places: v.number(),
    registrationDeadline: v.string(),
    priceCents: v.optional(v.number()),
  },
  returns: v.object({ campSessionId: v.id('campSessions') }),
  handler: async (ctx, { campId, ...values }) => {
    const { camp } = requireNotArchived(await requireCampOrganizer(ctx, campId));
    const refusal = firstCampSessionError(checkCampSessionFields(values));
    if (refusal) refuse(refusal);
    if (camp.sessionCount >= MAX_CAMP_SESSIONS) {
      refuse({
        field: 'name',
        code: 'sessionLimit',
        message: CAMP_SESSION_MESSAGES.sessionLimit,
      });
    }
    await takeNewSessionPrice(ctx, camp, values);
    const campSessionId = await insertCampSession(ctx, camp, {
      ...values,
      name: values.name.trim(),
    });
    return { campSessionId };
  },
});

export const listForCamp = query({
  args: { campId: v.id('camps') },
  returns: v.array(
    v.object({
      campSessionId: v.id('campSessions'),
      name: v.string(),
      startDate: v.string(),
      endDate: v.string(),
      dailyStartTime: v.optional(v.string()),
      dailyEndTime: v.optional(v.string()),
      places: v.number(),
      registrationDeadline: v.string(),
      registeredCount: v.number(),
      waitlistCount: v.number(),
      priceCents: v.optional(v.number()),
      /** Set for a caller who may see payments, as the price is. */
      priceLocked: v.optional(v.boolean()),
    }),
  ),
  handler: async (ctx, { campId }) => {
    const { may } = await requireCampReader(ctx, campId);
    const sessions = await ctx.db
      .query('campSessions')
      .withIndex('by_campId_and_startDate', (q) => q.eq('campId', campId))
      .take(CAMP_SESSIONS_LIMIT);
    return sessions.map((session) => ({
      campSessionId: session._id,
      name: session.name,
      startDate: session.startDate,
      endDate: session.endDate,
      ...(session.dailyStartTime !== undefined && { dailyStartTime: session.dailyStartTime }),
      ...(session.dailyEndTime !== undefined && { dailyEndTime: session.dailyEndTime }),
      places: session.places,
      registrationDeadline: session.registrationDeadline,
      registeredCount: session.registeredCount,
      waitlistCount: session.waitlistCount,
      ...(may('viewPaymentState') && {
        ...(session.priceCents !== undefined && { priceCents: session.priceCents }),
        priceLocked: sessionPriceLocked(session),
      }),
    }));
  },
});

export const updatePlaces = mutation({
  args: { campSessionId: v.id('campSessions'), places: v.number() },
  returns: v.object({ previousPlaces: v.number() }),
  handler: async (ctx, { campSessionId, places }) => {
    const { campSession: session } = requireNotArchived(
      await requireCampSessionOrganizer(ctx, campSessionId),
    );
    const refusal = checkCampSessionPlaces(places, session.registeredCount);
    if (refusal) refuse(refusal);
    await ctx.db.patch('campSessions', campSessionId, { places });
    return { previousPlaces: session.places };
  },
});

export const setPrice = mutation({
  args: {
    campSessionId: v.id('campSessions'),
    priceCents: v.number(),
    // What the organizer last saw, so a save never replaces a price someone else has set unseen.
    expected: v.object({ priceCents: v.number() }),
  },
  returns: v.null(),
  handler: async (ctx, { campSessionId, expected, ...prices }) => {
    const { camp, campSession } = requireNotArchived(
      await requireCampSessionOrganizer(ctx, campSessionId),
    );
    await setSessionPrice(ctx, camp, campSession, prices, expected);
    return null;
  },
});

export const remove = mutation({
  args: { campSessionId: v.id('campSessions') },
  returns: v.null(),
  handler: async (ctx, { campSessionId }) => {
    const {
      campSession: session,
      camp,
      program,
    } = requireNotArchived(await requireCampSessionOrganizer(ctx, campSessionId));
    if (session.registeredCount > 0) {
      throw new ConvexError({
        code: 'hasRegistrations',
        message: CAMP_SESSION_MESSAGES.hasRegistrations(session.registeredCount),
      });
    }
    if (session.waitlistCount > 0) {
      throw new ConvexError({
        code: 'hasWaitlist',
        message: CAMP_SESSION_MESSAGES.hasWaitlist(session.waitlistCount),
      });
    }
    if (program.status === 'published' && camp.sessionCount <= 1) {
      throw new ConvexError({
        code: 'lastSession',
        message: CAMP_SESSION_MESSAGES.lastSession,
      });
    }
    await deleteCampSession(ctx, session);
    return null;
  },
});
