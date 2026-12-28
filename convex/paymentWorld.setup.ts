/// <reference types="vite/client" />
import Stripe from 'stripe';
import { ConvexError } from 'convex/values';
import { vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import type { ParentDoc } from './lib/parent';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
  registerTeamOrJoinWaitlist,
  registerTournamentTeamOrJoinWaitlist,
  type NewTeam,
} from './lib/rosterWrites';
import { feesOf, type CopiedFees } from './lib/priceWrites';
import { deleteUserRecord } from './lib/users';
import { replaceBracket } from './lib/tournamentBracket';
import { replacePoolGames } from './lib/tournamentPools';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import {
  emailOf,
  OPEN_NOW,
  TOURNAMENT_SLUGS,
  tournamentWorld,
  type Person,
  type TournamentWorld,
} from './tournamentWorld.setup';

export const NOW = OPEN_NOW;
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export const SITE_URL = 'https://omni.example.test';
export const ACCOUNT = 'acct_org_a';
export const OTHER_ACCOUNT = 'acct_org_b';
export const CONNECT_SECRET = 'connect-signing-secret';
export const PLATFORM_SECRET = 'platform-signing-secret';

/** The environment of a test deployment, where the fake gateway answers. */
export function stubPaymentEnv(): void {
  vi.stubEnv('IS_TEST', 'true');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('STRIPE_SECRET_KEY', undefined);
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
  vi.stubEnv('STRIPE_CONNECT_WEBHOOK_SECRET', CONNECT_SECRET);
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', PLATFORM_SECRET);
}

/** What a team plays in. */
export const PARENTS = ['season', 'tournament'] as const;

export interface PaymentWorldOptions {
  /** What Sand Sharks plays in and pays. */
  parent?: (typeof PARENTS)[number];
  /** `null` for no team price. */
  teamPriceCents?: number | null;
  playerPriceCents?: number;
  feeShownToPayer?: boolean;
  /** The floor the season or tournament copied when it was published. */
  feeFloorCents?: number;
  minimumRosterSize?: number;
  rostered?: number;
}

type ParentPatch = Partial<
  Pick<
    Doc<'seasons'>,
    'teamPriceCents' | 'playerPriceCents' | 'minimumRosterSize' | 'startDate' | keyof CopiedFees
  >
>;

/** Gives the organization a Stripe account, active unless `status` says otherwise, so it takes payments and can publish. */
export async function connectAccount(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  stripeAccountId = ACCOUNT,
  status: ConnectedAccountStatus = 'active',
): Promise<void> {
  await ctx.db.insert('connectedAccounts', {
    organizationId,
    stripeAccountId,
    contactEmail: 'admin@example.test',
    status,
    requirementsDue: [],
    linkAttempts: 1,
    checkFailed: false,
    updatedAt: Date.now(),
  });
}

export async function connectAccounts(
  ctx: MutationCtx,
  { a, b }: Pick<TournamentWorld, 'a' | 'b'>,
): Promise<void> {
  await connectAccount(ctx, a);
  await connectAccount(ctx, b, OTHER_ACCOUNT);
}

/** Reads and changes every world with payments shares, whoever pays for what. */
export function paymentRecords({ t, a }: Pick<TournamentWorld, 't' | 'a'>) {
  const payments = () => t.run((ctx) => ctx.db.query('payments').collect());
  return {
    payments,
    onlyPayment: async (): Promise<Doc<'payments'>> => {
      const rows = await payments();
      if (rows.length !== 1) throw new Error(`Expected one payment, found ${rows.length}`);
      return rows[0];
    },
    /** `status` and whether the row names a roster entry, sorted. */
    places: (paymentId?: Id<'payments'>) =>
      t.run(async (ctx) =>
        (await ctx.db.query('feeAssessments').collect())
          .filter((row) => paymentId === undefined || row.paymentId === paymentId)
          .map((row) => `${row.rosterEntryId === undefined ? 'slot' : 'entry'} ${row.status}`)
          .sort(),
      ),
    /** What the organizations owe that no payment carries, in the order it was billed. */
    billed: () =>
      t.run(async (ctx) => ({
        fees: await ctx.db.query('billedFees').collect(),
        groups: await ctx.db.query('billedFeeGroups').collect(),
      })),
    calls: () => t.query(internal.testing.readStripeCalls),
    setAccountStatus: (status: ConnectedAccountStatus) =>
      t.run(async (ctx) => {
        const row = await ctx.db
          .query('connectedAccounts')
          .withIndex('by_organizationId', (q) => q.eq('organizationId', a))
          .unique();
        await ctx.db.patch('connectedAccounts', row!._id, { status });
      }),
    patchPayment: (paymentId: Id<'payments'>, fields: Partial<Doc<'payments'>>) =>
      t.run((ctx) => ctx.db.patch('payments', paymentId, fields)),
  };
}

