/// <reference types="vite/client" />
import type { WithoutSystemFields } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { SELF_PARTICIPANT } from './lib/individualRegistration';
import {
  ACCOUNT,
  checkoutEvent,
  connectAgain,
  DAY,
  deleteAccount,
  deliver,
  disconnect,
  disputeEvent,
  NOW,
  OTHER_ACCOUNT,
  paidFreeAgent,
  paymentWorld,
  place,
  refusal,
  removeFromTeam,
  stubPaymentEnv,
  type DisputeFields,
  type PaymentWorld,
} from './paymentWorld.setup';
import { registrationWorld, type RegistrationKind } from './registrationWorld.setup';

type AnyWorld = Pick<PaymentWorld, 't' | 'a' | 'as' | 'admin' | 'payments' | 'patchPayment'>;

const SECONDS = NOW / 1000;
/** As the account holder is named in the app. */
const nameOf = ({ name }: { name: string }) => `Name ${name}`;
const inDays = (days: number) => SECONDS + (days * DAY) / 1000;

const openDisputes = ({ as, a, admin }: AnyWorld, who = admin, organizationId = a) =>
  as(who).query(api.payments.openDisputes, { organizationId });
const listed = async (world: AnyWorld) => (await openDisputes(world)).disputes;
const shown = async (world: AnyWorld) =>
  (await listed(world)).map(({ name, details }) => [name, ...details].join(' | '));
const attention = async ({ as, a, admin }: AnyWorld) =>
  (await as(admin).query(api.organizations.getAttention, { organizationId: a })).disputedPayments;

/** Pays the newest pending payment. */
async function pay(world: AnyWorld, start: () => Promise<unknown>): Promise<Doc<'payments'>> {
  await start();
  const pending = (await world.payments()).at(-1)!;
  const session = { payment_intent: `pi_${pending._id}` };
  expect((await deliver(world, checkoutEvent(pending, 'completed', { session }))).text).toBe(
    'applied',
  );
  return (await world.payments()).find(({ _id }) => _id === pending._id)!;
}

async function dispute(
  world: AnyWorld,
  payment: Doc<'payments'>,
  fields: DisputeFields = {},
  type: 'created' | 'updated' | 'closed' = 'created',
  created = SECONDS,
) {
  const event = disputeEvent(payment, type, fields, { created });
  expect((await deliver(world, event)).text).toBe('applied');
}

async function paidTeam(options: Parameters<typeof paymentWorld>[0] = {}) {
  const world = await paymentWorld(options);
  return { world, payment: await pay(world, () => world.start()) };
}

const PLAYER_PRICED = { teamPriceCents: null, playerPriceCents: 6_000 } as const;

async function paidPlayer(options: Parameters<typeof paymentWorld>[0] = {}) {
  const world = await paymentWorld({ ...PLAYER_PRICED, ...options });
  const entryId = await world.join(world.player);
  return {
    world,
    payment: await pay(world, () => world.startPlayer(world.player, entryId)),
  };
}

type SystemFields = Pick<Doc<'payments'>, '_id' | '_creationTime'>;

