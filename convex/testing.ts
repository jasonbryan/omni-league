import type { GenericDatabaseWriter, GenericDataModel } from 'convex/server';
import { type GenericId, type Infer, v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
  env,
} from './_generated/server';
import { ADULT_CONFIRMATION_FIELD, createAuth } from './auth';
import { authEmailKindValidator } from './lib/authEmail';
import { INVITE_LIFETIME_MS, normaliseInviteEmail } from './lib/inviteInput';
import { insertPendingInvite } from './lib/inviteWrites';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import { insertMembership } from './lib/memberships';
import { roleValidator } from './lib/roles';
import { ACCOUNTS_PER_SEED_CALL } from './lib/seedCallLimits';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertPlacedFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
  isMinorEntry,
  registerTeamOrJoinWaitlist,
  registerTournamentTeamOrJoinWaitlist,
  removeRosterEntry,
} from './lib/rosterWrites';
import { feesOf, type CopiedFees } from './lib/priceWrites';
import { seasonStatusValidator, type SeasonStatus } from './lib/seasonStatus';
import { formatLabel, isPlayersPerSideOfSport } from './lib/divisions';
import { publicationValidator } from './lib/leagueStatus';
import {
  DEFAULT_SETS_PER_GAME,
  POOL_PLAY_TIES,
  checkScore,
  forfeitScore,
  scoreValidator,
  scoreWinnerSide,
  setsPerGameValidator,
  sportValidator,
  type Score,
} from './lib/sports';
import {
  divisionSeedValidator,
  insertCampSession,
  insertDraftCamp,
  insertDraftTraining,
  insertTrainingClasses,
  setTrainingClassStatus,
  publishTraining,
  publishCamp,
  insertDraftTournament,
  insertLeague,
  insertSeason,
  insertTenant,
  leagueSeedValidator,
  programSlugTaken,
  publishTournament,
  tenantValidator,
  defaultDivision,
  type LeagueSeed,
  type LeagueSeedInput,
} from './lib/tenantWrites';
import { refuseInvalidScore, tiesAllowedIn } from './lib/gameResults';
import { poolValidator } from './lib/pools';
import { checkAdvance } from './lib/poolBracket';
import { throttleKey } from './lib/signInThrottle';
import { teamSortName } from './lib/teamInput';
import {
  bracketTypeValidator,
  grandFinalValidator,
  structureValidator,
} from './lib/tournamentEdit';
import { poolResults, replaceBracketFromPools } from './lib/tournamentPoolBracket';
import {
  assignPools,
  moveToPool,
  poolGames,
  poolSetup,
  replacePoolGames,
} from './lib/tournamentPools';
import {
  bracketExists,
  gameHasResult,
  gameIsDecided,
  replaceBracket,
  saveResult,
  tournamentTeams,
} from './lib/tournamentBracket';
import { CAMP_SESSIONS_LIMIT, findCampBySlugs } from './lib/campLookup';
import { MAX_CAMP_SESSION_PLACES } from './lib/campSessionInput';
import { insertCampRegistration } from './lib/campRegistrationWrites';
import { insertCampWaitlistEntry } from './lib/campWaitlistWrites';
import { insertTrainingWaitlistEntry } from './lib/trainingWaitlistWrites';
import { participantNamed } from './lib/minors';
import { insertDraftGame, publishGames } from './lib/leagueGameWrites';
import { findTournamentBySlugs } from './lib/tournamentLookup';
import { findTrainingBySlugs } from './lib/trainingLookup';
import { MAX_TRAINING_WEEKS } from './lib/trainingPattern';
import {
  insertTrainingClassRegistration,
  insertTrainingSeriesRegistration,
} from './lib/trainingRegistrationWrites';
import {
  assertResettableDeployment,
  assertTestDeployment,
  AUTH_COMPONENT_TABLES,
  authModelValidator,
} from './lib/testOnly';
import { connectedAccountOf } from './lib/connectedAccounts';
import { periodBefore } from './lib/platformBills';
import {
  stripeCallValidator,
  testCheckoutSessionFields,
  type StripeCall,
} from './lib/testStripeCalls';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import schema from './schema';

const OUTBOX_READ_LIMIT = 100;

export const ping = internalQuery({
  args: {},
  returns: v.literal('ok'),
  handler: () => {
    assertTestDeployment();
    return 'ok' as const;
  },
});

function withoutSystemFields({
  operation,
  account,
  idempotencyKey,
  amount,
  fee,
}: Doc<'testStripeCalls'>): StripeCall {
  return { operation, account, idempotencyKey, amount, fee };
}

export const readStripeCalls = internalQuery({
  args: {},
  returns: v.array(stripeCallValidator),
  handler: async (ctx) => {
    assertTestDeployment();
    const rows = await ctx.db.query('testStripeCalls').collect();
    return rows.map(withoutSystemFields);
  },
});

/** Only the calls about one organization's account, so tests that run at once do not mix. */
export const readOrganizationStripeCalls = internalQuery({
  args: { organizationSlug: v.string() },
  returns: v.array(stripeCallValidator),
  handler: async (ctx, { organizationSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const connected = await connectedAccountOf(ctx, organization._id);
    const rows = await ctx.db.query('testStripeCalls').collect();
    return rows
      .filter(({ account }) => account === connected?.stripeAccountId)
      .map(withoutSystemFields);
  },
});

/** Closes and sends one organization's platform bill, as the monthly run does for every organization. */
export const closePlatformBill = internalMutation({
  args: { organizationSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug }) => {
    assertTestDeployment();
    const { _id: organizationId } = await organizationBySlug(ctx, organizationSlug);
    await ctx.scheduler.runAfter(0, internal.platformBills.closeBill, {
      organizationId,
      period: periodBefore(Date.now()),
    });
    return null;
  },
});

/** The state the Checkout check then reads for a session the fake gateway created. */
export const setFakeCheckoutSession = internalMutation({
  args: testCheckoutSessionFields,
  returns: v.null(),
  handler: async (ctx, session) => {
    assertTestDeployment();
    const stored = await ctx.db
      .query('testCheckoutSessions')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', session.sessionId))
      .unique();
    if (stored) await ctx.db.replace('testCheckoutSessions', stored._id, session);
    else await ctx.db.insert('testCheckoutSessions', session);
    return null;
  },
});

// Playwright reads the link of a verification or reset email here, since local e2e sends none. It
// reads by address, so rows other workers write never push a test's own row out of the answer.
export const readOutbox = internalQuery({
  args: { to: v.string(), kind: v.optional(authEmailKindValidator) },
  returns: v.array(
    v.object({
      kind: authEmailKindValidator,
      to: v.string(),
      url: v.string(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { to, kind }) => {
    assertTestDeployment();
    const rows = await ctx.db
      .query('testEmailOutbox')
      .withIndex('by_to_and_kind', (q) =>
        kind === undefined ? q.eq('to', to) : q.eq('to', to).eq('kind', kind),
      )
      .order('desc')
      .take(OUTBOX_READ_LIMIT);
    return rows.map(({ kind, to, url, createdAt }) => ({ kind, to, url, createdAt }));
  },
});

// Convex stops a transaction at 4,096 reads and counts each delete as a read, so a batch of 500
// deletes (about 1,000 reads) leaves room even for the component's `deleteMany`, which runs inside
// the calling transaction.
const RESET_BATCH = 500;

const resetCountsValidator = v.object({
  documents: v.number(),
  authDocuments: v.number(),
  scheduledFunctions: v.number(),
  files: v.number(),
});

// Convex refuses tokens signed with a new key until the key set it holds expires, so staging keeps
// its keys. A test run has a new `BETTER_AUTH_SECRET`, which cannot decrypt an earlier run's key.
function keepsSigningKeys(): boolean {
  return env.IS_TEST !== 'true';
}

// An action: each batch is its own transaction, under the read limit.
export const reset = internalAction({
  args: {},
  returns: resetCountsValidator,
  handler: async (ctx): Promise<Infer<typeof resetCountsValidator>> => {
    assertResettableDeployment();
    let documents = 0;
    for (const table of Object.keys(schema.tables)) {
      for (;;) {
        const count: number = await ctx.runMutation(internal.testing.resetSchemaBatch, { table });
        documents += count;
        if (count < RESET_BATCH) break;
      }
    }
    let authDocuments = 0;
    for (const model of AUTH_COMPONENT_TABLES) {
      if (model === 'jwks' && keepsSigningKeys()) continue;
      for (;;) {
        const count: number = await ctx.runMutation(internal.testing.resetAuthBatch, { model });
        authDocuments += count;
        if (count < RESET_BATCH) break;
      }
    }
    // Cancelling keeps the row, so each batch resumes from the previous one's cursor.
    let scheduledFunctions = 0;
    let cursor: string | null = null;
    for (;;) {
      const batch: { cancelled: number; cursor: string; isDone: boolean } = await ctx.runMutation(
        internal.testing.resetScheduledBatch,
        { cursor },
      );
      scheduledFunctions += batch.cancelled;
      if (batch.isDone) break;
      cursor = batch.cursor;
    }
    let files = 0;
    for (;;) {
      const count: number = await ctx.runMutation(internal.testing.resetFilesBatch, {});
      files += count;
      if (count < RESET_BATCH) break;
    }
    return { documents, authDocuments, scheduledFunctions, files };
  },
});

export const resetSchemaBatch = internalMutation({
  args: { table: v.string() },
  returns: v.number(),
  handler: async (ctx, { table }) => {
    assertResettableDeployment();
    if (!Object.hasOwn(schema.tables, table)) {
      throw new Error(`No table named ${JSON.stringify(table)} in the schema`);
    }
    // Table names come from the schema at run time, so the writer is typed by name only.
    const db: GenericDatabaseWriter<GenericDataModel> = ctx.db;
    const docs = await db.query(table).take(RESET_BATCH);
    for (const doc of docs) await db.delete(table, doc['_id'] as GenericId<string>);
    return docs.length;
  },
});

export const resetAuthBatch = internalMutation({
  args: { model: authModelValidator },
  returns: v.number(),
  handler: async (ctx, { model }) => {
    assertResettableDeployment();
    // The component's generated return type is `any`. Deleted documents leave the index, so every
    // call starts from the beginning.
    const { count } = (await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model },
      paginationOpts: { numItems: RESET_BATCH, cursor: null },
    })) as { count: number };
    return count;
  },
});

