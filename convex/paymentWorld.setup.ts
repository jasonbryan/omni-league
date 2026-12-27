/// <reference types="vite/client" />
import Stripe from 'stripe';
import { vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { addMinorEntry, addRosterEntry, insertTeamWithCaptain } from './lib/rosterWrites';
import { feesOf } from './lib/priceWrites';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import { OPEN_NOW, tournamentWorld, type Person } from './tournamentWorld.setup';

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

interface PaymentWorldOptions {
  /** `null` for a season with no team price. */
  teamPriceCents?: number | null;
  playerPriceCents?: number;
  feeShownToPayer?: boolean;
  /** The floor the season copied when it was published. */
  feeFloorCents?: number;
  minimumRosterSize?: number;
  rostered?: number;
}

/** Sand Sharks, of `captain`, in a priced season of organization A, whose Stripe account is active. */
export async function paymentWorld({
  teamPriceCents = 40_000,
  playerPriceCents,
  feeShownToPayer = false,
  feeFloorCents = TEST_FEE_SETTINGS.floorCents,
  minimumRosterSize,
  rostered = 1,
}: PaymentWorldOptions = {}) {
  const world = await tournamentWorld();
  const { t, as, season, captain } = world;
  const teamId = await t.run(async (ctx) => {
    await ctx.db.patch('seasons', season, {
      teamPriceCents: teamPriceCents ?? undefined,
      playerPriceCents,
      ...(minimumRosterSize !== undefined && { minimumRosterSize }),
      ...feesOf({
        ...TEST_FEE_SETTINGS,
        floorCents: feeFloorCents,
        shownToPayer: feeShownToPayer,
      }),
    });
    for (const [organizationId, stripeAccountId] of [
      [world.a, ACCOUNT],
      [world.b, OTHER_ACCOUNT],
    ] as const) {
      await ctx.db.insert('connectedAccounts', {
        organizationId,
        stripeAccountId,
        contactEmail: 'admin@example.test',
        status: 'active',
        requirementsDue: [],
        linkAttempts: 1,
        checkFailed: false,
        updatedAt: NOW,
      });
    }
    const id = await insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', season))!, {
      name: 'Sand Sharks',
      captainUserId: captain.userId,
    });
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

  const payments = () => t.run((ctx) => ctx.db.query('payments').collect());
  const target = { kind: 'team' as const, teamId };
  return {
    ...world,
    teamId,
    start: (who: Pick<Person, 'authUserId' | 'name'> = captain) =>
      as(who).action(api.payments.start, target),
    teamPayment: (who: Pick<Person, 'authUserId' | 'name'> = captain) =>
      as(who).query(api.payments.teamPayment, { teamId }),
    startPlayer: (who: Pick<Person, 'authUserId' | 'name'>, rosterEntryId: Id<'rosterEntries'>) =>
      as(who).action(api.payments.start, { kind: 'player', rosterEntryId }),
    playerPayments: (who: Pick<Person, 'authUserId' | 'name'>) =>
      as(who).query(api.payments.playerPayments, { teamId }),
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
          .withIndex('by_organizationId', (q) => q.eq('organizationId', world.a))
          .unique();
        await ctx.db.patch('connectedAccounts', row!._id, { status });
      }),
    patchPayment: (paymentId: Id<'payments'>, fields: Partial<Doc<'payments'>>) =>
      t.run((ctx) => ctx.db.patch('payments', paymentId, fields)),
  };
}

export type PaymentWorld = Awaited<ReturnType<typeof paymentWorld>>;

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

/** The Checkout checks still waiting to run, by time. */
export const waitingChecks = ({ t }: Pick<PaymentWorld, 't'>): Promise<number[]> =>
  t.run(async (ctx) =>
    (await ctx.db.system.query('_scheduled_functions').collect())
      .filter(({ name, state }) => name.includes('checkCheckout') && state.kind === 'pending')
      .map(({ scheduledTime }) => scheduledTime),
  );
