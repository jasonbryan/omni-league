import { ConvexError, v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { env, mutation, query, type QueryCtx } from './_generated/server';
import { assertProgramTypeOpen } from './lib/programTypesOpen';
import {
  requireOrgAdmin,
  requireProgramReaderOrForbidden,
  requireStaffOrForbidden,
  requireTrainingOrganizer,
} from './lib/access';
import { requireNotArchived } from './lib/archived';
import {
  adminListRows,
  newestFirst,
  programLocationReader,
  programLocationsValidator,
  withArchivedArg,
} from './lib/adminProgramList';
import { pageOf, pageRows, PUBLIC_LIST_MAX_ROWS, PUBLIC_LIST_PAGE_SIZE } from './lib/publicList';
import {
  getTrainingPublicPageReturns,
  publicTrainingsValidator,
  type PublicTrainingPage,
  type PublicTrainings,
} from './lib/publicPage';
import {
  hasScheduledClass,
  publicPattern,
  publicTrainingRow,
  publishedTrainingProgramOf,
  upcomingClassesOf,
  upcomingTrainings,
} from './lib/trainingPublicList';
import { currentFloorCents } from './lib/priceWrites';
import { coachNamesOf } from './lib/programCoaches';
import { publicTrainingPrices } from './lib/publicPrices';
import { dateAtUtcMinus12 } from './lib/registration';
import { programRoleValidator } from './lib/roles';
import { findOrganizationBySlug } from './lib/seasonLookup';
import { findTrainingBySlugs, trainingDetails } from './lib/trainingLookup';
import { trainingPatternValidator } from './lib/trainingPattern';
import {
  requirePublishableTraining,
  setTrainingPrices,
  trainingPricesLocked,
} from './lib/trainingPriceWrites';
import { classesToAttend } from './lib/trainingRegistrationReads';
import { waitingQueueOf } from './lib/trainingWaitlistQueue';
import { seriesEntryWaits } from './lib/trainingWaitlistReads';
import { trainingDates } from './lib/programArchive';
import { autoArchiveAnswer, autoArchiveFields } from './lib/programFinish';
import { programStatusValidator } from './lib/programs';
import { isChoosableSlug } from './lib/slugs';
import { sportValidator } from './lib/sports';
import { insertDraftTraining, leagueSlugTaken, publishTraining } from './lib/tenantWrites';
import {
  checkTrainingFields,
  firstTrainingError,
  TRAINING_MESSAGES,
  TRAINING_PUBLISH_MESSAGES,
  type TrainingInputError,
} from './lib/trainingInput';
import { assertCanPublish } from './payments/publishReadiness';

export const ADMIN_TRAININGS_LIMIT = 200;

const EMPTY_LIST = { rows: [], page: 1, pageCount: 0, total: 0 };

function refuse(error: TrainingInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

export const isSlugAvailable = query({
  args: { organizationId: v.id('organizations'), slug: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    return (
      isChoosableSlug(args.slug) && !(await leagueSlugTaken(ctx, args.organizationId, args.slug))
    );
  },
});

export const create = mutation({
  args: {
    organizationId: v.id('organizations'),
    name: v.string(),
    slug: v.string(),
    sport: sportValidator,
    locationIds: v.array(v.id('locations')),
    coachName: v.string(),
    minimumAge: v.optional(v.number()),
    maximumAge: v.optional(v.number()),
  },
  returns: v.object({ trainingId: v.id('trainings') }),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, 'manageOrganization');
    const locationIds = [...new Set(args.locationIds)];
    const refusal = firstTrainingError(
      checkTrainingFields({
        name: args.name,
        slug: args.slug,
        sport: args.sport,
        locationCount: locationIds.length,
        coachName: args.coachName,
        minimumAge: args.minimumAge,
        maximumAge: args.maximumAge,
      }),
    );
    if (refusal) refuse(refusal);
    // Distinct ids beyond the organization's locations include one that is not its own.
    const organization = await ctx.db.get('organizations', args.organizationId);
    if (locationIds.length > (organization?.locationCount ?? Infinity)) {
      throw new Error('Not allowed');
    }
    for (const id of locationIds) {
      const location = await ctx.db.get('locations', id);
      if (location?.organizationId !== args.organizationId) throw new Error('Not allowed');
    }
    if (await leagueSlugTaken(ctx, args.organizationId, args.slug)) {
      refuse({
        field: 'slug',
        code: 'slugTaken',
        message: TRAINING_MESSAGES.slugTaken(args.slug),
      });
    }
    const trainingId = await insertDraftTraining(ctx, args.organizationId, {
      name: args.name.trim(),
      slug: args.slug,
      sport: args.sport,
      locationIds,
      coachName: args.coachName.trim(),
      ...(args.minimumAge !== undefined && { minimumAge: args.minimumAge }),
      ...(args.maximumAge !== undefined && { maximumAge: args.maximumAge }),
    });
    return { trainingId };
  },
});