export const resetScheduledBatch = internalMutation({
  args: { cursor: v.union(v.null(), v.string()) },
  returns: v.object({ cancelled: v.number(), cursor: v.string(), isDone: v.boolean() }),
  handler: async (ctx, { cursor }) => {
    assertResettableDeployment();
    const { page, continueCursor, isDone } = await ctx.db.system
      .query('_scheduled_functions')
      .paginate({ numItems: RESET_BATCH, cursor });
    let cancelled = 0;
    for (const job of page) {
      if (job.state.kind === 'pending' || job.state.kind === 'inProgress') {
        await ctx.scheduler.cancel(job._id);
        cancelled++;
      }
    }
    return { cancelled, cursor: continueCursor, isDone };
  },
});

export const resetFilesBatch = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    assertResettableDeployment();
    const files = await ctx.db.system.query('_storage').take(RESET_BATCH);
    for (const file of files) await ctx.storage.delete(file._id);
    return files.length;
  },
});

function withDivision(league: LeagueSeedInput): LeagueSeed {
  return { ...league, division: league.division ?? defaultDivision(league.sport) };
}

const seedUserValidator = v.object({ name: v.string(), email: v.string(), password: v.string() });

type SeedUser = Infer<typeof seedUserValidator>;

/** Verified through the component, so a seeded user signs in whether sending is on or off. */
async function signUpVerified(
  ctx: ActionCtx,
  auth: ReturnType<typeof createAuth>,
  { name, email, password }: SeedUser,
): Promise<void> {
  // The 18+ field is this app's (convex/auth.ts), so Better Auth's body type does not list it.
  const body = { name, email, password, [ADULT_CONFIRMATION_FIELD]: true };
  await auth.api.signUpEmail({ body });
  // Better Auth stores emails in lower case.
  await ctx.runMutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: 'email', value: email.toLowerCase() }],
      update: { emailVerified: true },
    },
  });
}

// An action: sign-up runs through the Better Auth component's adapter.
export const seedLeague = internalAction({
  args: { ...tenantValidator.fields, users: v.optional(v.array(seedUserValidator)) },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { users = [], ...tenant }): Promise<{ slug: string }> => {
    assertTestDeployment();
    const { slug }: { slug: string } = await ctx.runMutation(internal.testing.seedTenant, tenant);
    const auth = createAuth(ctx);
    for (const user of users) await signUpVerified(ctx, auth, user);
    return { slug };
  },
});

export const seedTenant = internalMutation({
  args: tenantValidator,
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, tenant) => {
    assertTestDeployment();
    await insertTenant(ctx, { ...tenant, leagues: tenant.leagues.map(withDivision) });
    return { slug: tenant.organization.slug };
  },
});

export const addLeague = internalMutation({
  args: { organizationSlug: v.string(), ...leagueSeedValidator.fields },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { organizationSlug, ...league }) => {
    assertTestDeployment();
    const organization = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', organizationSlug))
      .unique();
    if (!organization) {
      throw new Error(`No organization has the slug ${JSON.stringify(organizationSlug)}`);
    }
    const { slug } = await insertLeague(ctx, organization._id, withDivision(league));
    return { slug };
  },
});

export const seedSignInFailures = internalMutation({
  args: { email: v.string(), failures: v.number() },
  returns: v.null(),
  handler: async (ctx, { email, failures }) => {
    assertTestDeployment();
    const key = await throttleKey(email);
    const row = await ctx.db
      .query('signInFailures')
      .withIndex('by_email', (q) => q.eq('email', key))
      .unique();
    if (row) await ctx.db.patch('signInFailures', row._id, { failures, blockedUntil: 0 });
    else await ctx.db.insert('signInFailures', { email: key, failures, blockedUntil: 0 });
    return null;
  },
});

/** An active Stripe account, which publishing needs, without the onboarding. */
export const seedConnectedAccount = internalMutation({
  args: { organizationSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug }) => {
    assertTestDeployment();
    const { _id: organizationId } = await organizationBySlug(ctx, organizationSlug);
    if (await connectedAccountOf(ctx, organizationId)) {
      throw new Error(`${organizationSlug} already has a connected account`);
    }
    await ctx.db.insert('connectedAccounts', {
      organizationId,
      stripeAccountId: `acct_seeded_${organizationId}`,
      contactEmail: 'admin@example.test',
      status: 'active',
      requirementsDue: [],
      linkAttempts: 1,
      checkFailed: false,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const addMembership = internalMutation({
  args: { organizationSlug: v.string(), email: v.string(), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, email, role }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const user = await userByEmail(ctx, email);
    await assertNoMembership(ctx, user, organization);
    await insertMembership(ctx, user._id, organization._id, role);
    return null;
  },
});

export const addLeagueOrganizer = internalMutation({
  args: {
    organizationSlug: v.string(),
    email: v.string(),
    leagueSlugs: v.array(v.string()),
    tournamentSlugs: v.optional(v.array(v.string())),
    campSlugs: v.optional(v.array(v.string())),
    trainingSlugs: v.optional(v.array(v.string())),
  },
  returns: v.null(),
  handler: async (
    ctx,
    {
      organizationSlug,
      email,
      leagueSlugs,
      tournamentSlugs = [],
      campSlugs = [],
      trainingSlugs = [],
    },
  ) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const user = await userByEmail(ctx, email);
    await assertNoMembership(ctx, user, organization);
    const leagueIds = [];
    for (const slug of leagueSlugs) {
      const league = await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_slug', (q) =>
          q.eq('organizationId', organization._id).eq('slug', slug),
        )
        .unique();
      if (!league) throw new Error(`No league has the slug ${JSON.stringify(slug)}`);
      leagueIds.push(league._id);
    }
    const programIds = [];
    for (const [type, slugs] of [
      ['tournament', tournamentSlugs],
      ['camp', campSlugs],
      ['training', trainingSlugs],
    ] as const) {
      for (const slug of slugs) {
        const program = await ctx.db
          .query('programs')
          .withIndex('by_organizationId_and_slug', (q) =>
            q.eq('organizationId', organization._id).eq('slug', slug),
          )
          .unique();
        if (program?.type !== type) {
          throw new Error(`No ${type} has the slug ${JSON.stringify(slug)}`);
        }
        programIds.push(program._id);
      }
    }
    await insertMembership(ctx, user._id, organization._id, 'assigned', { leagueIds, programIds });
    return null;
  },
});

export const assignForeignLeague = internalMutation({
  args: {
    organizationSlug: v.string(),
    email: v.string(),
    leagueOrganizationSlug: v.string(),
    leagueSlug: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, email, leagueOrganizationSlug, leagueSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const user = await userByEmail(ctx, email);
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) =>
        q.eq('userId', user._id).eq('organizationId', organization._id),
      )
      .unique();
    if (!membership) throw new Error('This user has no membership in the organization');
    const leagueOrganization = await organizationBySlug(ctx, leagueOrganizationSlug);
    if (leagueOrganization._id === organization._id) {
      throw new Error('The league must belong to another organization');
    }
    const league = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', leagueOrganization._id).eq('slug', leagueSlug),
      )
      .unique();
    if (!league) throw new Error(`No league has the slug ${JSON.stringify(leagueSlug)}`);
    await ctx.db.patch('memberships', membership._id, {
      leagueIds: [...membership.leagueIds, league._id],
    });
    return null;
  },
});

