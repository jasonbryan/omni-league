/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import { registerTeamOrJoinWaitlist } from './lib/rosterWrites';
import { NOW, paymentWorld, stubPaymentEnv, type PaymentWorld } from './paymentWorld.setup';
import type { Person } from './tournamentWorld.setup';

const SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };
const UNAVAILABLE = { code: 'payments_unavailable', organizationName: 'Org A' };

const routeOf = ({ as }: PaymentWorld, who: Person) =>
  as(who).query(api.seasons.getForRegistration, SLUGS);

const register = ({ as }: PaymentWorld, who: Person, name = 'Net Results') =>
  as(who).mutation(api.teams.register, { ...SLUGS, name });

const promote = (
  { as, admin }: PaymentWorld,
  waitlistEntryId: Id<'waitlistEntries'>,
  who: Person = admin,
) => as(who).mutation(api.waitlist.promote, { waitlistEntryId });

const setMaxTeams = ({ t, season }: PaymentWorld, maxTeams: number) =>
  t.run((ctx) => ctx.db.patch('seasons', season, { maxTeams }));

const removeAccount = ({ t, a }: PaymentWorld) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query('connectedAccounts')
      .withIndex('by_organizationId', (q) => q.eq('organizationId', a))
      .unique();
    await ctx.db.delete('connectedAccounts', row!._id);
  });

/** Every row a registration or a promotion writes. */
const written = ({ t }: PaymentWorld) =>
  t.run(async (ctx) => ({
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    waitlistEntries: await ctx.db.query('waitlistEntries').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    payments: await ctx.db.query('payments').collect(),
  }));

/** The rival's team waits for a place, and the season then has room for it. */
async function waitingWithRoom(world: PaymentWorld): Promise<Id<'waitlistEntries'>> {
  await setMaxTeams(world, 1);
  const entryId = await world.t.run(async (ctx) => {
    await registerTeamOrJoinWaitlist(ctx, (await ctx.db.get('seasons', world.season))!, {
      name: 'Net Results',
      captainUserId: world.rival.userId,
    });
    return (await ctx.db.query('waitlistEntries').unique())!._id;
  });
  await setMaxTeams(world, 2);
  return entryId;
}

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

describe('a captain who registers a team in a season with a team price', () => {
  test('is told the price of a new team, and that payments are open', async () => {
    const world = await paymentWorld();
    expect(await routeOf(world, world.rival)).toMatchObject({
      teamPayment: { priceCents: 40_000, amountCents: 40_000 },
      payments: 'available',
    });
  });

  test('is told the platform fee only when the season shows it to the payer', async () => {
    const absorbed = await paymentWorld();
    expect((await routeOf(absorbed, absorbed.rival))!.teamPayment).not.toHaveProperty(
      'platformFeeCents',
    );
    const shown = await paymentWorld({ feeShownToPayer: true });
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
    const world = await paymentWorld(options);
    const quote = (await routeOf(world, world.rival))!.teamPayment!;
    const registered = await register(world, world.rival);
    if (registered.status !== 'registered') throw new Error('The season is full');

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
    const world = await paymentWorld();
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
    const world = await paymentWorld();
    const registered = await register(world, world.rival);
    if (registered.status !== 'registered') throw new Error('The season is full');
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

  test('joins the waitlist of a full season, and nothing is charged', async () => {
    const world = await paymentWorld();
    await setMaxTeams(world, 1);
    expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
    expect(await world.payments()).toEqual([]);
    expect(await world.calls()).toEqual([]);
  });
});

describe.each(CAUSES)('while the organization takes no payments: $cause', ({ stop }) => {
  test('the route says so, and a team that would take a place is refused with nothing written', async () => {
    const world = await paymentWorld();
    await stop(world);
    const before = await written(world);
    expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
    expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
    expect(await written(world)).toEqual(before);
  });

  test('a team still joins the waitlist of a full season', async () => {
    const world = await paymentWorld();
    await setMaxTeams(world, 1);
    await stop(world);
    expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
  });

  test('a waiting team is not promoted, with nothing written', async () => {
    const world = await paymentWorld();
    const entryId = await waitingWithRoom(world);
    await stop(world);
    const before = await written(world);
    expect(await refusal(promote(world, entryId))).toEqual(UNAVAILABLE);
    expect(await written(world)).toEqual(before);
  });
});

describe('who learns that an organization takes no payments', () => {
  test('a signed-out visitor is told neither the price nor the availability', async () => {
    const world = await paymentWorld();
    expect(await world.t.query(api.seasons.getForRegistration, SLUGS)).toMatchObject({
      seasonName: 'Summer 2030',
      teamPayment: null,
      payments: null,
    });
  });

  test('an admin of another organization is refused as before', async () => {
    const world = await paymentWorld();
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
    const world = await paymentWorld();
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
  const world = await paymentWorld();
  expect((await routeOf(world, world.rival))!.payments).toBe('available');
  await world.setAccountStatus('onboarding');
  expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
  expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
});

test('a season with no team price says nothing about payments, and takes teams without an account', async () => {
  const world = await paymentWorld({ teamPriceCents: null });
  const entryId = await waitingWithRoom(world);
  await removeAccount(world);
  expect(await routeOf(world, world.stranger)).toMatchObject({ teamPayment: null, payments: null });
  await promote(world, entryId);
  await setMaxTeams(world, 3);
  expect(await register(world, world.stranger, 'Block Party')).toMatchObject({
    status: 'registered',
  });
});