/** Sand Sharks, of `captain`, in a priced season or tournament of organization A, whose Stripe account is active. */
export async function paymentWorld({
  parent = 'season',
  teamPriceCents = 40_000,
  playerPriceCents,
  feeShownToPayer = false,
  feeFloorCents = TEST_FEE_SETTINGS.floorCents,
  minimumRosterSize,
  rostered = 1,
}: PaymentWorldOptions = {}) {
  const world = await tournamentWorld();
  const { t, as, season, gulf, captain } = world;
  const patchParent = (ctx: MutationCtx, fields: ParentPatch) =>
    parent === 'season'
      ? ctx.db.patch('seasons', season, fields)
      : ctx.db.patch('tournaments', gulf, fields);
  const getParent = async (ctx: Pick<QueryCtx, 'db'>): Promise<ParentDoc> =>
    (await (parent === 'season'
      ? ctx.db.get('seasons', season)
      : ctx.db.get('tournaments', gulf)))!;
  const insertTeam = async (ctx: MutationCtx, team: NewTeam) =>
    parent === 'season'
      ? insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', season))!, team)
      : insertTournamentTeamWithCaptain(ctx, (await ctx.db.get('tournaments', gulf))!, team);
  const teamId = await t.run(async (ctx) => {
    await patchParent(ctx, {
      teamPriceCents: teamPriceCents ?? undefined,
      playerPriceCents,
      ...(minimumRosterSize !== undefined && { minimumRosterSize }),
      ...feesOf({
        ...TEST_FEE_SETTINGS,
        floorCents: feeFloorCents,
        shownToPayer: feeShownToPayer,
      }),
    });
    await connectAccounts(ctx, world);
    const id = await insertTeam(ctx, { name: 'Sand Sharks', captainUserId: captain.userId });
    for (let player = 1; player < rostered; player++) {
      const userId = await ctx.db.insert('users', {
        authUserId: `auth-player-${player}`,
        name: `Player ${player}`,
        adultConfirmedAt: 1,
      });
      await addRosterEntry(ctx, (await ctx.db.get('teams', id))!, {
        userId,
        source: 'invite',
        addedByUserId: userId,
      });
    }
    return id;
  });

  const target = { kind: 'team' as const, teamId };
  return {
    ...world,
    ...paymentRecords(world),
    parent,
    teamId,
    /** What names the season or tournament on every payment and fee row. */
    parentFields: parent === 'season' ? { seasonId: season } : { tournamentId: gulf },
    parentName: parent === 'season' ? 'Summer 2030' : 'Gulf Coast Beach Open',
    getParent,
    getFirstGameAt: () =>
      t.run(async (ctx) => (await ctx.db.get('tournaments', gulf))!.firstGameAt),
    /** Runs what Sand Sharks plays in, and nothing else. */
    organizer: parent === 'season' ? world.leagueOrganizer : world.assignedOrganizer,
    patchParent: (fields: ParentPatch) => t.run((ctx) => patchParent(ctx, fields)),
    start: (who: Pick<Person, 'authUserId' | 'name'> = captain) =>
      as(who).action(api.payments.start, target),
    teamPayment: (who: Pick<Person, 'authUserId' | 'name'> = captain) =>
      as(who).query(api.payments.teamPayment, { teamId }),
    startPlayer: (who: Pick<Person, 'authUserId' | 'name'>, rosterEntryId: Id<'rosterEntries'>) =>
      as(who).action(api.payments.start, { kind: 'player', rosterEntryId }),
    playerPayments: (who: Pick<Person, 'authUserId' | 'name'>) =>
      as(who).query(api.payments.playerPayments, { teamId }),
    /** Another team in what Sand Sharks plays in. */
    addTeam: (who: Pick<Person, 'userId'>, name: string): Promise<Id<'teams'>> =>
      t.run((ctx) => insertTeam(ctx, { name, captainUserId: who.userId })),
    /** The tournament's pool games or bracket, of Sand Sharks against itself, in place of the ones it has. */
    makeGames: (stage: 'pool' | 'bracket') =>
      t.run(async (ctx) => {
        const tournament = (await ctx.db.get('tournaments', gulf))!;
        const team = (await ctx.db.get('teams', teamId))!;
        const games = await ctx.db.query('tournamentGames').collect();
        if (stage === 'pool')
          await replacePoolGames(ctx, gulf, new Map([['A', [team, team]]]), games);
        else await replaceBracket(ctx, tournament, [team, team], games);
      }),
    /** Adds the person, or a minor under them, to the team. */
    join: (who: Pick<Person, 'userId'>, minorName?: string) =>
      t.run(async (ctx) => {
        const team = (await ctx.db.get('teams', teamId))!;
        const added = { source: 'invite', addedByUserId: who.userId } as const;
        return minorName === undefined
          ? addRosterEntry(ctx, team, { ...added, userId: who.userId })
          : addMinorEntry(ctx, team, { ...added, guardianUserId: who.userId, minorName });
      }),
    entryOf: (who: Pick<Person, 'userId'>) =>
      t.run(async (ctx) => {
        const entries = await ctx.db.query('rosterEntries').collect();
        return entries.find((row) => row.userId === who.userId && row.teamId === teamId)!._id;
      }),
  };
}