// Skips `seasons.create`'s rules, so a test can seed a deadline on or after the start date.
export const seedSeason = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    name: v.string(),
    slug: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    playersPerSide: v.optional(v.number()),
    minimumRosterSize: v.number(),
    maxTeams: v.optional(v.number()),
    maxRosterSize: v.optional(v.number()),
    teamPriceCents: v.optional(v.number()),
    playerPriceCents: v.optional(v.number()),
    status: v.optional(seasonStatusValidator),
  },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { organizationSlug, leagueSlug, status, ...season }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const league = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organization._id).eq('slug', leagueSlug),
      )
      .unique();
    if (!league) throw new Error(`No league has the slug ${JSON.stringify(leagueSlug)}`);
    await insertSeason(ctx, league, seasonToInsert(league, season, status), status);
    return { slug: season.slug };
  },
});

// Skips `tournaments.create`'s rules, so a test can seed a deadline that has passed.
export const seedTournament = internalMutation({
  args: {
    organizationSlug: v.string(),
    name: v.string(),
    slug: v.string(),
    sport: sportValidator,
    locationNames: v.array(v.string()),
    division: v.optional(divisionSeedValidator),
    startDate: v.string(),
    endDate: v.string(),
    registrationDeadline: v.string(),
    maximumTeams: v.number(),
    status: v.optional(publicationValidator),
    bracketType: v.optional(bracketTypeValidator),
    grandFinal: v.optional(grandFinalValidator),
    teamPriceCents: v.optional(v.number()),
  },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { organizationSlug, locationNames, division, status, ...tournament }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    if (await programSlugTaken(ctx, organization._id, tournament.slug)) {
      throw new Error(`The web address ${JSON.stringify(tournament.slug)} is taken`);
    }
    const locationIds: Id<'locations'>[] = [];
    for (const name of locationNames) {
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization._id).eq('name', name),
        )
        .first();
      if (!location) throw new Error(`No location is named ${JSON.stringify(name)}`);
      locationIds.push(location._id);
    }
    const { gender, playersPerSide, level, ageGroup } =
      division ?? defaultDivision(tournament.sport);
    const tournamentId = await insertDraftTournament(ctx, organization._id, {
      ...tournament,
      locationIds,
      division: { gender, playersPerSide, level, ageGroup },
    });
    if (status === 'published') {
      await publishTournament(
        ctx,
        (await ctx.db.get('tournaments', tournamentId))!,
        feesOf(TEST_FEE_SETTINGS),
      );
    }
    return { slug: tournament.slug };
  },
});

export const seedCamp = internalMutation({
  args: {
    organizationSlug: v.string(),
    name: v.string(),
    slug: v.string(),
    sport: sportValidator,
    locationNames: v.array(v.string()),
    minimumAge: v.number(),
    maximumAge: v.number(),
  },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { organizationSlug, locationNames, ...camp }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    if (await programSlugTaken(ctx, organization._id, camp.slug)) {
      throw new Error(`The web address ${JSON.stringify(camp.slug)} is taken`);
    }
    const locationIds: Id<'locations'>[] = [];
    for (const name of locationNames) {
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization._id).eq('name', name),
        )
        .first();
      if (!location) throw new Error(`No location is named ${JSON.stringify(name)}`);
      locationIds.push(location._id);
    }
    await insertDraftCamp(ctx, organization._id, { ...camp, locationIds });
    return { slug: camp.slug };
  },
});

export const seedCampSession = internalMutation({
  args: {
    organizationSlug: v.string(),
    campSlug: v.string(),
    name: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    dailyStartTime: v.optional(v.string()),
    dailyEndTime: v.optional(v.string()),
    places: v.number(),
    registrationDeadline: v.string(),
    registeredCount: v.optional(v.number()),
    priceCents: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, campSlug, registeredCount, ...session }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findCampBySlugs(ctx, organization, campSlug);
    if (!found) throw new Error(`No camp has the web address ${JSON.stringify(campSlug)}`);
    const id = await insertCampSession(ctx, found.camp, session);
    if (registeredCount !== undefined) await ctx.db.patch('campSessions', id, { registeredCount });
    return null;
  },
});

/** A minor is named: the seed finds or saves the one of that name on the account. */
const seededParticipantValidator = v.union(
  v.object({ kind: v.literal('self') }),
  v.object({ kind: v.literal('minor'), minorName: v.string() }),
);

/** Skips every rule of `campRegistrations.register`: publication, the deadline, the limits on minors, a repeat, the ages, and the places. */
export const seedCampRegistration = internalMutation({
  args: {
    organizationSlug: v.string(),
    campSlug: v.string(),
    sessionName: v.string(),
    email: v.string(),
    participant: seededParticipantValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, campSlug, sessionName, email, participant }) => {
    assertTestDeployment();
    const session = await campSessionByName(ctx, organizationSlug, campSlug, sessionName);
    const user = await userByEmail(ctx, email);
    await insertCampRegistration(ctx, session, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, participant),
    });
    return null;
  },
});

/** Skips the rules `seedCampRegistration` skips, for many participants in one transaction so their writes to the session's count cannot conflict. */
export const seedCampRegistrations = internalMutation({
  args: {
    organizationSlug: v.string(),
    campSlug: v.string(),
    sessionName: v.string(),
    email: v.string(),
    participants: v.array(seededParticipantValidator),
  },
  returns: v.object({ count: v.number() }),
  handler: async (ctx, { organizationSlug, campSlug, sessionName, email, participants }) => {
    assertTestDeployment();
    if (participants.length === 0 || participants.length > MAX_CAMP_SESSION_PLACES) {
      throw new Error(`A seed adds from 1 to ${MAX_CAMP_SESSION_PLACES} participants per call`);
    }
    const { _id: sessionId } = await campSessionByName(
      ctx,
      organizationSlug,
      campSlug,
      sessionName,
    );
    const user = await userByEmail(ctx, email);
    for (const participant of participants) {
      // The helper adds 1 to the count of the document it is given, so a document read before an earlier insert is stale.
      const session = await ctx.db.get('campSessions', sessionId);
      await insertCampRegistration(ctx, session!, {
        userId: user._id,
        participant: await participantNamed(ctx, user._id, participant),
      });
    }
    return { count: participants.length };
  },
});

/** Skips every rule of `campWaitlist.join`, the places included, so a session can wait with a place free. */
export const seedCampWaitlistEntry = internalMutation({
  args: {
    organizationSlug: v.string(),
    campSlug: v.string(),
    sessionName: v.string(),
    email: v.string(),
    participant: seededParticipantValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, campSlug, sessionName, email, participant }) => {
    assertTestDeployment();
    const session = await campSessionByName(ctx, organizationSlug, campSlug, sessionName);
    const user = await userByEmail(ctx, email);
    await insertCampWaitlistEntry(ctx, session._id, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, participant),
    });
    return null;
  },
});

/** Skips the rule that a camp has a session. */
export const publishSeededCamp = internalMutation({
  args: { organizationSlug: v.string(), campSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, campSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findCampBySlugs(ctx, organization, campSlug);
    if (!found) throw new Error(`No camp has the web address ${JSON.stringify(campSlug)}`);
    await publishCamp(ctx, found.camp, feesOf(TEST_FEE_SETTINGS));
    return null;
  },
});

export const seedTraining = internalMutation({
  args: {
    organizationSlug: v.string(),
    name: v.string(),
    slug: v.string(),
    sport: sportValidator,
    locationNames: v.array(v.string()),
    coachName: v.string(),
    minimumAge: v.optional(v.number()),
    maximumAge: v.optional(v.number()),
  },
  returns: v.object({ slug: v.string() }),
  handler: async (ctx, { organizationSlug, locationNames, ...training }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    if (await programSlugTaken(ctx, organization._id, training.slug)) {
      throw new Error(`The web address ${JSON.stringify(training.slug)} is taken`);
    }
    const locationIds: Id<'locations'>[] = [];
    for (const name of locationNames) {
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization._id).eq('name', name),
        )
        .first();
      if (!location) throw new Error(`No location is named ${JSON.stringify(name)}`);
      locationIds.push(location._id);
    }
    await insertDraftTraining(ctx, organization._id, { ...training, locationIds });
    return { slug: training.slug };
  },
});

