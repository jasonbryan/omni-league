/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import {
  DAY,
  NOW,
  PARENTS,
  paymentWorld,
  promoteTeam as promote,
  registerTeam as register,
  registrationRoute,
  removeAccount,
  setMaxTeams,
  stubPaymentEnv,
  waitingWithRoom,
  type PaymentWorld,
  type PaymentWorldOptions,
} from './paymentWorld.setup';
import { TOURNAMENT_SLUGS, type Person } from './tournamentWorld.setup';

const UNAVAILABLE = { code: 'payments_unavailable', organizationName: 'Org A' };

const routeOf = (world: PaymentWorld, who: Person) => registrationRoute(world.as(who), world);

/** Every row a registration or a promotion writes. */
const written = ({ t }: PaymentWorld) =>
  t.run(async (ctx) => ({
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    waitlistEntries: await ctx.db.query('waitlistEntries').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    tournaments: await ctx.db.query('tournaments').collect(),
    payments: await ctx.db.query('payments').collect(),
  }));

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? failure.data : failure;
}

const withStatus = (status: ConnectedAccountStatus) => (world: PaymentWorld) =>
  world.setAccountStatus(status);

const withNoKey = () => vi.stubEnv('IS_TEST', undefined);

const CAUSES: { cause: string; stop: (world: PaymentWorld) => unknown }[] = [
  { cause: 'no account', stop: removeAccount },
  { cause: 'an account Stripe has not answered for', stop: withStatus('creating') },
  { cause: 'an account in onboarding', stop: withStatus('onboarding') },
  { cause: 'a restricted account', stop: withStatus('restricted') },
  { cause: 'no key on a deployment that is not a preview', stop: withNoKey },
];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(PARENTS)('registering a team in a %s with a team price', (parent) => {
  const teamWorld = (options: PaymentWorldOptions = {}) =>
    paymentWorld({ parent, minimumRosterSize: 4, ...options });

  describe('a captain', () => {
    test('is told the price of a new team, and that payments are open', async () => {
      const world = await teamWorld();
      expect(await routeOf(world, world.rival)).toMatchObject({
        teamPayment: { priceCents: 40_000, amountCents: 40_000 },
        payments: 'available',
      });
    });

    test('is told the platform fee only when the price shows it to the payer', async () => {
      const absorbed = await teamWorld();
      expect((await routeOf(absorbed, absorbed.rival))!.teamPayment).not.toHaveProperty(
        'platformFeeCents',
      );
      const shown = await teamWorld({ feeShownToPayer: true });
      expect((await routeOf(shown, shown.rival))!.teamPayment).toEqual({
        priceCents: 40_000,
        amountCents: 42_000,
        platformFeeCents: 2_000,
      });
    });

    test.each([
      { name: 'absorbed', options: {}, amount: 40_000, fee: 2_000 },
      { name: 'shown', options: { feeShownToPayer: true }, amount: 42_000, fee: 2_000 },
      {
        name: 'the per-player floor of the whole minimum',
        options: { teamPriceCents: 1_000, feeShownToPayer: true },
        amount: 1_800,
        fee: 800,
      },
      {
        name: 'a minimum of one player',
        options: { teamPriceCents: 1_000, minimumRosterSize: 1, feeShownToPayer: true },
        amount: 1_200,
        fee: 200,
      },
    ])('is charged the amount the page named: $name', async ({ options, amount, fee }) => {
      const world = await teamWorld(options);
      const quote = (await routeOf(world, world.rival))!.teamPayment!;
      const registered = await register(world, world.rival);
      if (registered.status !== 'registered') throw new Error('There is no place');

      await world
        .as(world.rival)
        .action(api.payments.start, { kind: 'team', teamId: registered.teamId });

      expect(quote.amountCents).toBe(amount);
      const payment = await world.onlyPayment();
      expect(payment).toMatchObject({ teamId: registered.teamId, amount, status: 'pending' });
      expect(await world.calls()).toEqual([
        expect.objectContaining({ idempotencyKey: `checkout:${payment._id}`, amount, fee }),
      ]);
    });

    test('gets one team and one Checkout however often the press is sent', async () => {
      const world = await teamWorld();
      const answers = await Promise.allSettled([
        register(world, world.rival),
        register(world, world.rival),
        register(world, world.rival, 'Another Name'),
      ]);
      const registered = answers.flatMap((answer) =>
        answer.status === 'fulfilled' && answer.value.status === 'registered'
          ? [answer.value.teamId]
          : [],
      );
      expect(registered).toHaveLength(1);

      const start = () =>
        world.as(world.rival).action(api.payments.start, { kind: 'team', teamId: registered[0] });
      const urls = await Promise.all([start(), start()]);

      expect(new Set(urls.map(({ url }) => url)).size).toBe(1);
      const payment = await world.onlyPayment();
      expect(new Set((await world.calls()).map(({ idempotencyKey }) => idempotencyKey))).toEqual(
        new Set([`checkout:${payment._id}`]),
      );
    });

    test('keeps the team, still to pay, when payments close before the Checkout opens', async () => {
      const world = await teamWorld();
      const registered = await register(world, world.rival);
      if (registered.status !== 'registered') throw new Error('There is no place');
      await world.setAccountStatus('restricted');
      const target = { kind: 'team', teamId: registered.teamId } as const;
      expect(await refusal(world.as(world.rival).action(api.payments.start, target))).toEqual({
        code: 'payments_unavailable',
      });

      await world.setAccountStatus('active');
      expect(
        await world.as(world.rival).query(api.payments.teamPayment, { teamId: registered.teamId }),
      ).toMatchObject({ state: 'due', availability: 'available' });
      await world.as(world.rival).action(api.payments.start, target);
      expect((await world.onlyPayment()).teamId).toBe(registered.teamId);
    });

    test('joins the waitlist when there is no place, and nothing is charged', async () => {
      const world = await teamWorld();
      await setMaxTeams(world, 1);
      expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
      expect(await world.payments()).toEqual([]);
      expect(await world.calls()).toEqual([]);
    });
  });

  describe.each(CAUSES)('while the organization takes no payments: $cause', ({ stop }) => {
    test('the route says so, and a team that would take a place is refused with nothing written', async () => {
      const world = await teamWorld();
      await stop(world);
      const before = await written(world);
      expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
      expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
      expect(await written(world)).toEqual(before);
    });

    test('a team still joins the waitlist when there is no place', async () => {
      const world = await teamWorld();
      await setMaxTeams(world, 1);
      await stop(world);
      expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
    });

    test('a waiting team is not promoted, with nothing written', async () => {
      const world = await teamWorld();
      const entryId = await waitingWithRoom(world);
      await stop(world);
      const before = await written(world);
      expect(await refusal(promote(world, entryId))).toEqual(UNAVAILABLE);
      expect(await written(world)).toEqual(before);
    });
  });

  describe('who learns that an organization takes no payments', () => {
    test('a signed-out visitor is told neither the price nor the availability', async () => {
      const world = await teamWorld();
      expect(await registrationRoute(world.t, world)).toMatchObject({
        organizationName: 'Org A',
        teamPayment: null,
        payments: null,
      });
    });

    test('an admin of another organization is refused as before', async () => {
      const world = await teamWorld();
      const entryId = await waitingWithRoom(world);
      await world.setAccountStatus('restricted');
      const failure = await refusal(promote(world, entryId, world.foreignAdmin));
      expect(failure).not.toEqual(UNAVAILABLE);
      expect(failure).toBeInstanceOf(Error);
    });
  });

  describe('where payments are not configured', () => {
    beforeEach(() => {
      vi.stubEnv('IS_TEST', undefined);
      vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    });

    test('a team registers and a waiting team is promoted, with no Stripe call', async () => {
      const world = await teamWorld();
      const entryId = await waitingWithRoom(world);
      expect((await routeOf(world, world.stranger))!.payments).toBe('not_configured');
      await promote(world, entryId);
      await setMaxTeams(world, 3);
      expect(await register(world, world.stranger, 'Block Party')).toMatchObject({
        status: 'registered',
      });
      expect(await world.t.run((ctx) => ctx.db.query('testStripeCalls').collect())).toEqual([]);
    });
  });

  test('where payments are simulated, the route follows the account', async () => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('SITE_URL', STAGING_ORIGIN);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
    const world = await teamWorld();
    expect((await routeOf(world, world.rival))!.payments).toBe('available');
    await world.setAccountStatus('onboarding');
    expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
    expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
  });

  test('with no price, the route says nothing about payments, and takes teams without an account', async () => {
    const world = await teamWorld({ teamPriceCents: null });
    const entryId = await waitingWithRoom(world);
    await removeAccount(world);
    expect(await routeOf(world, world.stranger)).toMatchObject({
      teamPayment: null,
      payments: null,
    });
    await promote(world, entryId);
    await setMaxTeams(world, 3);
    expect(await register(world, world.stranger, 'Block Party')).toMatchObject({
      status: 'registered',
    });
  });
});