export type PaymentWorld = Awaited<ReturnType<typeof paymentWorld>>;

/** What every world with payments offers, whoever pays for what. */
export type PaymentRecords = Pick<TournamentWorld, 't' | 'a'> & ReturnType<typeof paymentRecords>;

export const SEASON_SLUGS = {
  orgSlug: 'org-a',
  leagueSlug: 'coed-4s',
  seasonSlug: 'summer-2030',
};

export const registrationRoute = (
  caller: Pick<PaymentWorld['t'], 'query'>,
  { parent }: PaymentWorld,
) =>
  parent === 'season'
    ? caller.query(api.seasons.getForRegistration, SEASON_SLUGS)
    : caller.query(api.tournaments.getForRegistration, TOURNAMENT_SLUGS);

export async function inviteTo({ t, teamId, captain }: PaymentWorld, who: Person): Promise<string> {
  const token = generateInviteToken();
  const tokenHash = await hashInviteToken(token);
  await t.run(async (ctx) => {
    await insertTeamInvite(ctx, (await ctx.db.get('teams', teamId))!, {
      email: emailOf(who.name),
      tokenHash,
      expiresAt: NOW + DAY,
      invitedByUserId: captain.userId,
    });
  });
  return token;
}

export const accept = (
  { as }: PaymentWorld,
  who: Person,
  token: string,
  choices: { joinSelf?: boolean; minorName?: string } = {},
) => as(who).mutation(api.teamInvites.accept, { token, ...choices });

export const addMinor = ({ as, teamId }: PaymentWorld, who: Person, minorName = 'Leo Ray') =>
  as(who).mutation(api.rosterEntries.addMinor, { teamId, minorName });

/** Only a season has free agents. */
export const freeAgentOf = ({ t, season }: PaymentWorld, who: Person): Promise<Id<'freeAgents'>> =>
  t.run(
    async (ctx) =>
      (await insertFreeAgent(ctx, (await ctx.db.get('seasons', season))!, who.userId))._id,
  );

/** Presses Pay as the free agent, or as someone else. */
export const startFreeAgent = (
  { as }: PaymentWorld,
  who: Person,
  freeAgentId: Id<'freeAgents'>,
): Promise<{ url: string }> =>
  as(who).action(api.payments.start, { kind: 'free_agent', freeAgentId });

/** A waiting free agent whose player price is paid. */
export async function paidFreeAgent(world: PaymentWorld, who: Person) {
  const freeAgentId = await freeAgentOf(world, who);
  await startFreeAgent(world, who, freeAgentId);
  const pending = (await world.payments()).at(-1)!;
  const session = { payment_intent: `pi_${who.name}` };
  await deliver(world, checkoutEvent(pending, 'completed', { session }));
  const payment = (await world.payments()).find(({ _id }) => _id === pending._id)!;
  return { freeAgentId, payment };
}