/** Skips the rules of `trainingClasses.schedule`, so a test can seed classes that have passed. */
export const seedTrainingClasses = internalMutation({
  args: {
    organizationSlug: v.string(),
    trainingSlug: v.string(),
    weekday: v.number(),
    startTime: v.string(),
    endTime: v.string(),
    firstDate: v.string(),
    weeks: v.number(),
    placesPerClass: v.number(),
    registrationDeadline: v.string(),
    allowSingleRegistration: v.optional(v.boolean()),
  },
  returns: v.object({ classCount: v.number() }),
  handler: async (ctx, { organizationSlug, trainingSlug, allowSingleRegistration, ...pattern }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    const classCount = await insertTrainingClasses(ctx, found.training, {
      ...pattern,
      allowSingleRegistration: allowSingleRegistration ?? false,
    });
    return { classCount };
  },
});

/** Cancels every class the way `trainingClasses.cancel` does, which the e2e has no sign-in for. */
export const cancelSeededTrainingClasses = internalMutation({
  args: { organizationSlug: v.string(), trainingSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, trainingSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    const classes = await ctx.db
      .query('trainingClasses')
      .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', found.training._id))
      .take(MAX_TRAINING_WEEKS);
    for (const row of classes) await setTrainingClassStatus(ctx, row, 'cancelled');
    return null;
  },
});

/** Skips the rule that a training program has a class. */
export const publishSeededTraining = internalMutation({
  args: { organizationSlug: v.string(), trainingSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, trainingSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    await publishTraining(ctx, found.training, feesOf(TEST_FEE_SETTINGS));
    return null;
  },
});

/** Sets the count directly, so a class can be part-filled or full with no registrant. */
export const setTrainingClassRegistered = internalMutation({
  args: {
    organizationSlug: v.string(),
    trainingSlug: v.string(),
    date: v.string(),
    registeredCount: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, trainingSlug, date, registeredCount }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    const row = await ctx.db
      .query('trainingClasses')
      .withIndex('by_trainingId_and_date', (q) =>
        q.eq('trainingId', found.training._id).eq('date', date),
      )
      .first();
    if (!row) throw new Error(`No class is on ${date}`);
    await ctx.db.patch('trainingClasses', row._id, { registeredCount });
    return null;
  },
});

/** Skips every rule of `trainingRegistrations.register`: publication, the deadline, the limits on minors, a repeat, the ages, and the places. The series takes a place in every class that is scheduled, passed ones included; `date` names the one class instead. */
export const seedTrainingRegistration = internalMutation({
  args: {
    organizationSlug: v.string(),
    trainingSlug: v.string(),
    email: v.string(),
    participant: seededParticipantValidator,
    date: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, trainingSlug, email, participant: named, date }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    const { training } = found;
    const classes = await ctx.db
      .query('trainingClasses')
      .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', training._id))
      .take(MAX_TRAINING_WEEKS);
    const user = await userByEmail(ctx, email);
    const participant = await participantNamed(ctx, user._id, named);
    if (date === undefined) {
      await insertTrainingSeriesRegistration(
        ctx,
        training,
        classes.filter((row) => row.status === 'scheduled'),
        { userId: user._id, participant },
      );
      return null;
    }
    const trainingClass = classes.find((row) => row.date === date);
    if (!trainingClass) throw new Error(`No class is on ${date}`);
    await insertTrainingClassRegistration(ctx, training, trainingClass, {
      userId: user._id,
      participant,
    });
    return null;
  },
});

/** Skips every rule of `trainingWaitlist.join`, the places included, so a series, or the class `date` names, can wait with a place free. */
export const seedTrainingWaitlistEntry = internalMutation({
  args: {
    organizationSlug: v.string(),
    trainingSlug: v.string(),
    email: v.string(),
    participant: seededParticipantValidator,
    date: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, trainingSlug, email, participant: named, date }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTrainingBySlugs(ctx, organization, trainingSlug);
    if (!found)
      throw new Error(`No training program has the web address ${JSON.stringify(trainingSlug)}`);
    const user = await userByEmail(ctx, email);
    const participant = await participantNamed(ctx, user._id, named);
    const trainingClass =
      date === undefined
        ? undefined
        : await ctx.db
            .query('trainingClasses')
            .withIndex('by_trainingId_and_date', (q) =>
              q.eq('trainingId', found.training._id).eq('date', date),
            )
            .unique();
    if (date !== undefined && !trainingClass) throw new Error(`No class is on ${date}`);
    await insertTrainingWaitlistEntry(ctx, found.training, {
      userId: user._id,
      participant,
      ...(trainingClass && { classId: trainingClass._id }),
    });
    return null;
  },
});

/** Another editor's save, for the e2e of a form that was loaded before it. */
export const setTournamentMaximumTeams = internalMutation({
  args: { organizationSlug: v.string(), tournamentSlug: v.string(), maximumTeams: v.number() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, maximumTeams }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    await ctx.db.patch('tournaments', found.tournament._id, { maximumTeams });
    return null;
  },
});

/** The sets per game an organizer would choose on the tournament's details, so a test can play a best-of-3 game. */
export const setTournamentSetsPerGame = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    setsPerGame: setsPerGameValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, setsPerGame }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    await ctx.db.patch('tournaments', found.tournament._id, { setsPerGame });
    return null;
  },
});

/** The structure an organizer would choose on the tournament's details, so a test can open a Pools, then bracket tournament. */
export const setTournamentStructure = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    structure: structureValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, structure }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    await ctx.db.patch('tournaments', found.tournament._id, { structure });
    return null;
  },
});

/** A team's pool as another organizer's move sets it, so a test can change the pools behind an open page. */
export const setTeamPool = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    teamName: v.string(),
    pool: poolValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, teamName, pool }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const team = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) =>
        q.eq('tournamentId', found.tournament._id).eq('sortName', teamSortName(teamName)),
      )
      .first();
    if (!team) throw new Error(`No team is named ${JSON.stringify(teamName)}`);
    await moveToPool(ctx, team, pool);
    return null;
  },
});

const seasonSeedValidator = v.object({
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  playersPerSide: v.optional(v.number()),
  minimumRosterSize: v.number(),
  maxTeams: v.optional(v.number()),
  maxRosterSize: v.optional(v.number()),
  teamPriceCents: v.optional(v.number()),
  playerPriceCents: v.optional(v.number()),
  status: v.optional(seasonStatusValidator),
});

// One mutation writes the league's `publishedSeasonCount` once per season. Many `seedSeason` calls at
// once for one league conflict (`OptimisticConcurrencyControlFailure`) on a slow runner.
export const seedSeasons = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasons: v.array(seasonSeedValidator),
  },
  returns: v.object({ count: v.number() }),
  handler: async (ctx, { organizationSlug, leagueSlug, seasons }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const league = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organization._id).eq('slug', leagueSlug),
      )
      .unique();
    if (!league) throw new Error(`No league has the slug ${JSON.stringify(leagueSlug)}`);
    for (const { status, ...season } of seasons) {
      await insertSeason(ctx, league, seasonToInsert(league, season, status), status);
    }
    return { count: seasons.length };
  },
});

function seasonToInsert<S extends { playersPerSide?: number | undefined }>(
  league: Doc<'leagues'>,
  season: S,
  status: SeasonStatus | undefined,
): Omit<S, 'playersPerSide'> & { playersPerSide: number; fees?: CopiedFees } {
  const playersPerSide = season.playersPerSide ?? league.playersPerSide;
  if (!isPlayersPerSideOfSport(league.sport, playersPerSide)) {
    throw new Error(
      `${formatLabel(playersPerSide)} is not a format of ${league.sport}, the sport of league ${league.slug}`,
    );
  }
  return {
    ...season,
    playersPerSide,
    ...(status === 'published' && { fees: feesOf(TEST_FEE_SETTINGS) }),
  };
}

// Through the roster writer, so a seeded team keeps the counters and the one-team rule. Skips the registration window.
export const seedTeam = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasonSlug: v.string(),
    name: v.string(),
    captainEmail: v.string(),
  },
  returns: v.object({ teamId: v.id('teams') }),
  handler: async (ctx, { organizationSlug, leagueSlug, seasonSlug, name, captainEmail }) => {
    assertTestDeployment();
    const season = await seasonBySlugs(ctx, organizationSlug, leagueSlug, seasonSlug);
    const captain = await userByEmail(ctx, captainEmail);
    const teamId = await insertTeamWithCaptain(ctx, season, { name, captainUserId: captain._id });
    return { teamId };
  },
});