export const listForOrganization = query({
  args: { organizationId: v.id('organizations'), ...withArchivedArg },
  returns: v.array(
    v.object({
      trainingId: v.id('trainings'),
      programId: v.id('programs'),
      name: v.string(),
      slug: v.string(),
      coachNames: v.array(v.string()),
      minimumAge: v.optional(v.number()),
      maximumAge: v.optional(v.number()),
      status: programStatusValidator,
      sport: sportValidator,
      locations: programLocationsValidator,
      /** The first and last scheduled class, absent while none is scheduled. */
      startDate: v.optional(v.string()),
      endDate: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, { organizationId, withArchived }) => {
    await requireOrgAdmin(ctx, organizationId, 'manageOrganization');
    const trainings = await adminListRows(
      { withArchived, limit: ADMIN_TRAININGS_LIMIT },
      (status, limit) =>
        ctx.db
          .query('trainings')
          .withIndex('by_organizationId_and_status', (q) =>
            q.eq('organizationId', organizationId).eq('status', status),
          )
          .order('desc')
          .take(limit),
      newestFirst,
    );
    const locationsOf = programLocationReader(ctx, organizationId);
    const rows = [];
    for (const training of trainings) {
      const program = await ctx.db.get('programs', training.programId);
      if (program?.organizationId !== organizationId) continue;
      rows.push({
        trainingId: training._id,
        programId: program._id,
        name: program.name,
        slug: program.slug,
        coachNames: await coachNamesOf(ctx, program._id),
        ...(training.minimumAge !== undefined && { minimumAge: training.minimumAge }),
        ...(training.maximumAge !== undefined && { maximumAge: training.maximumAge }),
        status: program.status,
        sport: program.sport,
        locations: await locationsOf(program.locationIds),
        ...(await trainingDates(ctx, training)),
      });
    }
    return rows;
  },
});

async function managedPrices(ctx: Pick<QueryCtx, 'db'>, training: Doc<'trainings'>) {
  const { seriesPriceCents, classPriceCents } = training;
  const floorCents = currentFloorCents(training);
  return {
    ...(seriesPriceCents !== undefined && { seriesPriceCents }),
    ...(classPriceCents !== undefined && { classPriceCents }),
    pricesLocked: await trainingPricesLocked(ctx, training),
    pricesAvailable: floorCents !== null,
    ...(floorCents !== null && { priceLimits: { floorCents } }),
  };
}

export const getForManagement = query({
  args: { orgSlug: v.string(), trainingSlug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      trainingId: v.id('trainings'),
      programId: v.id('programs'),
      organizationId: v.id('organizations'),
      organization: v.object({ name: v.string(), slug: v.string() }),
      /** The caller's in this training program. */
      role: programRoleValidator,
      name: v.string(),
      slug: v.string(),
      status: programStatusValidator,
      sportName: v.string(),
      minimumAge: v.optional(v.number()),
      maximumAge: v.optional(v.number()),
      pattern: v.optional(trainingPatternValidator),
      locations: v.array(v.object({ name: v.string(), address: v.string() })),
      waitlistCount: v.optional(v.number()),
      /** What follows is set only for a caller who may see payments. */
      seriesPriceCents: v.optional(v.number()),
      classPriceCents: v.optional(v.number()),
      pricesLocked: v.optional(v.boolean()),
      pricesAvailable: v.optional(v.boolean()),
      priceLimits: v.optional(v.object({ floorCents: v.number() })),
      ...autoArchiveFields,
    }),
  ),
  handler: async (ctx, { orgSlug, trainingSlug }) => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found) {
      // Only staff learn that a web address is unused.
      await requireStaffOrForbidden(ctx, organization._id);
      return null;
    }
    const { role, may } = await requireProgramReaderOrForbidden(ctx, found.program);
    const classes = await classesToAttend(ctx, found.training._id, dateAtUtcMinus12(Date.now()));
    const waiting = await waitingQueueOf(ctx, found.training._id, classes);
    return {
      trainingId: found.training._id,
      programId: found.program._id,
      organizationId: organization._id,
      role,
      ...(await trainingDetails(ctx, organization, found)),
      ...(waiting.length > 0 && { waitlistCount: waiting.length }),
      ...(may('viewPaymentState') && (await managedPrices(ctx, found.training))),
      ...(await autoArchiveAnswer(ctx, found.program, { manages: may('manage') })),
    };
  },
});