export const place = (
  { as, teamId, admin }: PaymentWorld,
  freeAgentId: Id<'freeAgents'>,
  who: Person = admin,
  onTeamId = teamId,
) => as(who).mutation(api.freeAgents.place, { freeAgentId, teamId: onTeamId });

/** What Home shows of the free agent's player price. */
export const homePayment = async ({ as }: PaymentWorld, who: Person) =>
  (await as(who).query(api.freeAgents.listMine, {}))[0]?.payment;

export const organizerRows = async ({ as, leagueOrganizer }: PaymentWorld) =>
  (await as(leagueOrganizer).query(api.freeAgents.listForOrganizer, SEASON_SLUGS))!.rows;

/** What the season page shows of the first waiting free agent's. */
export const organizerPayment = async (world: PaymentWorld) =>
  (await organizerRows(world))[0]?.payment;

export const assessments = ({ t }: PaymentWorld) =>
  t.run((ctx) => ctx.db.query('feeAssessments').collect());

/** The places of a team that are paid for and that nobody has taken. */
export const freePlaces = async (world: PaymentWorld, teamId = world.teamId) =>
  (await assessments(world)).filter(
    (row) => row.teamId === teamId && row.rosterEntryId === undefined,
  ).length;

export const rosteredEntry = ({ t }: PaymentWorld, who: Person) =>
  t.run(async (ctx) => {
    const entries = await ctx.db.query('rosterEntries').collect();
    return entries.find((row) => row.userId === who.userId && row.status === 'rostered')!;
  });

export const removeFromTeam = async (world: PaymentWorld, who: Person) => {
  const entry = await rosteredEntry(world, who);
  await world
    .as(world.leagueOrganizer)
    .mutation(api.rosterEntries.remove, { rosterEntryId: entry._id });
  return entry;
};

export const deleteAccount = ({ t }: Pick<PaymentWorld, 't'>, who: Person) =>
  t.run((ctx) => deleteUserRecord(ctx, who.authUserId));

/** Every row that joining, adding, registering, placing, promoting, or marking paid offline writes. */
export const written = ({ t }: PaymentWorld) =>
  t.run(async (ctx) => ({
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    teamInvites: await ctx.db.query('teamInvites').collect(),
    freeAgents: await ctx.db.query('freeAgents').collect(),
    waitlistEntries: await ctx.db.query('waitlistEntries').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    tournaments: await ctx.db.query('tournaments').collect(),
    billedFees: await ctx.db.query('billedFees').collect(),
    billedFeeGroups: await ctx.db.query('billedFeeGroups').collect(),
    payments: await ctx.db.query('payments').collect(),
    offlinePayments: await ctx.db.query('offlinePayments').collect(),
    feeAssessments: await ctx.db.query('feeAssessments').collect(),
  }));

/** What the server tells the caller: a refusal's data, or any other error as it is. */
export async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? failure.data : failure;
}

/** Registers a team in what Sand Sharks plays in. */
export const registerTeam = ({ as, parent }: PaymentWorld, who: Person, name = 'Net Results') =>
  parent === 'season'
    ? as(who).mutation(api.teams.register, { ...SEASON_SLUGS, name })
    : as(who).mutation(api.teams.registerForTournamentOrWaitlist, { ...TOURNAMENT_SLUGS, name });

export const promoteTeam = (
  { as, admin, parent }: PaymentWorld,
  waitlistEntryId: Id<'waitlistEntries'>,
  who: Person = admin,
) =>
  parent === 'season'
    ? as(who).mutation(api.waitlist.promote, { waitlistEntryId })
    : as(who).mutation(api.waitlist.promoteForTournament, { waitlistEntryId });

export const setMaxTeams = ({ t, season, gulf, parent }: PaymentWorld, maximum: number) =>
  t.run((ctx) =>
    parent === 'season'
      ? ctx.db.patch('seasons', season, { maxTeams: maximum })
      : ctx.db.patch('tournaments', gulf, { maximumTeams: maximum }),
  );