/** A published game at the league's first location, through the writer the schedule uses. Skips its rules and the organizer check. */
export const seedPublishedGame = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasonSlug: v.string(),
    teamAName: v.string(),
    teamBName: v.string(),
    date: v.string(),
    startTime: v.string(),
  },
  returns: v.object({ gameId: v.id('leagueGames') }),
  handler: async (
    ctx,
    { organizationSlug, leagueSlug, seasonSlug, teamAName, teamBName, ...at },
  ) => {
    assertTestDeployment();
    const season = await seasonBySlugs(ctx, organizationSlug, leagueSlug, seasonSlug);
    const league = await ctx.db.get('leagues', season.leagueId);
    const locationId = league?.locationIds[0];
    if (!locationId) throw new Error(`The league ${JSON.stringify(leagueSlug)} has no location`);
    const teams = await ctx.db
      .query('teams')
      .withIndex('by_seasonId_and_sortName', (q) => q.eq('seasonId', season._id))
      .collect();
    const teamId = (name: string) => {
      const team = teams.find((candidate) => candidate.name === name);
      if (!team) throw new Error(`The season has no team named ${JSON.stringify(name)}`);
      return team._id;
    };
    const gameId = await insertDraftGame(ctx, season, {
      teamAId: teamId(teamAName),
      teamBId: teamId(teamBName),
      ...at,
      locationId,
    });
    await publishGames(ctx, season._id, [{ gameId, date: at.date }]);
    return { gameId };
  },
});

// Through the roster writer, so a seeded team keeps the counters and the one-team rule. Skips the registration window.
export const seedTournamentTeam = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    name: v.string(),
    captainEmail: v.string(),
  },
  returns: v.object({ teamId: v.id('teams') }),
  handler: async (ctx, { organizationSlug, tournamentSlug, name, captainEmail }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const captain = await userByEmail(ctx, captainEmail);
    const teamId = await insertTournamentTeamWithCaptain(ctx, found.tournament, {
      name,
      captainUserId: captain._id,
    });
    return { teamId };
  },
});

/** Teams with full rosters through the roster writers, for a bracket: the players are accounts with no sign-in, so a seed hashes no password. Skips the registration window. */
export const seedTournamentRosters = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    // Players default to the tournament's minimum roster size.
    teams: v.array(
      v.object({
        name: v.string(),
        players: v.optional(v.number()),
        captainEmail: v.optional(v.string()),
      }),
    ),
  },
  returns: v.object({ teamIds: v.array(v.id('teams')) }),
  handler: async (ctx, { organizationSlug, tournamentSlug, teams }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament } = found;
    const teamIds: Id<'teams'>[] = [];
    for (const { name, players = tournament.minimumRosterSize, captainEmail } of teams) {
      const player = (number: number) =>
        ctx.db.insert('users', {
          authUserId: `e2e-roster-${tournamentSlug}-${name}-${number}`,
          name: `${name} ${number}`,
          adultConfirmedAt: 1,
        });
      const captainUserId =
        captainEmail === undefined ? await player(1) : (await userByEmail(ctx, captainEmail))._id;
      const teamId = await insertTournamentTeamWithCaptain(ctx, tournament, {
        name,
        captainUserId,
      });
      const team = (await ctx.db.get('teams', teamId))!;
      for (let number = 2; number <= players; number++) {
        await addRosterEntry(ctx, team, {
          userId: await player(number),
          source: 'invite',
          addedByUserId: captainUserId,
        });
      }
      teamIds.push(teamId);
    }
    return { teamIds };
  },
});

/** The bracket of the tournament's confirmed teams, in registration order, through the writer `tournamentGames.createBracket` uses. Skips the registration window and the organizer check. */
export const seedTournamentBracket = internalMutation({
  args: { organizationSlug: v.string(), tournamentSlug: v.string() },
  returns: v.object({ gameCount: v.number() }),
  handler: async (ctx, { organizationSlug, tournamentSlug }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    if (await bracketExists(ctx, found.tournament._id)) {
      throw new Error(`The tournament ${JSON.stringify(tournamentSlug)} has a bracket already`);
    }
    const { seeds } = await tournamentTeams(ctx, found.tournament);
    return { gameCount: await replaceBracket(ctx, found.tournament, seeds, []) };
  },
});

/** The confirmed teams split into pools and their pool games, through the writers `tournamentGames.splitPools` and `createPoolGames` use. Skips the registration window and the organizer check. */
export const seedTournamentPools = internalMutation({
  args: { organizationSlug: v.string(), tournamentSlug: v.string(), poolCount: v.number() },
  returns: v.object({ gameCount: v.number() }),
  handler: async (ctx, { organizationSlug, tournamentSlug, poolCount }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament } = found;
    if ((await poolGames(ctx, tournament._id)).length > 0) {
      throw new Error(`The tournament ${JSON.stringify(tournamentSlug)} has pool games already`);
    }
    await assignPools(ctx, await poolSetup(ctx, tournament), poolCount);
    const { pools } = await poolSetup(ctx, tournament);
    return { gameCount: await replacePoolGames(ctx, tournament._id, pools, []) };
  },
});

/** The bracket from the pool finish, through the writer `tournamentGames.createBracketFromPools` uses. Every pool game needs a result. Skips the organizer check. */
export const seedPoolBracket = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    advancePerPool: v.number(),
  },
  returns: v.object({ gameCount: v.number() }),
  handler: async (ctx, { organizationSlug, tournamentSlug, advancePerPool }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament, program } = found;
    if (await bracketExists(ctx, tournament._id)) {
      throw new Error(`The tournament ${JSON.stringify(tournamentSlug)} has a bracket already`);
    }
    const results = await poolResults(ctx, tournament, program.sport);
    if (results.gameCount === 0 || results.withoutResult > 0) {
      throw new Error('Every pool game needs a result first');
    }
    const issue = checkAdvance(results.poolSizes, advancePerPool);
    if (issue) throw new Error(issue.message);
    const { gameCount } = await replaceBracketFromPools(
      ctx,
      tournament,
      results,
      advancePerPool,
      [],
    );
    return { gameCount };
  },
});

/**
 * One pool result through the writer `tournamentGames.enterResult` uses, with its score rules; a tie is allowed in the sports
 * that allow it in pool play. `teams` names the pair, and `score.a` is the first name's, whichever team the game lists first.
 * Skips the organizer check.
 */
export const seedPoolResult = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    teams: v.array(v.string()),
    score: v.optional(scoreValidator),
    forfeitTeamName: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, teams, score, forfeitTeamName }) => {
    assertTestDeployment();
    if ((score === undefined) === (forfeitTeamName === undefined)) {
      throw new Error('Give either a score or a forfeitTeamName');
    }
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament } = found;
    const teamNamed = (name: string) => teamNamedIn(ctx, tournament, name);
    const [first, second] = await Promise.all(teams.map(teamNamed));
    if (teams.length !== 2 || !first || !second) throw new Error('Name the two teams of the game');
    const game = await poolGameOf(ctx, tournament, first, second);
    if (gameHasResult(game)) throw new Error(`${teams.join(' v ')} has a result already`);
    const reversed = game.teamIds[0] !== first._id;
    const setsPerGame = tournament.setsPerGame ?? DEFAULT_SETS_PER_GAME;
    const forfeiting = forfeitTeamName === undefined ? null : await teamNamed(forfeitTeamName);
    if (forfeiting && !game.teamIds.includes(forfeiting._id)) {
      throw new Error(`${JSON.stringify(forfeitTeamName)} is not in ${teams.join(' v ')}`);
    }
    const played: Score = forfeiting
      ? forfeitScore(tournament.sport, setsPerGame, game.teamIds[0] === forfeiting._id ? 0 : 1)
      : reversed
        ? swapSides(score!)
        : score!;
    const issue = checkScore(tournament.sport, setsPerGame, played, {
      allowTie: POOL_PLAY_TIES[tournament.sport],
    });
    if (issue) throw new Error(issue.message);
    const winnerSide = scoreWinnerSide(played);
    const enteredBy = await ctx.db.insert('users', {
      authUserId: `e2e-pool-result-${tournamentSlug}-${game._id}`,
      name: 'E2E result',
      adultConfirmedAt: 1,
    });
    await saveResult(ctx, game, {
      score: played,
      ...(forfeiting && { forfeitTeamId: forfeiting._id }),
      ...(winnerSide !== null && { winnerTeamId: game.teamIds[winnerSide]! }),
      enteredBy,
    });
    return null;
  },
});

/**
 * One team's report on a pool game, as that team's captain sends it through `scoreReports.report`, with its score rules and its
 * replacement of the team's earlier report. `teams` names the pair, and `score.a` is the first name's, whichever team the game
 * lists first. Skips the captain's session.
 */