describe('a tournament with a team price', () => {
  const tournament = (options: PaymentWorldOptions = {}) =>
    paymentWorld({ parent: 'tournament', teamPriceCents: 8_000, ...options });

  /** What a tab opened before the waitlist sends. */
  const registerDirectly = ({ as }: PaymentWorld, who: Person, name = 'Net Results') =>
    as(who).mutation(api.teams.registerForTournament, { ...TOURNAMENT_SLUGS, name });

  test('charges a 2v2 team its price once, with the fee of two places', async () => {
    const world = await tournament();
    await world.start();

    const payment = await world.onlyPayment();
    expect(payment).toMatchObject({ count: 2, entriesCarried: 1, slotsCarried: 1 });
    expect(await world.calls()).toEqual([
      expect.objectContaining({
        operation: 'checkout.sessions.create',
        idempotencyKey: `checkout:${payment._id}`,
        amount: 8_000,
        fee: 400,
      }),
    ]);
  });

  test('refuses a place through the older registration too, with nothing written', async () => {
    const world = await tournament();
    await world.setAccountStatus('restricted');
    const before = await written(world);
    expect(await refusal(registerDirectly(world, world.rival))).toEqual(UNAVAILABLE);
    expect(await written(world)).toEqual(before);

    await world.setAccountStatus('active');
    expect(await registerDirectly(world, world.rival)).toMatchObject({
      teamId: expect.any(String) as string,
    });
  });

  test('names a taken name, or the captain’s own team, before it says that payments are closed', async () => {
    const world = await tournament();
    await world.setAccountStatus('restricted');
    for (const send of [register, registerDirectly]) {
      expect(await refusal(send(world, world.rival, 'Sand Sharks'))).toMatchObject({
        code: 'nameTaken',
      });
      expect(await refusal(send(world, world.captain))).toMatchObject({
        code: 'alreadyOnAnotherTeam',
      });
    }
  });

  test('says that payments are closed before it says that there is no room for a waiting team', async () => {
    const world = await tournament();
    const entryId = await waitingWithRoom(world);
    await setMaxTeams(world, 1);
    await world.setAccountStatus('restricted');
    expect(await refusal(promote(world, entryId))).toEqual(UNAVAILABLE);
    await world.setAccountStatus('active');
    expect(await refusal(promote(world, entryId))).toMatchObject({ code: 'noRoom' });
  });

  test('a waiting team that is promoted is charged nothing, and its captain then sees the price due', async () => {
    const world = await tournament();
    const entryId = await waitingWithRoom(world);
    await promote(world, entryId);

    const teams = await world.t.run((ctx) => ctx.db.query('teams').collect());
    const promoted = teams.find(({ captainUserId }) => captainUserId === world.rival.userId)!;
    expect(promoted.tournamentId).toBe(world.gulf);
    expect(await world.payments()).toEqual([]);
    expect(await world.calls()).toEqual([]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(
      await world.as(world.rival).query(api.payments.teamPayment, { teamId: promoted._id }),
    ).toMatchObject({ state: 'due', priceCents: 8_000, availability: 'available' });
  });

  test('says that the bracket is created before it says that payments are closed', async () => {
    const world = await tournament({ minimumRosterSize: 1 });
    const second = await world.addTeam(world.guardian, 'Dig Dynasty');
    const entryId = await waitingWithRoom(world);
    vi.setSystemTime(NOW + 5 * DAY);
    for (const teamId of [world.teamId, second]) {
      await world.as(world.admin).mutation(api.payments.markOffline, { teamId });
    }
    await world
      .as(world.admin)
      .mutation(api.tournamentGames.createBracket, { tournamentId: world.gulf });
    await world.setAccountStatus('restricted');
    expect(await refusal(promote(world, entryId))).toMatchObject({ code: 'bracketCreated' });
  });

  test('a tab opened before the deploy registers a team, whose player price is due', async () => {
    const world = await tournament({ teamPriceCents: null, playerPriceCents: 4_000 });
    const { teamId } = await registerDirectly(world, world.rival);
    const own = await world.as(world.rival).query(api.payments.playerPayments, { teamId: teamId });
    expect(own!.own).toMatchObject([{ state: 'due', amountCents: 4_000 }]);
  });

  test('refuses a place for a team whose players pay, through each registration, with nothing written', async () => {
    const world = await tournament({ teamPriceCents: null, playerPriceCents: 4_000 });
    await world.setAccountStatus('restricted');
    const before = await written(world);
    for (const send of [register, registerDirectly]) {
      expect(await refusal(send(world, world.rival))).toEqual(UNAVAILABLE);
    }
    expect(await written(world)).toEqual(before);
  });
});
