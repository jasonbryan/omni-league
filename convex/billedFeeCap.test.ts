/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { BILLED_FEE_CAP_CENTS as CAP, BILLED_FEE_GROUPS_READ } from './lib/billedFeeCap';
import { SELF_PARTICIPANT } from './lib/individualRegistration';
import { BILL_RUN, nextBillRunAt } from './lib/platformBills';
import { deleteUserRecord } from './lib/users';
import {
  accept,
  addMinor,
  addPlatformBill,
  checkoutEvent,
  deliver,
  freeAgentOf,
  inviteTo,
  NOW,
  PARENTS,
  paymentWorld,
  place,
  promoteTeam,
  refusal,
  registerTeam,
  removeAccount,
  sendBillEvent,
  setMaxTeams,
  stubPaymentEnv,
  waitingWithRoom,
  written,
  type PaymentWorld,
  type PaymentRecords,
} from './paymentWorld.setup';
import {
  REGISTRATIONS,
  registrationWorld,
  type RegistrationWorld,
} from './registrationWorld.setup';
import type { Person, TournamentWorld } from './tournamentWorld.setup';
import { waysToJoin, waysToTakeAPlace } from './waysToBill.setup';

const FLOOR = 200;
/** `toEqual` on it also proves that the refusal holds nothing else. */
const OVER = { code: 'billed_fee_cap' };
const PAST_DUE = { code: 'platform_bill_past_due' };
/** The first of the next month, at 06:07 UTC. */
const NEXT_RUN = Date.parse('2030-06-01T06:07:00Z');

const FREE = { teamPriceCents: null, minimumRosterSize: 2 } as const;
/** Its team payment pays for the captain and one place. */
const TEAM_ONLY = { teamPriceCents: 40_000, minimumRosterSize: 2 } as const;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const pendingCents = async (world: PaymentRecords) =>
  (await world.billed()).groups
    .filter(({ status, organizationId }) => status === 'pending' && organizationId === world.a)
    .reduce((sum, { amountCents }) => sum + amountCents, 0);

type AnyWorld = PaymentRecords & Pick<TournamentWorld, 'season'>;

const addPendingGroup = ({ t, a, season }: AnyWorld, amountCents: number) =>
  t.run((ctx) =>
    ctx.db.insert('billedFeeGroups', {
      ...{ organizationId: a, seasonId: season, reason: 'shortfall', count: 1, amountCents },
      ...{ status: 'pending', updatedAt: NOW },
    }),
  );

/** Adds fees until the organization has this much waiting for its next bill. */
async function owe(world: AnyWorld, cents: number): Promise<void> {
  await addPendingGroup(world, cents - (await pendingCents(world)));
}

const newest = async (world: PaymentRecords) => (await world.payments()).at(-1)!;

const feesOwed = async (world: PaymentRecords) => (await world.billed()).fees.length;

async function expectRefused(
  world: PaymentWorld,
  press: () => Promise<unknown>,
  why: unknown = OVER,
): Promise<void> {
  const before = await written(world);
  expect(await refusal(press())).toEqual(why);
  expect(await written(world)).toEqual(before);
}

const limitOf = (lift?: object) => ({
  code: 'billed_fee_cap',
  feeLimit: { capCents: CAP, ...(lift && { lift }) },
});
const NEXT_BILL = { by: 'next_bill', sentAt: NEXT_RUN };

/** Who presses is an admin where an organizer acts, and a player everywhere else. */
const refusalOfWay = (way: string) => (way.startsWith('an organizer') ? limitOf(NEXT_BILL) : OVER);