export const seedScoreReport = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    teams: v.array(v.string()),
    score: scoreValidator,
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, tournamentSlug, teams, score }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament } = found;
    const [first, second] = await Promise.all(
      teams.map((name) => teamNamedIn(ctx, tournament, name)),
    );
    if (teams.length !== 2 || !first || !second) throw new Error('Name the two teams of the game');
    const game = await poolGameOf(ctx, tournament, first, second);
    if (gameIsDecided(game)) throw new Error(`${teams.join(' v ')} has a result already`);
    const played = game.teamIds[0] === first._id ? score : swapSides(score);
    refuseInvalidScore(tournament, tournament.sport, played, tiesAllowedIn(game, tournament.sport));
    const existing = await ctx.db
      .query('scoreReports')
      .withIndex('by_gameId_and_teamId', (q) => q.eq('gameId', game._id).eq('teamId', first._id))
      .unique();
    const row = {
      score: played,
      reportedAt: Math.max(Date.now(), (existing?.reportedAt ?? 0) + 1),
      reportedByUserId: first.captainUserId,
    };
    if (existing) await ctx.db.patch('scoreReports', existing._id, row);
    else await ctx.db.insert('scoreReports', { gameId: game._id, teamId: first._id, ...row });
    return null;
  },
});

async function teamNamedIn(
  ctx: Pick<MutationCtx, 'db'>,
  tournament: Doc<'tournaments'>,
  name: string,
): Promise<Doc<'teams'>> {
  const team = await ctx.db
    .query('teams')
    .withIndex('by_tournamentId_and_sortName', (q) =>
      q.eq('tournamentId', tournament._id).eq('sortName', teamSortName(name)),
    )
    .first();
  if (!team) throw new Error(`No team is named ${JSON.stringify(name)}`);
  return team;
}

async function poolGameOf(
  ctx: Pick<MutationCtx, 'db'>,
  tournament: Doc<'tournaments'>,
  first: Doc<'teams'>,
  second: Doc<'teams'>,
): Promise<Doc<'tournamentGames'>> {
  const game = (await poolGames(ctx, tournament._id)).find(
    (row) => row.teamIds.includes(first._id) && row.teamIds.includes(second._id),
  );
  if (!game) throw new Error(`${first.name} and ${second.name} do not play each other in a pool`);
  return game;
}

function swapSides(score: Score): Score {
  if (score.kind === 'sets') {
    return { kind: 'sets', sets: score.sets.map((set) => ({ a: set.b, b: set.a })) };
  }
  return { kind: score.kind, a: score.b, b: score.a };
}

/** One bracket result through the writer `tournamentGames.enterResult` uses, with its score rules. Skips the organizer check. */
export const seedTournamentResult = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    stage: v.optional(v.union(v.literal('bracket'), v.literal('losers'), v.literal('grandFinal'))),
    round: v.number(),
    slot: v.number(),
    score: v.optional(scoreValidator),
    forfeitSide: v.optional(v.union(v.literal(0), v.literal(1))),
  },
  returns: v.null(),
  handler: async (
    ctx,
    { organizationSlug, tournamentSlug, stage, round, slot, score, forfeitSide },
  ) => {
    assertTestDeployment();
    if ((score === undefined) === (forfeitSide === undefined)) {
      throw new Error('Give either a score or a forfeitSide');
    }
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const { tournament } = found;
    const game = await ctx.db
      .query('tournamentGames')
      .withIndex('by_tournamentId_and_stage_and_round_and_slot', (q) =>
        q
          .eq('tournamentId', tournament._id)
          .eq('stage', stage ?? 'bracket')
          .eq('round', round)
          .eq('slot', slot),
      )
      .unique();
    if (!game) throw new Error(`No game is in round ${round}, slot ${slot}`);
    if (game.teamIds.includes(null)) {
      throw new Error(`The game in round ${round}, slot ${slot} is not ready: a place has no team`);
    }
    if (gameHasResult(game)) {
      throw new Error(`The game in round ${round}, slot ${slot} has a result already`);
    }
    const setsPerGame = tournament.setsPerGame ?? DEFAULT_SETS_PER_GAME;
    const played: Score = score ?? forfeitScore(tournament.sport, setsPerGame, forfeitSide!);
    const issue = checkScore(tournament.sport, setsPerGame, played);
    if (issue) throw new Error(issue.message);
    const winnerSide = scoreWinnerSide(played);
    if (winnerSide === null) throw new Error('The score has no winner');
    const enteredBy = await ctx.db.insert('users', {
      authUserId: `e2e-result-${tournamentSlug}-${round}-${slot}`,
      name: 'E2E result',
      adultConfirmedAt: 1,
    });
    await saveResult(ctx, game, {
      score: played,
      ...(forfeitSide !== undefined && { forfeitTeamId: game.teamIds[forfeitSide]! }),
      winnerTeamId: game.teamIds[winnerSide]!,
      enteredBy,
    });
    return null;
  },
});

/** A team on the tournament's waitlist through the roster writer, skipping the registration window; the tournament must be full. */
export const seedTournamentWaitlistEntry = internalMutation({
  args: {
    organizationSlug: v.string(),
    tournamentSlug: v.string(),
    teamName: v.string(),
    captainEmail: v.string(),
  },
  returns: v.object({ position: v.number() }),
  handler: async (ctx, { organizationSlug, tournamentSlug, teamName, captainEmail }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) throw new Error(`No tournament has the slug ${JSON.stringify(tournamentSlug)}`);
    const captain = await userByEmail(ctx, captainEmail);
    const result = await registerTournamentTeamOrJoinWaitlist(ctx, found.tournament, {
      name: teamName,
      captainUserId: captain._id,
    });
    if (result.status !== 'waitlisted') throw new Error('The tournament is not full');
    return { position: result.position };
  },
});

/** A team on the season's waitlist through the roster writer, skipping the registration window; the season must be full. */
export const seedWaitlistEntry = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasonSlug: v.string(),
    teamName: v.string(),
    captainEmail: v.string(),
  },
  returns: v.object({ position: v.number() }),
  handler: async (ctx, { organizationSlug, leagueSlug, seasonSlug, teamName, captainEmail }) => {
    assertTestDeployment();
    const season = await seasonBySlugs(ctx, organizationSlug, leagueSlug, seasonSlug);
    const captain = await userByEmail(ctx, captainEmail);
    const result = await registerTeamOrJoinWaitlist(ctx, season, {
      name: teamName,
      captainUserId: captain._id,
    });
    if (result.status !== 'waitlisted') throw new Error('The season is not full');
    return { position: result.position };
  },
});

/**
 * A waiting free agent through the roster writer, skipping the registration window. With `placedTeamId`, a placed one: the roster entry
 * is written first, because the writer refuses a waiting free agent any entry but a placement.
 */
export const seedFreeAgent = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasonSlug: v.string(),
    email: v.string(),
    placedTeamId: v.optional(v.id('teams')),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, leagueSlug, seasonSlug, email, placedTeamId }) => {
    assertTestDeployment();
    const season = await seasonBySlugs(ctx, organizationSlug, leagueSlug, seasonSlug);
    const user = await userByEmail(ctx, email);
    if (placedTeamId === undefined) {
      await insertFreeAgent(ctx, season, user._id);
      return null;
    }
    const team = await ctx.db.get('teams', placedTeamId);
    if (team?.seasonId !== season._id) throw new Error('The team is not in this season');
    await insertPlacedFreeAgent(ctx, team, user._id);
    return null;
  },
});

/**
 * Up to `ACCOUNTS_PER_SEED_CALL` waiting free agents, numbered from `from`, each with an account of its own. A test reaches the
 * list's cap with sequential calls. The rows of one call share one registration time and a later call's come after, so the index
 * keeps insertion order.
 */
export const seedWaitingFreeAgents = internalMutation({
  args: {
    organizationSlug: v.string(),
    leagueSlug: v.string(),
    seasonSlug: v.string(),
    from: v.optional(v.number()),
    count: v.number(),
    emailPrefix: v.string(),
  },
  returns: v.null(),
  handler: async (
    ctx,
    { organizationSlug, leagueSlug, seasonSlug, from = 1, count, emailPrefix },
  ) => {
    assertTestDeployment();
    assertSeedRange(from, count);
    const season = await seasonBySlugs(ctx, organizationSlug, leagueSlug, seasonSlug);
    await createAccounts(ctx, { from, count, emailPrefix, namePrefix: 'Free Agent' }, (userId) =>
      insertFreeAgent(ctx, season, userId),
    );
    return null;
  },
});

/** Up to `ACCOUNTS_PER_SEED_CALL` managers, numbered from `from`, so a test can pass the Staff list's 200 rows with sequential calls. */
export const seedStaff = internalMutation({
  args: {
    organizationSlug: v.string(),
    from: v.optional(v.number()),
    count: v.number(),
    emailPrefix: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, from = 1, count, emailPrefix }) => {
    assertTestDeployment();
    assertSeedRange(from, count);
    const organization = await organizationBySlug(ctx, organizationSlug);
    await createAccounts(ctx, { from, count, emailPrefix, namePrefix: 'Staff' }, async (userId) => {
      await insertMembership(ctx, userId, organization._id, 'assigned');
    });
    return null;
  },
});