/** Rows of `payment` with an open dispute, on the same account unless `fields` say otherwise. */
const addDisputes = (
  { t }: AnyWorld,
  payment: Doc<'payments'>,
  rows: Partial<Doc<'payments'>>[],
): Promise<void> =>
  t.run(async (ctx) => {
    const stored: WithoutSystemFields<Doc<'payments'>> & Partial<SystemFields> = { ...payment };
    delete stored._id;
    delete stored._creationTime;
    for (const [index, fields] of rows.entries()) {
      await ctx.db.insert('payments', {
        ...stored,
        paymentIntentId: `pi_more_${index}`,
        disputeId: `du_more_${index}`,
        disputeAmount: payment.amount,
        disputeStatus: 'open',
        disputeNeedsResponse: true,
        disputeEvidenceDueBy: NOW + (index + 1) * DAY,
        ...fields,
      });
    }
  });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('payments.openDisputes', () => {
  test('names the team, its league and season, the price, the disputed amount, and when Stripe needs a response', async () => {
    const { world, payment } = await paidTeam();
    await dispute(world, payment, { amount: 15_000, due_by: inDays(14) });
    expect(await openDisputes(world)).toEqual({
      disputes: [
        {
          paymentId: payment._id,
          name: 'Sand Sharks',
          details: ['Coed 4s', 'Summer 2030', 'Team price'],
          amountCents: 15_000,
          needsResponse: true,
          respondBy: NOW + 14 * DAY,
        },
      ],
      capped: false,
    });
  });

  test('is empty with no dispute', async () => {
    const { world } = await paidTeam();
    expect(await openDisputes(world)).toEqual({ disputes: [], capped: false });
  });

  test('has no date when the payer’s bank takes no response, and says when no response is needed any more', async () => {
    const { world, payment } = await paidTeam();
    await dispute(world, payment, { due_by: 0 });
    expect(await listed(world)).toMatchObject([{ needsResponse: true }]);
    expect((await listed(world))[0]).not.toHaveProperty('respondBy');

    await dispute(world, payment, { status: 'under_review' }, 'updated', SECONDS + 60);
    expect(await listed(world)).toMatchObject([{ needsResponse: false }]);
  });

  test.each(['won', 'lost', 'warning_closed', 'prevented'] as const)(
    'a dispute that ends as %s leaves the list and the attention count',
    async (status) => {
      const { world, payment } = await paidTeam();
      await dispute(world, payment, { due_by: inDays(14) });
      expect(await listed(world)).toHaveLength(1);
      expect(await attention(world)).toEqual({ total: 1, capped: false });

      await dispute(world, payment, { status }, 'closed', SECONDS + 60);
      expect(await listed(world)).toEqual([]);
      expect(await attention(world)).toEqual({ total: 0, capped: false });
    },
  );

  describe('names every kind of payment', () => {
    test('a tournament team', async () => {
      const { world, payment } = await paidTeam({ parent: 'tournament' });
      await dispute(world, payment);
      expect(await shown(world)).toEqual(['Sand Sharks | Gulf Coast Beach Open | Team price']);
    });

    test.each([
      { parent: 'season', where: 'Coed 4s | Summer 2030' },
      { parent: 'tournament', where: 'Gulf Coast Beach Open' },
    ] as const)('a player of a $parent team', async ({ parent, where }) => {
      const { world, payment } = await paidPlayer({ parent });
      await dispute(world, payment);
      expect(await shown(world)).toEqual([
        `Sand Sharks | ${where} | Player price: ${nameOf(world.player)}`,
      ]);
    });

    test('a late addition, as a player', async () => {
      const world = await paymentWorld({ rostered: 4, playerPriceCents: 6_000 });
      await pay(world, () => world.start());
      const entryId = await world.join(world.player);
      const payment = await pay(world, () => world.startPlayer(world.player, entryId));
      expect(payment.kind).toBe('late_addition');
      await dispute(world, payment);
      expect(await shown(world)).toEqual([
        `Sand Sharks | Coed 4s | Summer 2030 | Player price: ${nameOf(world.player)}`,
      ]);
    });

    test('a minor, by their full name and never their guardian’s', async () => {
      const world = await paymentWorld(PLAYER_PRICED);
      const entryId = await world.join(world.guardian, 'Sam Rivera');
      const payment = await pay(world, () => world.startPlayer(world.guardian, entryId));
      await dispute(world, payment);
      expect(await shown(world)).toEqual([
        'Sand Sharks | Coed 4s | Summer 2030 | Player price: Sam Rivera',
      ]);
      expect(JSON.stringify(await listed(world))).not.toContain(nameOf(world.guardian));
    });

    test('a player since removed from the team', async () => {
      const { world, payment } = await paidPlayer();
      await removeFromTeam(world, world.player);
      await dispute(world, payment);
      expect(await shown(world)).toEqual([
        `Sand Sharks | Coed 4s | Summer 2030 | Player price: ${nameOf(world.player)}`,
      ]);
    });

    test('a free agent, before and after they have a team', async () => {
      const world = await paymentWorld(PLAYER_PRICED);
      const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
      await dispute(world, payment);
      const player = `Player price: ${nameOf(world.player)}`;
      expect(await shown(world)).toEqual([`Free agent | Coed 4s | Summer 2030 | ${player}`]);

      await place(world, freeAgentId);
      expect(await shown(world)).toEqual([`Sand Sharks | Coed 4s | Summer 2030 | ${player}`]);
    });

    test.each([
      { kind: 'camp', name: 'Gulf Skills Camp: Week 1' },
      { kind: 'series', name: 'Serving Clinic: series' },
      { kind: 'class', name: 'Serving Clinic: class on Tue, Jun 4, 2030' },
    ] as const)('a $kind registration, of a minor and of an adult', async ({ kind, name }) => {
      const world = await registrationWorld({ kind });
      const minor = await world.register();
      await dispute(world, await pay(world, () => world.start(minor)), { due_by: inDays(1) });
      const adult = await world.register(world.player, SELF_PARTICIPANT);
      await dispute(world, await pay(world, () => world.start(adult, world.player)), {
        due_by: inDays(2),
      });
      expect(await shown(world)).toEqual([
        `${name} | Registration: Sam R.`,
        `${name} | Registration: ${nameOf(world.player)}`,
      ]);
    });

    test('a class whose registration a series has replaced', async () => {
      const world = await registrationWorld({ kind: 'series' });
      const single = await world.register(undefined, undefined, 'class');
      const payment = await pay(world, () => world.start(single));
      await world.register();
      await dispute(world, payment);
      expect(await shown(world)).toEqual([
        'Serving Clinic: class on Tue, Jun 4, 2030 | Registration: Sam R.',
      ]);
    });
  });

  describe('once a row is gone', () => {
    test('a removed team', async () => {
      const { world, payment } = await paidTeam();
      await dispute(world, payment);
      await world.t.run((ctx) => ctx.db.delete('teams', world.teamId));
      expect(await shown(world)).toEqual(['Removed team | Coed 4s | Summer 2030 | Team price']);
    });

    test('a player who deleted their account', async () => {
      const { world, payment } = await paidPlayer();
      await dispute(world, payment);
      await deleteAccount(world, world.player);
      expect(await shown(world)).toEqual([
        'Sand Sharks | Coed 4s | Summer 2030 | Player price: removed player',
      ]);
    });

    test('a free agent who deleted their account', async () => {
      const world = await paymentWorld(PLAYER_PRICED);
      const { payment } = await paidFreeAgent(world, world.player);
      await dispute(world, payment);
      await deleteAccount(world, world.player);
      expect(await shown(world)).toEqual([
        'Free agent | Coed 4s | Summer 2030 | Player price: removed player',
      ]);
    });

    test.each<{ kind: RegistrationKind; name: string }>([
      { kind: 'camp', name: 'Gulf Skills Camp: Week 1' },
      { kind: 'series', name: 'Serving Clinic: series' },
    ])('a $kind registrant whose guardian deleted the account', async ({ kind, name }) => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await dispute(world, await pay(world, () => world.start(registration)));
      await deleteAccount(world, world.guardian);
      expect(await shown(world)).toEqual([`${name} | Registration: removed registrant`]);
    });
  });

  describe('who can read it', () => {
    test('refuses everyone but an admin of the organization', async () => {
      const { world, payment } = await paidTeam();
      await dispute(world, payment);
      const { a, b, as, t, leagueOrganizer, assignedOrganizer, captain, foreignAdmin } = world;
      for (const who of [leagueOrganizer, assignedOrganizer, captain, foreignAdmin]) {
        expect(await refusal(openDisputes(world, who)), who.name).toMatchObject({
          code: FORBIDDEN_CODE,
        });
      }
      expect(
        await refusal(t.query(api.payments.openDisputes, { organizationId: a })),
      ).toMatchObject({ code: FORBIDDEN_CODE });
      expect(
        await as(foreignAdmin).query(api.payments.openDisputes, { organizationId: b }),
      ).toEqual({ disputes: [], capped: false });
    });

    test('never lists or counts another organization’s dispute', async () => {
      const { world, payment } = await paidTeam();
      await addDisputes(world, payment, [
        { organizationId: world.b, stripeAccountId: OTHER_ACCOUNT },
      ]);
      expect(await listed(world)).toEqual([]);
      expect(await attention(world)).toEqual({ total: 0, capped: false });
    });

    test('returns no Stripe id and no payer', async () => {
      const { world, payment } = await paidTeam();
      await dispute(world, payment);
      const text = JSON.stringify(await openDisputes(world));
      expect(text).not.toMatch(/acct_|pi_|du_|cs_/);
      expect(text).not.toContain(payment.payerUserId);
    });
  });

  describe('order and limit', () => {
    test('puts what needs a response first, soonest due first, and what is under review after it', async () => {
      const { world, payment } = await paidTeam();
      await addDisputes(world, payment, [
        { disputeAmount: 1, disputeEvidenceDueBy: NOW + 9 * DAY },
        { disputeAmount: 2, disputeEvidenceDueBy: NOW + 1 * DAY, disputeNeedsResponse: false },
        { disputeAmount: 3, disputeEvidenceDueBy: undefined, disputeNeedsResponse: false },
        { disputeAmount: 4, disputeEvidenceDueBy: NOW + 3 * DAY },
        { disputeAmount: 5, disputeEvidenceDueBy: undefined },
      ]);
      expect((await listed(world)).map(({ amountCents }) => amountCents)).toEqual([5, 4, 1, 3, 2]);
    });

    test.each([
      { open: 50, rows: 50, listCapped: false, counted: { total: 50, capped: false } },
      { open: 51, rows: 50, listCapped: true, counted: { total: 51, capped: false } },
      { open: 100, rows: 50, listCapped: true, counted: { total: 100, capped: false } },
      { open: 101, rows: 50, listCapped: true, counted: { total: 100, capped: true } },
    ])(
      'with $open open: $rows rows, and the attention count',
      async ({ open, rows, listCapped, counted }) => {
        const { world, payment } = await paidTeam();
        await addDisputes(
          world,
          payment,
          Array.from({ length: open }, () => ({})),
        );
        const { disputes, capped } = await openDisputes(world);
        expect([disputes.length, capped]).toEqual([rows, listCapped]);
        expect(disputes[0].respondBy).toBe(NOW + DAY);
        expect(await attention(world)).toEqual(counted);
      },
    );
  });

  test('gives the attention count to whoever may list the disputes: the owners and the admins', async () => {
    const { world, payment } = await paidTeam();
    await addDisputes(world, payment, [{}]);
    const args = { organizationId: world.a };
    for (const who of [world.owner, world.admin]) {
      const { disputedPayments } = await world.as(who).query(api.organizations.getAttention, args);
      expect(disputedPayments, who.name).toEqual({ total: 1, capped: false });
      const { disputes } = await world.as(who).query(api.payments.openDisputes, args);
      expect(disputes, who.name).toHaveLength(1);
    }
    for (const who of [world.leagueOrganizer, world.foreignAdmin]) {
      const query = world.as(who).query(api.organizations.getAttention, args);
      await expect(query, who.name).rejects.toThrow(/Not allowed/);
    }
  });

  describe('on a Stripe account the organization has disconnected', () => {
    async function disputedThenDisconnected(fields: DisputeFields) {
      const { world, payment } = await paidTeam();
      await dispute(world, payment, fields);
      expect((await listed(world))[0]).not.toHaveProperty('disconnected');
      expect((await disconnect(world, { account: ACCOUNT })).text).toBe('applied');
      return { world, payment };
    }

    test('says so, also once another account is connected, and still takes an event that arrives', async () => {
      const { world, payment } = await disputedThenDisconnected({ due_by: inDays(14) });
      expect(await listed(world)).toMatchObject([{ name: 'Sand Sharks', disconnected: true }]);
      await connectAgain(world);
      expect(await listed(world)).toMatchObject([{ name: 'Sand Sharks', disconnected: true }]);

      await dispute(world, payment, { status: 'won' }, 'closed', SECONDS + 60);
      expect(await listed(world)).toEqual([]);
    });

    test('needs attention only while a response can still be given, and then goes last in the list', async () => {
      const { world, payment } = await disputedThenDisconnected({ due_by: inDays(14) });
      await connectAgain(world);
      await addDisputes(world, payment, [
        {
          stripeAccountId: 'acct_new',
          disputeAmount: 7,
          disputeEvidenceDueBy: NOW + 30 * DAY,
        },
      ]);
      const amounts = async () => (await listed(world)).map(({ amountCents }) => amountCents);
      expect(await attention(world)).toEqual({ total: 2, capped: false });
      expect(await amounts()).toEqual([40_000, 7]);

      vi.setSystemTime(NOW + 15 * DAY);
      expect(await attention(world)).toEqual({ total: 1, capped: false });
      expect(await amounts()).toEqual([7, 40_000]);
    });

    test.each([
      { state: 'under review', fields: { status: 'under_review', due_by: inDays(14) } as const },
      { state: 'without a date', fields: { due_by: 0 } },
    ])('needs no attention $state', async ({ fields }) => {
      const { world } = await disputedThenDisconnected(fields);
      expect(await listed(world)).toHaveLength(1);
      expect(await attention(world)).toEqual({ total: 0, capped: false });
    });

    test('a dispute past its date on a connected account still needs attention, because Stripe will say how it ends', async () => {
      const { world, payment } = await paidTeam();
      await dispute(world, payment, { due_by: inDays(14) });
      vi.setSystemTime(NOW + 15 * DAY);
      expect(await attention(world)).toEqual({ total: 1, capped: false });
    });
  });
});