describe.each(PARENTS)('in a free %s of an organization with no paid bill', (parent) => {
  test.each([...waysToJoin(parent), ...waysToTakeAPlace(parent)])(
    '$way: goes through up to the cap, and is refused a cent over it with nothing written',
    async ({ way, prepare }) => {
      const added = way === 'a guardian and their minor accept an invite' ? 2 * FLOOR : FLOOR;

      const at = await paymentWorld({ ...FREE, parent });
      const press = await prepare(at);
      await owe(at, CAP - added);
      await press();
      expect(await pendingCents(at)).toBe(CAP);

      const over = await paymentWorld({ ...FREE, parent });
      const refused = await prepare(over);
      await owe(over, CAP - added + 1);
      await expectRefused(over, refused, refusalOfWay(way));
    },
  );

  test('a new team joins the waitlist when there is no place', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    await setMaxTeams(world, 1);
    await owe(world, CAP);
    expect(await registerTeam(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
  });

  test('a past-due bill is the reason given while both hold', async () => {
    for (const { prepare } of [...waysToJoin(parent), ...waysToTakeAPlace(parent)]) {
      const world = await paymentWorld({ ...FREE, parent });
      const press = await prepare(world);
      await owe(world, CAP);
      await addPlatformBill(world);
      await expectRefused(world, press, PAST_DUE);
    }
  });
});

describe.each(REGISTRATIONS)('a free %s', (kind) => {
  const freeWorld = () => registrationWorld({ kind, priced: false });
  const rows = async (world: RegistrationWorld) => ({
    registrations: await world.registrations(),
    billed: await world.billed(),
    waiting: await world.t.run(async (ctx) => [
      ...(await ctx.db.query('campWaitlistEntries').collect()),
      ...(await ctx.db.query('trainingWaitlistEntries').collect()),
    ]),
  });

  test('takes a registration up to the cap, and refuses a cent over it with the code only', async () => {
    const world = await freeWorld();
    await owe(world, CAP - FLOOR);
    await world.register();
    expect(await pendingCents(world)).toBe(CAP);
    const before = await rows(world);
    expect(await refusal(world.register(world.captain, SELF_PARTICIPANT))).toEqual(OVER);
    expect(await rows(world)).toEqual(before);
  });

  test('refuses a promotion over the cap, and tells an admin alone what lifts it', async () => {
    const world = await freeWorld();
    await world.setPlaces(1);
    await world.register(world.captain, SELF_PARTICIPANT);
    const entry = await world.wait(world.guardian);
    await world.setPlaces(3);
    await owe(world, CAP - FLOOR + 1);
    const before = await rows(world);
    expect(await refusal(world.promote(entry))).toEqual(limitOf(NEXT_BILL));
    await assign(world, world.otherOrganizer);
    expect(await refusal(world.promote(entry, world.otherOrganizer))).toEqual(OVER);
    expect(await rows(world)).toEqual(before);
  });

  /** Puts the camp and the training program in the organizer's care. */
  const assign = (world: RegistrationWorld, { userId }: Person) =>
    world.t.run(async (ctx) => {
      const membership = (await ctx.db.query('memberships').collect()).find(
        (row) => row.userId === userId,
      )!;
      const camp = (await ctx.db.get('camps', world.campId))!;
      const training = (await ctx.db.get('trainings', world.trainingId))!;
      await ctx.db.patch('memberships', membership._id, {
        programIds: [camp.programId, training.programId],
      });
    });
});

describe('a mark paid offline', () => {
  /** Its mark owes 20.00. */
  const marking = async (options: Parameters<typeof paymentWorld>[0] = {}) => {
    const world = await paymentWorld({ minimumRosterSize: 4, ...options });
    const target = { teamId: world.teamId };
    return {
      world,
      mark: (who: Person = world.admin) => world.as(who).mutation(api.payments.markOffline, target),
      quote: (who: Person = world.admin) => world.as(who).query(api.payments.offlineQuote, target),
    };
  };

  test.each(PARENTS)(
    'of a team in a %s goes through up to the cap, and not over',
    async (parent) => {
      const at = await marking({ parent });
      await owe(at.world, CAP - 2_000);
      expect(await at.quote()).toMatchObject({ feeCents: 2_000, refusal: null });
      expect(await at.mark()).toEqual({ feeCents: 2_000 });
      expect(await pendingCents(at.world)).toBe(CAP);

      const over = await marking({ parent });
      await owe(over.world, CAP - 1_999);
      const refused = limitOf(NEXT_BILL);
      expect(await over.quote()).toMatchObject({
        ...{
          priceCents: 40_000,
          feeCents: null,
          refusal: refused,
          viewer: { viewsPayments: true, mayConnect: false, mayPay: false },
        },
      });
      await expectRefused(over.world, () => over.mark(), refused);
      const { organizer } = over.world;
      expect((await over.quote(organizer)).refusal).toEqual(OVER);
      await expectRefused(over.world, () => over.mark(organizer));
    },
  );

  test.each(REGISTRATIONS)('of a %s registration is refused over the cap', async (kind) => {
    const world = await registrationWorld({ kind });
    const registration = await world.register();
    const target =
      'campRegistrationId' in registration
        ? { campRegistrationId: registration.campRegistrationId }
        : { trainingRegistrationId: registration.trainingRegistrationId };
    await owe(world, CAP);
    const admin = world.as(world.admin);
    expect((await admin.query(api.payments.offlineQuote, target)).refusal).toEqual(
      limitOf(NEXT_BILL),
    );
    expect(await refusal(admin.mutation(api.payments.markOffline, target))).toEqual(
      limitOf(NEXT_BILL),
    );
    expect(await feesOwed(world)).toBe(0);
  });

  test('of a waiting free agent is refused over the cap', async () => {
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
    const freeAgentId = await freeAgentOf(world, world.player);
    await owe(world, CAP - 299);
    const mark = () => world.as(world.admin).mutation(api.payments.markOffline, { freeAgentId });
    await expectRefused(world, mark, limitOf(NEXT_BILL));
  });

  test('is refused for its price or the account before the cap', async () => {
    const { world, mark, quote } = await marking();
    await owe(world, CAP);
    await world.setAccountStatus('onboarding');
    await expectRefused(world, () => mark(), { code: 'billing_unavailable' });
    await world.setAccountStatus('active');
    await addPlatformBill(world);
    expect((await quote()).refusal).toEqual(PAST_DUE);
    await world.start();
    await expectRefused(world, () => mark(), { code: 'payment_in_progress' });
  });

  test('of two at once with room for one, one goes through', async () => {
    const world = await paymentWorld({ minimumRosterSize: 4 });
    const other = await world.addTeam(world.rival, 'Net Results');
    await owe(world, CAP - 3_000);
    const answers = await Promise.all(
      [world.teamId, other].map((teamId) =>
        refusal(world.as(world.leagueOrganizer).mutation(api.payments.markOffline, { teamId })),
      ),
    );
    expect(answers.sort()).toEqual([OVER, 'no refusal'].sort());
    expect(await pendingCents(world)).toBe(CAP - 1_000);
  });
});

describe('in a season with only a team price', () => {
  test('a late addition over the cap is refused once the team has paid, and not while its payment is pending', async () => {
    const world = await paymentWorld({ ...TEAM_ONLY, rostered: 2 });
    const [first, second] = [
      await inviteTo(world, world.player),
      await inviteTo(world, world.traveller),
    ];
    await world.start();
    await owe(world, CAP - FLOOR + 1);
    await accept(world, world.player, first);
    expect(await feesOwed(world)).toBe(0);

    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    expect(await feesOwed(world)).toBe(1);
    expect(await pendingCents(world)).toBe(CAP + 1);
    await expectRefused(world, () => accept(world, world.traveller, second));
  });
});

describe('at the cap', () => {
  test('Checkouts open and settle, and their shortfall is billed over it', async () => {
    const world = await paymentWorld({
      ...{ teamPriceCents: 1_250, playerPriceCents: 3_000, minimumRosterSize: 8 },
    });
    const player = await world.join(world.player);
    await owe(world, CAP);
    await world.start();
    const payment = await newest(world);
    expect(payment.shortfall).toBeGreaterThan(0);
    await deliver(world, checkoutEvent(payment, 'completed'));
    expect(await pendingCents(world)).toBe(CAP + payment.shortfall);
    expect(await world.startPlayer(world.player, player)).toMatchObject({
      url: expect.stringContaining('https://') as string,
    });
  });

  test('an account is deleted, and publishing goes on', async () => {
    const world = await paymentWorld(FREE);
    await world.join(world.player);
    await owe(world, CAP);
    await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));
    await world.as(world.admin).mutation(api.tournaments.publish, { tournamentId: world.draft });
    expect(await pendingCents(world)).toBe(CAP);
  });

  test('another organization of the same admin is not', async () => {
    const world = await paymentWorld(FREE);
    await world.t.run(async (ctx) => {
      await ctx.db.insert('memberships', {
        ...{ organizationId: world.b, userId: world.admin.userId, role: 'admin', leagueIds: [] },
      });
      await ctx.db.insert('billedFeeGroups', {
        ...{ organizationId: world.b, tournamentId: world.gulf, reason: 'offline', count: 1 },
        ...{ amountCents: CAP, status: 'pending', updatedAt: NOW },
      });
    });
    await addMinor(world, world.captain);
    expect(await feesOwed(world)).toBe(2);
  });
});