/** Many pending invites at once. They are admin invites because Undo refuses a manager invite with no league. */
export const seedPendingInvites = internalMutation({
  args: { organizationSlug: v.string(), count: v.number(), emailPrefix: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationSlug, count, emailPrefix }) => {
    assertTestDeployment();
    const organization = await organizationBySlug(ctx, organizationSlug);
    const expiresAt = Date.now() + INVITE_LIFETIME_MS;
    for (let i = 1; i <= count; i++) {
      await insertPendingInvite(ctx, {
        organizationId: organization._id,
        email: `${emailPrefix}-${numbered(i)}@example.test`,
        role: 'admin',
        leagueIds: [],
        tokenHash: await hashInviteToken(generateInviteToken()),
        expiresAt,
      });
    }
    return null;
  },
});

const numbered = (i: number) => String(i).padStart(3, '0');

function assertSeedRange(from: number, count: number): void {
  if (!Number.isInteger(from) || from < 1) throw new Error('from must be a positive integer');
  if (!Number.isInteger(count) || count < 1) throw new Error('count must be a positive integer');
  if (count > ACCOUNTS_PER_SEED_CALL) {
    throw new Error(`A seed makes at most ${ACCOUNTS_PER_SEED_CALL} accounts per call`);
  }
}

async function createAccounts(
  ctx: MutationCtx,
  {
    from,
    count,
    emailPrefix,
    namePrefix,
  }: { from: number; count: number; emailPrefix: string; namePrefix: string },
  each: (userId: Id<'users'>) => Promise<unknown>,
): Promise<void> {
  for (let i = from; i < from + count; i++) {
    const name = `${namePrefix} ${numbered(i)}`;
    await each(
      await createAccount(ctx, { name, email: `${emailPrefix}-${numbered(i)}@example.test` }),
    );
  }
}

/**
 * An account with no credential, for a person a test never signs in as: it stores no password, so
 * no password goes around `hashPassword`. The adapter runs no trigger, so the `users` row is written here.
 */
async function createAccount(
  ctx: MutationCtx,
  { name, email }: { name: string; email: string },
): Promise<Id<'users'>> {
  const now = Date.now();
  // The component's generated return types are `any`.
  const account = (await ctx.runMutation(components.betterAuth.adapter.create, {
    input: {
      model: 'user',
      data: {
        name,
        email: email.toLowerCase(),
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
      },
    },
  })) as { _id: string };
  return await ctx.db.insert('users', { authUserId: account._id, name, adultConfirmedAt: now });
}

const batchSeasonValidator = v.object({ leagueSlug: v.string(), ...seasonSeedValidator.fields });

const batchTeamValidator = v.object({
  leagueSlug: v.string(),
  seasonSlug: v.string(),
  name: v.string(),
  captainEmail: v.string(),
  playerEmails: v.optional(v.array(v.string())),
  invites: v.optional(
    v.array(v.object({ email: v.string(), expiresAt: v.number(), token: v.optional(v.string()) })),
  ),
  minors: v.optional(v.array(v.object({ guardianEmail: v.string(), minorName: v.string() }))),
});

const batchRowsFields = {
  tenant: v.optional(tenantValidator),
  organizationSlug: v.optional(v.string()),
  accounts: v.optional(v.array(v.object({ name: v.string(), email: v.string() }))),
  memberships: v.optional(
    v.array(
      v.object({
        email: v.string(),
        role: roleValidator,
        leagueSlugs: v.optional(v.array(v.string())),
      }),
    ),
  ),
  seasons: v.optional(v.array(batchSeasonValidator)),
  teams: v.optional(v.array(batchTeamValidator)),
  waitlist: v.optional(
    v.array(
      v.object({
        leagueSlug: v.string(),
        seasonSlug: v.string(),
        teamName: v.string(),
        captainEmail: v.string(),
      }),
    ),
  ),
  freeAgents: v.optional(
    v.array(v.object({ leagueSlug: v.string(), seasonSlug: v.string(), email: v.string() })),
  ),
};

function batchOrganizationSlug({
  tenant,
  organizationSlug,
}: {
  tenant?: { organization: { slug: string } } | undefined;
  organizationSlug?: string | undefined;
}): string {
  const slug = tenant?.organization.slug ?? organizationSlug;
  if (slug === undefined || (tenant !== undefined && organizationSlug !== undefined)) {
    throw new Error('A batch names exactly one of tenant and organizationSlug');
  }
  return slug;
}

const batchResultValidator = v.object({ slug: v.string(), teamIds: v.array(v.id('teams')) });

// `users` sign up through Better Auth's own sign-up, so each password gets a real hash;
// `accounts` store none.
export const seedBatch = internalAction({
  args: { ...batchRowsFields, users: v.optional(v.array(seedUserValidator)) },
  returns: batchResultValidator,
  handler: async (ctx, { users = [], ...rows }): Promise<Infer<typeof batchResultValidator>> => {
    assertTestDeployment();
    batchOrganizationSlug(rows);
    const auth = createAuth(ctx);
    for (const user of users) await signUpVerified(ctx, auth, user);
    return await ctx.runMutation(internal.testing.seedBatchRows, rows);
  },
});

/** Teams come before the waitlist, so a waitlist entry can join the season they fill. */
export const seedBatchRows = internalMutation({
  args: batchRowsFields,
  returns: batchResultValidator,
  handler: async (ctx, rows) => {
    assertTestDeployment();
    const slug = batchOrganizationSlug(rows);
    if (rows.tenant) {
      await insertTenant(ctx, { ...rows.tenant, leagues: rows.tenant.leagues.map(withDivision) });
    }
    const organization = await organizationBySlug(ctx, slug);
    for (const account of rows.accounts ?? []) await createAccount(ctx, account);
    for (const { email, role, leagueSlugs = [] } of rows.memberships ?? []) {
      const user = await userByEmail(ctx, email);
      await assertNoMembership(ctx, user, organization);
      const leagueIds = [];
      for (const leagueSlug of leagueSlugs) {
        leagueIds.push((await leagueBySlug(ctx, organization, leagueSlug))._id);
      }
      await insertMembership(ctx, user._id, organization._id, role, { leagueIds });
    }
    for (const { leagueSlug, status, ...season } of rows.seasons ?? []) {
      const league = await leagueBySlug(ctx, organization, leagueSlug);
      await insertSeason(ctx, league, seasonToInsert(league, season, status), status);
    }
    const teamIds = [];
    for (const team of rows.teams ?? []) {
      const season = await seasonBySlugs(ctx, slug, team.leagueSlug, team.seasonSlug);
      const captain = await userByEmail(ctx, team.captainEmail);
      const teamId = await insertTeamWithCaptain(ctx, season, {
        name: team.name,
        captainUserId: captain._id,
      });
      teamIds.push(teamId);
      for (const email of team.playerEmails ?? []) {
        const player = await userByEmail(ctx, email);
        await addRosterEntry(ctx, await teamById(ctx, teamId), {
          userId: player._id,
          source: 'invite',
          addedByUserId: captain._id,
        });
      }
      for (const { email, expiresAt, token } of team.invites ?? []) {
        await insertTeamInvite(ctx, await teamById(ctx, teamId), {
          email: normaliseInviteEmail(email),
          tokenHash: await hashInviteToken(token ?? generateInviteToken()),
          expiresAt,
          invitedByUserId: captain._id,
        });
      }
      for (const { guardianEmail, minorName } of team.minors ?? []) {
        const guardian = await userByEmail(ctx, guardianEmail);
        await addMinorEntry(ctx, await teamById(ctx, teamId), {
          guardianUserId: guardian._id,
          minorName,
          source: 'invite',
          addedByUserId: captain._id,
        });
      }
    }
    for (const entry of rows.waitlist ?? []) {
      const season = await seasonBySlugs(ctx, slug, entry.leagueSlug, entry.seasonSlug);
      const captain = await userByEmail(ctx, entry.captainEmail);
      const result = await registerTeamOrJoinWaitlist(ctx, season, {
        name: entry.teamName,
        captainUserId: captain._id,
      });
      if (result.status !== 'waitlisted') throw new Error('The season is not full');
    }
    for (const { leagueSlug, seasonSlug, email } of rows.freeAgents ?? []) {
      const season = await seasonBySlugs(ctx, slug, leagueSlug, seasonSlug);
      await insertFreeAgent(ctx, season, (await userByEmail(ctx, email))._id);
    }
    return { slug, teamIds };
  },
});

// The roster writers read the team's counters from the document they are given.
async function teamById(ctx: Pick<MutationCtx, 'db'>, teamId: Id<'teams'>): Promise<Doc<'teams'>> {
  const team = await ctx.db.get('teams', teamId);
  if (!team) throw new Error('No team has this id');
  return team;
}