/** The rival's team waits for a place, and there is then room for up to `maximum` teams. */
export async function waitingWithRoom(
  world: PaymentWorld,
  { name = 'Net Results', maximum = 2 }: { name?: string; maximum?: number } = {},
): Promise<Id<'waitlistEntries'>> {
  await setMaxTeams(world, 1);
  const entryId = await world.t.run(async (ctx) => {
    const team = { name, captainUserId: world.rival.userId };
    if (world.parent === 'season') {
      await registerTeamOrJoinWaitlist(ctx, (await ctx.db.get('seasons', world.season))!, team);
    } else {
      const tournament = (await ctx.db.get('tournaments', world.gulf))!;
      await registerTournamentTeamOrJoinWaitlist(ctx, tournament, team);
    }
    return (await ctx.db.query('waitlistEntries').unique())!._id;
  });
  await setMaxTeams(world, maximum);
  return entryId;
}

export const removeAccount = ({ t, a }: Pick<PaymentWorld, 't' | 'a'>) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query('connectedAccounts')
      .withIndex('by_organizationId', (q) => q.eq('organizationId', a))
      .unique();
    await ctx.db.delete('connectedAccounts', row!._id);
  });

let sequence = 0;

type SessionEvent = 'completed' | 'async_payment_succeeded' | 'async_payment_failed' | 'expired';

interface CheckoutEventOptions {
  id?: string;
  account?: string;
  /** Replaces fields of the payment's own session. */
  session?: Record<string, unknown>;
}

/** A signed event about the payment's Checkout Session, as Stripe would send it. */
export function checkoutEvent(
  payment: Doc<'payments'>,
  type: SessionEvent,
  { id, account = payment.stripeAccountId, session = {} }: CheckoutEventOptions = {},
) {
  sequence += 1;
  return {
    id: id ?? `evt_checkout_${sequence}`,
    object: 'event',
    livemode: false,
    type: `checkout.session.${type}`,
    account,
    data: {
      object: {
        id: payment.checkoutSessionId,
        object: 'checkout.session',
        status: type === 'expired' ? 'expired' : 'complete',
        payment_status: type === 'completed' ? 'paid' : 'unpaid',
        amount_total: payment.amount,
        currency: payment.currency,
        payment_intent: 'pi_1',
        metadata: { paymentId: payment._id, organizationId: payment.organizationId },
        ...session,
      },
    },
  };
}

interface AdjustmentEventOptions {
  id?: string;
  account?: string;
  /** The event's own `created`, in seconds. */
  created?: number;
}

function adjustmentEvent(
  payment: Doc<'payments'>,
  type: string,
  object: object,
  { id, account = payment.stripeAccountId, created = NOW / 1000 }: AdjustmentEventOptions,
) {
  sequence += 1;
  return {
    id: id ?? `evt_adjustment_${sequence}`,
    object: 'event',
    livemode: false,
    type,
    account,
    created,
    data: { object },
  };
}

export type ChargeFields = Partial<
  Pick<Stripe.Charge, 'amount' | 'amount_refunded' | 'currency' | 'payment_intent'>
>;

/** A `charge.refunded` about the payment's own charge; `amount_refunded` is the total so far. */
export function refundEvent(
  payment: Doc<'payments'>,
  charge: ChargeFields,
  options: AdjustmentEventOptions = {},
) {
  const { amount, currency, paymentIntentId = null } = payment;
  const object = {
    id: 'ch_1',
    object: 'charge',
    amount,
    amount_refunded: amount,
    currency,
    payment_intent: paymentIntentId,
    ...charge,
  } satisfies Partial<Stripe.Charge>;
  return adjustmentEvent(payment, 'charge.refunded', object, options);
}

export type DisputeFields = Partial<
  Pick<Stripe.Dispute, 'id' | 'amount' | 'currency' | 'payment_intent' | 'status'>
> & { due_by?: number | null };

export function disputeEvent(
  payment: Doc<'payments'>,
  type: 'created' | 'updated' | 'closed',
  { due_by = null, ...dispute }: DisputeFields = {},
  options: AdjustmentEventOptions = {},
) {
  const { amount, currency, paymentIntentId = null } = payment;
  const object = {
    id: 'du_1',
    object: 'dispute',
    amount,
    charge: 'ch_1',
    currency,
    payment_intent: paymentIntentId,
    status: 'needs_response',
    ...dispute,
  } satisfies Partial<Stripe.Dispute>;
  return adjustmentEvent(
    payment,
    `charge.dispute.${type}`,
    { ...object, evidence_details: { due_by, has_evidence: false } },
    options,
  );
}

const ROUTES = {
  connect: { path: '/stripe/webhook/connect', routeSecret: CONNECT_SECRET },
  platform: { path: '/stripe/webhook', routeSecret: PLATFORM_SECRET },
} as const;