describe('what counts', () => {
  const billFields = (status: Doc<'platformBills'>['status'], amountCents: number, n = 1) => ({
    ...{ status, amountCents, period: `2029-${String(n).padStart(2, '0')}` },
    stripeInvoiceId: `in_${n}`,
  });
  const nextBill = (world: PaymentWorld) =>
    world.as(world.admin).query(api.billing.nextBill, { organizationId: world.a });

  test('the waiting fees and every bill that is not paid or void', async () => {
    const world = await paymentWorld(FREE);
    await owe(world, 3_000);
    await addPlatformBill(world, billFields('open', 4_000, 1));
    await addPlatformBill(world, billFields('void', 5_000, 2));
    await addPlatformBill(world, billFields('draft', 100, 3));
    await addPlatformBill(world, {
      ...billFields('uncollectible', 2_700, 4),
      restrictionClearedAt: NOW,
    });
    expect((await nextBill(world)).firstBillLimit).toEqual({ capCents: CAP, owedCents: 9_800 });
    await addMinor(world, world.captain);
    await expectRefused(world, () => addMinor(world, world.captain, 'Mia Ray'));
    await addPlatformBill(world, billFields('past_due', 700, 5));
    expect((await nextBill(world)).firstBillLimit?.owedCents).toBe(10_700);
  });

  test('more waiting groups than are read, as over the cap', async () => {
    const world = await paymentWorld(FREE);
    await world.t.run(async (ctx) => {
      for (let index = 1; index < BILLED_FEE_GROUPS_READ; index++) {
        await ctx.db.insert('billedFeeGroups', {
          ...{ organizationId: world.a, seasonId: world.season, reason: 'offline', count: 1 },
          ...{ amountCents: 1, status: 'pending', updatedAt: NOW },
        });
      }
    });
    await addMinor(world, world.captain);
    expect((await nextBill(world)).firstBillLimit).not.toHaveProperty('more');
    await addPendingGroup(world, 1);
    expect((await nextBill(world)).firstBillLimit).toMatchObject({ more: true });
    await expectRefused(world, () => addMinor(world, world.captain, 'Mia Ray'));
  });

  test('nothing once any bill is paid, also when its event comes twice', async () => {
    const world = await paymentWorld(FREE);
    const platformBillId = await addPlatformBill(world, billFields('open', CAP));
    const press = () => addMinor(world, world.captain);
    await expectRefused(world, press);
    for (let delivery = 0; delivery < 2; delivery++) {
      expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
    }
    expect(await nextBill(world)).not.toHaveProperty('firstBillLimit');
    await owe(world, 5 * CAP);
    await press();
  });

  test('not the fees of a voided bill, while the cap still holds', async () => {
    const world = await paymentWorld(FREE);
    const platformBillId = await addPlatformBill(world, billFields('open', CAP));
    await expectRefused(world, () => addMinor(world, world.captain));
    expect(await sendBillEvent(world, platformBillId, 'voided')).toBe('applied');
    await owe(world, CAP - FLOOR);
    await addMinor(world, world.captain);
    await expectRefused(world, () => addMinor(world, world.captain, 'Mia Ray'));
  });

  test('fees that the monthly run puts on a bill count as before', async () => {
    const world = await paymentWorld(FREE);
    await owe(world, CAP);
    await world.t.mutation(internal.platformBills.closeBill, {
      ...{ organizationId: world.a, period: '2030-04' },
    });
    expect(await pendingCents(world)).toBe(0);
    await expectRefused(world, () => addMinor(world, world.captain));
  });
});