async function leagueBySlug(
  ctx: Pick<MutationCtx, 'db'>,
  organization: Doc<'organizations'>,
  slug: string,
): Promise<Doc<'leagues'>> {
  const league = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_slug', (q) =>
      q.eq('organizationId', organization._id).eq('slug', slug),
    )
    .unique();
  if (!league) throw new Error(`No league has the slug ${JSON.stringify(slug)}`);
  return league;
}

export const addToTeam = internalMutation({
  args: { teamId: v.id('teams'), email: v.string() },
  returns: v.null(),
  handler: async (ctx, { teamId, email }) => {
    assertTestDeployment();
    const team = await ctx.db.get('teams', teamId);
    if (!team) throw new Error('No team has this id');
    const user = await userByEmail(ctx, email);
    await addRosterEntry(ctx, team, {
      userId: user._id,
      source: 'invite',
      addedByUserId: team.captainUserId,
    });
    return null;
  },
});

/** A minor's entry under the guardian, as an accepted invite writes it. */
export const addMinorToTeam = internalMutation({
  args: { teamId: v.id('teams'), guardianEmail: v.string(), minorName: v.string() },
  returns: v.null(),
  handler: async (ctx, { teamId, guardianEmail, minorName }) => {
    assertTestDeployment();
    const team = await ctx.db.get('teams', teamId);
    if (!team) throw new Error('No team has this id');
    const guardian = await userByEmail(ctx, guardianEmail);
    await addMinorEntry(ctx, team, {
      guardianUserId: guardian._id,
      minorName,
      source: 'invite',
      addedByUserId: team.captainUserId,
    });
    return null;
  },
});

/** A pending invite that `token` opens, or that no token opens without one; `expiresAt` in the past makes an expired one. */
export const addTeamInvite = internalMutation({
  args: {
    teamId: v.id('teams'),
    email: v.string(),
    expiresAt: v.number(),
    token: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { teamId, email, expiresAt, token }) => {
    assertTestDeployment();
    const team = await ctx.db.get('teams', teamId);
    if (!team) throw new Error('No team has this id');
    await insertTeamInvite(ctx, team, {
      email: normaliseInviteEmail(email),
      tokenHash: await hashInviteToken(token ?? generateInviteToken()),
      expiresAt,
      invitedByUserId: team.captainUserId,
    });
    return null;
  },
});

export const removeFromTeam = internalMutation({
  args: { teamId: v.id('teams'), email: v.string() },
  returns: v.null(),
  handler: async (ctx, { teamId, email }) => {
    assertTestDeployment();
    const team = await ctx.db.get('teams', teamId);
    if (!team) throw new Error('No team has this id');
    const user = await userByEmail(ctx, email);
    const entries = await ctx.db
      .query('rosterEntries')
      .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
      .take(200);
    const entry = entries.find((row) => row.userId === user._id && !isMinorEntry(row));
    if (!entry) throw new Error('This user has no rostered entry on the team');
    await removeRosterEntry(ctx, entry, team.captainUserId);
    return null;
  },
});

async function organizationBySlug(
  ctx: Pick<QueryCtx, 'db'>,
  slug: string,
): Promise<Doc<'organizations'>> {
  const organization = await ctx.db
    .query('organizations')
    .withIndex('by_slug', (q) => q.eq('slug', slug))
    .unique();
  if (!organization) throw new Error(`No organization has the slug ${JSON.stringify(slug)}`);
  return organization;
}

async function seasonBySlugs(
  ctx: Pick<MutationCtx, 'db'>,
  organizationSlug: string,
  leagueSlug: string,
  seasonSlug: string,
): Promise<Doc<'seasons'>> {
  const organization = await organizationBySlug(ctx, organizationSlug);
  const league = await ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_slug', (q) =>
      q.eq('organizationId', organization._id).eq('slug', leagueSlug),
    )
    .unique();
  const season = league
    ? await ctx.db
        .query('seasons')
        .withIndex('by_leagueId_and_slug', (q) =>
          q.eq('leagueId', league._id).eq('slug', seasonSlug),
        )
        .unique()
    : null;
  if (!season) throw new Error(`No season has the slug ${JSON.stringify(seasonSlug)}`);
  return season;
}

async function campSessionByName(
  ctx: Pick<MutationCtx, 'db'>,
  organizationSlug: string,
  campSlug: string,
  sessionName: string,
): Promise<Doc<'campSessions'>> {
  const organization = await organizationBySlug(ctx, organizationSlug);
  const found = await findCampBySlugs(ctx, organization, campSlug);
  if (!found) throw new Error(`No camp has the web address ${JSON.stringify(campSlug)}`);
  const session = (
    await ctx.db
      .query('campSessions')
      .withIndex('by_campId_and_startDate', (q) => q.eq('campId', found.camp._id))
      .take(CAMP_SESSIONS_LIMIT)
  ).find((row) => row.name === sessionName);
  if (!session) throw new Error(`No session is named ${JSON.stringify(sessionName)}`);
  return session;
}

async function userByEmail(ctx: MutationCtx, email: string): Promise<Doc<'users'>> {
  // Better Auth stores emails in lower case. The component's generated return types are `any`.
  const authUser = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: 'user',
    where: [{ field: 'email', value: email.toLowerCase() }],
  })) as { _id: string } | null;
  const user = authUser
    ? await ctx.db
        .query('users')
        .withIndex('by_authUserId', (q) => q.eq('authUserId', authUser._id))
        .unique()
    : null;
  if (!user) throw new Error(`No account has the email ${JSON.stringify(email)}`);
  return user;
}

async function assertNoMembership(
  ctx: Pick<MutationCtx, 'db'>,
  user: Doc<'users'>,
  organization: Doc<'organizations'>,
): Promise<void> {
  const existing = await ctx.db
    .query('memberships')
    .withIndex('by_userId_and_organizationId', (q) =>
      q.eq('userId', user._id).eq('organizationId', organization._id),
    )
    .unique();
  if (existing) throw new Error('This user already has a membership in the organization');
}

export const addInvite = internalMutation({
  args: {
    organizationSlug: v.string(),
    email: v.string(),
    role: roleValidator,
    leagueNames: v.optional(v.array(v.string())),
    tournamentNames: v.optional(v.array(v.string())),
    campNames: v.optional(v.array(v.string())),
    trainingNames: v.optional(v.array(v.string())),
    expiresAt: v.number(),
    token: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (
    ctx,
    {
      organizationSlug,
      email,
      role,
      leagueNames = [],
      tournamentNames = [],
      campNames = [],
      trainingNames = [],
      expiresAt,
      token,
    },
  ) => {
    assertTestDeployment();
    const organization = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', organizationSlug))
      .unique();
    if (!organization) {
      throw new Error(`No organization has the slug ${JSON.stringify(organizationSlug)}`);
    }
    const leagueIds = [];
    for (const name of leagueNames) {
      const league = await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization._id).eq('name', name),
        )
        .first();
      if (!league) throw new Error(`No league named ${JSON.stringify(name)}`);
      leagueIds.push(league._id);
    }
    const programIds = [];
    for (const [type, names] of [
      ['tournament', tournamentNames],
      ['camp', campNames],
      ['training', trainingNames],
    ] as const) {
      for (const name of names) {
        const program = (
          await ctx.db
            .query('programs')
            .withIndex('by_organizationId_and_type_and_status_and_sortName', (q) =>
              q.eq('organizationId', organization._id).eq('type', type),
            )
            .collect()
        ).find((row) => row.name === name);
        if (!program) throw new Error(`No ${type} named ${JSON.stringify(name)}`);
        programIds.push(program._id);
      }
    }
    await insertPendingInvite(ctx, {
      organizationId: organization._id,
      email: normaliseInviteEmail(email),
      role,
      leagueIds,
      ...(programIds.length > 0 && { programIds }),
      tokenHash: await hashInviteToken(token ?? generateInviteToken()),
      expiresAt,
    });
    return null;
  },
});

export const accountByEmail = internalQuery({
  args: { email: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      name: v.string(),
      adultConfirmedAt: v.number(),
      sessions: v.number(),
      emailVerified: v.boolean(),
    }),
  ),
  handler: async (ctx, { email }) => {
    assertTestDeployment();
    // Better Auth stores emails in lower case. The component's generated return types are `any`.
    const authUser = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'user',
      where: [{ field: 'email', value: email.toLowerCase() }],
    })) as { _id: string; emailVerified: boolean } | null;
    if (!authUser) return null;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUser._id))
      .unique();
    if (!user) return null;
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'session',
      where: [{ field: 'userId', value: authUser._id }],
      paginationOpts: { numItems: 100, cursor: null },
    })) as { page: unknown[] };
    return {
      name: user.name,
      adultConfirmedAt: user.adultConfirmedAt,
      sessions: page.length,
      emailVerified: authUser.emailVerified,
    };
  },
});