export async function deliver(
  { t }: Pick<PaymentWorld, 't'>,
  event: object,
  { secret, route = 'connect' }: { secret?: string; route?: keyof typeof ROUTES } = {},
): Promise<{ status: number; text: string }> {
  const { path, routeSecret } = ROUTES[route];
  const body = JSON.stringify(event);
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload: body,
    secret: secret ?? routeSecret,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  const response = await t.fetch(path, {
    method: 'POST',
    headers: { 'Stripe-Signature': signature },
    body,
  });
  return { status: response.status, text: await response.text() };
}

/** Stripe tells the system that the organization has disconnected its account. */
export function disconnect(
  { t }: Pick<PaymentWorld, 't'>,
  { account = ACCOUNT, id }: { account?: string; id?: string } = {},
): Promise<{ status: number; text: string }> {
  sequence += 1;
  return deliver(
    { t },
    {
      ...{ id: id ?? `evt_disconnect_${sequence}`, object: 'event', livemode: false, account },
      ...{ type: 'account.application.deauthorized', created: NOW / 1000 },
      data: { object: { id: 'ca_1', object: 'application', name: 'Omni League' } },
    },
  );
}

type AdminWorld = Pick<TournamentWorld, 't' | 'a' | 'as' | 'admin'>;

/** An org admin connects another Stripe account, which can take payments. Answers its id. */
export async function connectAgain({ t, as, a, admin }: AdminWorld): Promise<string> {
  await as(admin).action(api.stripeConnect.startOnboarding, { organizationId: a });
  return t.run(async (ctx) => {
    const row = (await ctx.db.query('connectedAccounts').collect())
      .filter(({ organizationId }) => organizationId === a)
      .at(-1)!;
    await ctx.db.patch('connectedAccounts', row._id, { status: 'active' });
    return row.stripeAccountId!;
  });
}

/** Runs everything that is due now, and all it schedules for now, but no retry or later check. */
export async function runDue({ t }: Pick<PaymentWorld, 't'>): Promise<void> {
  const isDue = () =>
    t.run(async (ctx) =>
      (await ctx.db.system.query('_scheduled_functions').collect()).some(
        ({ state, scheduledTime }) => state.kind === 'pending' && scheduledTime <= Date.now(),
      ),
    );
  do {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  } while (await isDue());
}

/** The Checkout checks still waiting to run, by time. */
export const waitingChecks = ({ t }: Pick<PaymentWorld, 't'>): Promise<number[]> =>
  t.run(async (ctx) =>
    (await ctx.db.system.query('_scheduled_functions').collect())
      .filter(({ name, state }) => name.includes('checkCheckout') && state.kind === 'pending')
      .map(({ scheduledTime }) => scheduledTime),
  );

/** Gives an organization a platform bill, past due unless `fields` say otherwise. */
export const addPlatformBill = (
  { t, a }: Pick<PaymentWorld, 't' | 'a'>,
  fields: Partial<Doc<'platformBills'>> = {},
): Promise<Id<'platformBills'>> =>
  t.run((ctx) =>
    ctx.db.insert('platformBills', {
      ...{ organizationId: a, period: '2030-04', stripeAccountId: ACCOUNT, amountCents: 1_200 },
      ...{ status: 'past_due', stripeInvoiceId: 'in_1', dueAt: NOW - DAY },
      ...fields,
    }),
  );

/** Sends Stripe's signed event about the bill's invoice, and answers what the route did with it. */
export async function sendBillEvent(
  world: Pick<PaymentWorld, 't'>,
  platformBillId: Id<'platformBills'>,
  type: 'paid' | 'voided' | 'marked_uncollectible',
): Promise<string> {
  const bill = (await world.t.run((ctx) => ctx.db.get('platformBills', platformBillId)))!;
  sequence += 1;
  const object = {
    ...{ id: bill.stripeInvoiceId, object: 'invoice', customer_account: bill.stripeAccountId },
    ...{ currency: 'usd', total: bill.amountCents, hosted_invoice_url: null, due_date: null },
  };
  const event = {
    ...{ id: `evt_bill_${sequence}`, object: 'event', livemode: false, type: `invoice.${type}` },
    ...{ created: NOW / 1000, data: { object } },
  };
  return (await deliver(world, event, { route: 'platform' })).text;
}