describe('what an organizer is told', () => {
  const promoting = async () => {
    const world = await paymentWorld(FREE);
    const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
    return {
      world,
      promote: (who?: Person) => refusal(promoteTeam(world, waitlistEntryId, who)),
    };
  };

  test('an admin: to pay the open bill, set up Stripe, or wait for the next bill, in that order', async () => {
    const { world, promote } = await promoting();
    await owe(world, CAP);
    expect(await promote()).toEqual(limitOf(NEXT_BILL));
    await removeAccount(world);
    expect(await promote()).toEqual(limitOf({ by: 'set_up_stripe' }));
    await addPlatformBill(world, { status: 'open' });
    expect(await promote()).toEqual(limitOf({ by: 'pay_bill' }));
  });

  test('an admin: the cap only, while nothing they can do lifts it', async () => {
    const { world, promote } = await promoting();
    await world.t.mutation(internal.platformBills.closeBill, {
      ...{ organizationId: world.a, period: '2030-04' },
    });
    await addPlatformBill(world, { status: 'draft', period: '2030-03', amountCents: CAP });
    expect(await promote()).toEqual(limitOf());
  });

  test('a manager: the code only, also one who is an admin elsewhere', async () => {
    const { world, promote } = await promoting();
    const freeAgentId = await freeAgentOf(world, world.traveller);
    await owe(world, CAP);
    await world.t.run((ctx) =>
      ctx.db.insert('memberships', {
        ...{ organizationId: world.b, userId: world.leagueOrganizer.userId },
        ...{ role: 'admin', leagueIds: [] },
      }),
    );
    expect(await promote(world.leagueOrganizer)).toEqual(OVER);
    expect(await refusal(place(world, freeAgentId, world.leagueOrganizer))).toEqual(OVER);
  });

  test('nobody else learns of the cap on their own pages', async () => {
    const world = await paymentWorld(FREE);
    const token = await inviteTo(world, world.player);
    const read = async () => ({
      invite: await world.as(world.player).query(api.teamInvites.getByToken, { token }),
      team: await world.as(world.captain).query(api.teams.getForMember, { teamId: world.teamId }),
    });
    const before = await read();
    await owe(world, CAP);
    expect(await read()).toEqual(before);
  });
});

test.each([
  ['2030-05-20T12:00:00Z', '2030-06-01T06:07:00Z'],
  ['2030-06-01T06:06:59Z', '2030-06-01T06:07:00Z'],
  ['2030-06-01T06:07:00Z', '2030-07-01T06:07:00Z'],
  ['2030-12-31T23:59:59Z', '2031-01-01T06:07:00Z'],
])('at %s the next monthly run is at %s', (now, next) => {
  expect(BILL_RUN).toEqual({ day: 1, hourUTC: 6, minuteUTC: 7 });
  expect(nextBillRunAt(Date.parse(now))).toBe(Date.parse(next));
});