const everyPrice = { seriesPriceCents: v.number(), classPriceCents: v.number() };

export const setPrices = mutation({
  args: {
    trainingId: v.id('trainings'),
    ...everyPrice,
    // What the organizer last saw, so a save never replaces a price someone else has set unseen.
    expected: v.object(everyPrice),
  },
  returns: v.null(),
  handler: async (ctx, { trainingId, expected, ...prices }) => {
    const { training } = requireNotArchived(await requireTrainingOrganizer(ctx, trainingId));
    await setTrainingPrices(ctx, training, prices, expected);
    return null;
  },
});

export const publish = mutation({
  args: { trainingId: v.id('trainings') },
  returns: v.null(),
  handler: async (ctx, { trainingId }) => {
    const { training, program } = requireNotArchived(
      await requireTrainingOrganizer(ctx, trainingId),
    );
    if (program.status === 'published') return null;
    assertProgramTypeOpen(env, 'training');
    if (!(await hasScheduledClass(ctx, training._id))) {
      throw new ConvexError({
        code: 'noClasses',
        message: TRAINING_PUBLISH_MESSAGES.noClasses,
      });
    }
    await assertCanPublish(ctx, training.organizationId);
    await publishTraining(ctx, training, requirePublishableTraining(training));
    return null;
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const getPublicPage = query({
  args: { orgSlug: v.string(), trainingSlug: v.string() },
  returns: getTrainingPublicPageReturns,
  handler: async (ctx, { orgSlug, trainingSlug }): Promise<PublicTrainingPage | null> => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    if (!organization) return null;
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    // A draft answers like an unknown training program, so nothing public says whether its slug exists.
    if (found?.program.status !== 'published' || found.training.pattern === undefined) return null;
    const details = await trainingDetails(ctx, organization, found);
    const classes = await upcomingClassesOf(ctx, found.training._id);
    // A class that was held and has passed means the program ran, so only a program with no scheduled class at all reads as cancelled.
    const everyClassCancelled =
      classes.length === 0 && !(await hasScheduledClass(ctx, found.training._id));
    return {
      organization: details.organization,
      name: details.name,
      slug: details.slug,
      sportName: details.sportName,
      coachNames: await coachNamesOf(ctx, found.program._id),
      ...(details.minimumAge !== undefined && { minimumAge: details.minimumAge }),
      ...(details.maximumAge !== undefined && { maximumAge: details.maximumAge }),
      locations: details.locations,
      pattern: publicPattern(found.training.pattern),
      ...(everyClassCancelled && { everyClassCancelled }),
      ...(found.training.pattern.allowSingleRegistration && { allowSingleRegistration: true }),
      ...((await seriesEntryWaits(ctx, found.training._id)) && { seriesWaitlist: true }),
      ...publicTrainingPrices(found.training),
      classes,
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: an anonymous public page that reads no identity and returns only published fields.
export const listPublic = query({
  args: { organizationSlug: v.string(), page: v.number(), sport: v.optional(sportValidator) },
  returns: publicTrainingsValidator,
  handler: async (ctx, { organizationSlug, page: requested, sport }): Promise<PublicTrainings> => {
    const organization = await findOrganizationBySlug(ctx, organizationSlug);
    if (!organization) return EMPTY_LIST;
    const read = await upcomingTrainings(ctx, organization._id, sport).take(PUBLIC_LIST_MAX_ROWS);
    const { page, pageCount } = pageOf(read.length, requested);
    if (pageCount === 0) return EMPTY_LIST;
    const rows = [];
    for (const training of pageRows(read.slice(0, page * PUBLIC_LIST_PAGE_SIZE), page)) {
      const program = await publishedTrainingProgramOf(ctx, training);
      const row = program && (await publicTrainingRow(ctx, organization, training, program));
      if (row) rows.push(row);
    }
    return { rows, page, pageCount, total: read.length };
  },
});
