/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import { insertFreeAgent, insertTeamInvite, registerTeamOrJoinWaitlist } from './lib/rosterWrites';
import {
  checkoutEvent,
  DAY,
  deliver,
  NOW,
  paymentWorld,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

type Options = Parameters<typeof paymentWorld>[0];

const PLAYER_PRICED = { teamPriceCents: null, playerPriceCents: 6_000 } as const;
const SPLIT = { teamPriceCents: 40_000, playerPriceCents: 3_000 } as const;
/** Its team payment pays for the captain and one place. */
const SPLIT_ONE_SLOT = { ...SPLIT, minimumRosterSize: 2 } as const;
const SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };
const UNAVAILABLE = { code: 'payments_unavailable', organizationName: 'Org A' };

async function inviteTo({ t, teamId, captain }: PaymentWorld, who: Person): Promise<string> {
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

const accept = (
  { as }: PaymentWorld,
  who: Person,
  token: string,
  choices: { joinSelf?: boolean; minorName?: string } = {},
) => as(who).mutation(api.teamInvites.accept, { token, ...choices });

const addMinor = ({ as, teamId }: PaymentWorld, who: Person, minorName = 'Leo Ray') =>
  as(who).mutation(api.rosterEntries.addMinor, { teamId, minorName });

const register = ({ as }: PaymentWorld, who: Person, name = 'Net Results') =>
  as(who).mutation(api.teams.register, { ...SLUGS, name });

const routeOf = ({ as }: PaymentWorld, who: Person) =>
  as(who).query(api.seasons.getForRegistration, SLUGS);

async function inviteAnswer({ t }: PaymentWorld, token: string) {
  const answer = await t.query(api.teamInvites.getByToken, { token });
  if (answer.status !== 'valid') throw new Error('The invite is not usable');
  return answer;
}

const freeAgentOf = ({ t, season }: PaymentWorld, who: Person): Promise<Id<'freeAgents'>> =>
  t.run(
    async (ctx) =>
      (await insertFreeAgent(ctx, (await ctx.db.get('seasons', season))!, who.userId))._id,
  );

const place = (
  { as, teamId, admin }: PaymentWorld,
  freeAgentId: Id<'freeAgents'>,
  who: Person = admin,
) => as(who).mutation(api.freeAgents.place, { freeAgentId, teamId });

const promote = (
  { as, admin }: PaymentWorld,
  waitlistEntryId: Id<'waitlistEntries'>,
  who: Person = admin,
) => as(who).mutation(api.waitlist.promote, { waitlistEntryId });

const setMaxTeams = ({ t, season }: PaymentWorld, maxTeams: number) =>
  t.run((ctx) => ctx.db.patch('seasons', season, { maxTeams }));

/** The rival's team waits for a place, and the season then has room for it. */
async function waitingWithRoom(world: PaymentWorld): Promise<Id<'waitlistEntries'>> {
  await setMaxTeams(world, 1);
  const entryId = await world.t.run(async (ctx) => {
    await registerTeamOrJoinWaitlist(ctx, (await ctx.db.get('seasons', world.season))!, {
      name: 'Late Lobsters',
      captainUserId: world.rival.userId,
    });
    return (await ctx.db.query('waitlistEntries').unique())!._id;
  });
  await setMaxTeams(world, 3);
  return entryId;
}

async function payForTeam(world: PaymentWorld): Promise<void> {
  await world.start();
  await deliver(world, checkoutEvent(await newest(world), 'completed'));
}

const newest = async (world: PaymentWorld) => (await world.payments()).at(-1)!;

const lastCall = async (world: PaymentWorld) => (await world.calls()).at(-1)!;

const rostered = ({ t, teamId }: PaymentWorld) =>
  t.run(async (ctx) =>
    (await ctx.db.query('rosterEntries').collect())
      .filter((entry) => entry.teamId === teamId && entry.status === 'rostered')
      .map(({ _id }) => _id),
  );

const assessmentOf = ({ t }: PaymentWorld, entryId: Id<'rosterEntries'>) =>
  t.run(
    async (ctx) =>
      (await ctx.db.query('feeAssessments').collect()).find(
        ({ rosterEntryId }) => rosterEntryId === entryId,
      )?.status ?? 'none',
  );

/** Every row that joining, adding, registering, placing, or promoting writes. */
const written = ({ t }: PaymentWorld) =>
  t.run(async (ctx) => ({
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    teamInvites: await ctx.db.query('teamInvites').collect(),
    freeAgents: await ctx.db.query('freeAgents').collect(),
    waitlistEntries: await ctx.db.query('waitlistEntries').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    payments: await ctx.db.query('payments').collect(),
    feeAssessments: await ctx.db.query('feeAssessments').collect(),
  }));

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? failure.data : failure;
}

const removeAccount = ({ t, a }: PaymentWorld) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query('connectedAccounts')
      .withIndex('by_organizationId', (q) => q.eq('organizationId', a))
      .unique();
    await ctx.db.delete('connectedAccounts', row!._id);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('what an entry that joins a team is charged', () => {
  const PRICES: {
    name: string;
    options: Options;
    teamPaid?: boolean;
    kind?: Doc<'payments'>['kind'];
    amount: number;
    fee: number;
    shownFee?: number;
  }[] = [
    { name: 'an absorbed fee', options: PLAYER_PRICED, amount: 6_000, fee: 300 },
    {
      name: 'a shown fee',
      options: { ...PLAYER_PRICED, feeShownToPayer: true },
      amount: 6_300,
      fee: 300,
      shownFee: 300,
    },
    {
      name: 'a place the team payment has paid for',
      options: { ...SPLIT, feeShownToPayer: true },
      teamPaid: true,
      amount: 3_150,
      fee: 150,
      shownFee: 150,
    },
    {
      name: 'a place past those the team payment has paid for',
      options: { ...SPLIT, feeShownToPayer: true, minimumRosterSize: 1 },
      teamPaid: true,
      kind: 'late_addition',
      amount: 3_200,
      fee: 200,
      shownFee: 200,
    },
    {
      name: 'a place on a team that has not started to pay',
      options: { ...SPLIT, feeShownToPayer: true },
      amount: 3_200,
      fee: 200,
      shownFee: 200,
    },
  ];

  test.each(PRICES)(
    'the invite names the amount of the Checkout: $name',
    async ({ options, teamPaid, kind = 'player', amount, fee, shownFee }) => {
      const world = await paymentWorld(options);
      if (teamPaid) await payForTeam(world);
      const token = await inviteTo(world, world.player);
      const { playerPayment, payments } = await inviteAnswer(world, token);
      expect(payments).toBe('available');
      expect(playerPayment!.amountCents).toBe(amount);
      expect(playerPayment!.platformFeeCents).toBe(shownFee);

      const { rosterEntryId } = await accept(world, world.player, token);
      await world.startPlayer(world.player, rosterEntryId!);

      const payment = await newest(world);
      expect(payment).toMatchObject({ kind, rosterEntryId, amount });
      expect(await lastCall(world)).toMatchObject({
        idempotencyKey: `checkout:${payment._id}`,
        amount,
        fee,
      });
    },
  );

  test.each(PRICES)(
    'the team page names the amount of the Checkout for a minor: $name',
    async ({ options, teamPaid, kind = 'player', amount, fee, shownFee }) => {
      const world = await paymentWorld(options);
      if (teamPaid) await payForTeam(world);
      const { newEntry } = (await world.playerPayments(world.captain))!;
      expect(newEntry!.amountCents).toBe(amount);
      expect(newEntry!.platformFeeCents).toBe(shownFee);

      const { rosterEntryId } = await addMinor(world, world.captain);
      await world.startPlayer(world.captain, rosterEntryId);

      expect(await newest(world)).toMatchObject({ kind, rosterEntryId, amount });
      expect(await lastCall(world)).toMatchObject({ amount, fee });
    },
  );
});

describe('an invitee', () => {
  test('who joins with a minor gets an entry for each, and the minor’s price stays due', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.guardian);
    const joined = await accept(world, world.guardian, token, { minorName: 'Leo Ray' });
    expect(new Set(await rostered(world))).toEqual(
      new Set([
        await world.entryOf(world.captain),
        joined.rosterEntryId,
        joined.minorRosterEntryId,
      ]),
    );
    await world.startPlayer(world.guardian, joined.rosterEntryId!);

    expect((await world.onlyPayment()).rosterEntryId).toBe(joined.rosterEntryId);
    expect((await world.playerPayments(world.guardian))!.own).toMatchObject([
      { rosterEntryId: joined.rosterEntryId, state: 'pending' },
      { rosterEntryId: joined.minorRosterEntryId, state: 'due', minorName: 'Leo Ray' },
    ]);
  });

  test('who joins with a minor takes the last paid place, so the price they saw is theirs', async () => {
    const world = await paymentWorld(SPLIT_ONE_SLOT);
    await payForTeam(world);
    const token = await inviteTo(world, world.guardian);
    const quote = (await inviteAnswer(world, token)).playerPayment!;
    expect(quote.freePrepaidSlots).toBe(1);
    const joined = await accept(world, world.guardian, token, { minorName: 'Leo Ray' });

    expect(await assessmentOf(world, joined.rosterEntryId!)).toBe('prepaid_slot');
    expect(await assessmentOf(world, joined.minorRosterEntryId!)).toBe('none');
    await world.startPlayer(world.guardian, joined.rosterEntryId!);
    expect(await newest(world)).toMatchObject({ count: 0, amount: quote.amountCents });
  });

  test('who adds only a minor pays for the minor', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.guardian);
    const joined = await accept(world, world.guardian, token, {
      joinSelf: false,
      minorName: 'Leo Ray',
    });
    expect(joined.rosterEntryId).toBeNull();
    await world.startPlayer(world.guardian, joined.minorRosterEntryId!);
    expect((await world.onlyPayment()).rosterEntryId).toBe(joined.minorRosterEntryId);
  });

  test('is told to wait while the team’s own payment may pay for the place', async () => {
    const world = await paymentWorld(SPLIT);
    const token = await inviteTo(world, world.player);
    await world.start();
    expect((await inviteAnswer(world, token)).playerPayment).toMatchObject({
      freePrepaidSlots: 0,
      teamPaymentInProgress: true,
    });
    expect((await world.playerPayments(world.captain))!.newEntry).toMatchObject({
      teamPaymentInProgress: true,
    });
    const { rosterEntryId } = await accept(world, world.player, token);
    expect(await refusal(world.startPlayer(world.player, rosterEntryId!))).toEqual({
      code: 'payment_in_progress',
    });
  });

  test('is on the team once and has one Checkout however often each step is sent', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.player);
    const answers = await Promise.allSettled([
      accept(world, world.player, token),
      accept(world, world.player, token),
    ]);
    const joined = answers.flatMap((answer) =>
      answer.status === 'fulfilled' ? [answer.value.rosterEntryId!] : [],
    );
    expect(joined).toHaveLength(1);
    expect(await refusal(accept(world, world.player, token))).toEqual({ code: 'invalid' });
    expect(await rostered(world)).toHaveLength(2);

    const urls = await Promise.all([
      world.startPlayer(world.player, joined[0]),
      world.startPlayer(world.player, joined[0]),
    ]);
    expect(new Set(urls.map(({ url }) => url)).size).toBe(1);
    const { _id } = await world.onlyPayment();
    expect(new Set((await world.calls()).map(({ idempotencyKey }) => idempotencyKey))).toEqual(
      new Set([`checkout:${_id}`]),
    );
  });

  test('stays on the team and pays later when the Checkout does not open, or expires', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { rosterEntryId } = await accept(
      world,
      world.player,
      await inviteTo(world, world.player),
    );
    const start = () => world.startPlayer(world.player, rosterEntryId!);
    const own = async () => (await world.playerPayments(world.player))!.own;
    await world.setAccountStatus('restricted');
    expect(await refusal(start())).toEqual({ code: 'payments_unavailable' });
    expect(await own()).toMatchObject([{ rosterEntryId, state: 'due' }]);

    await world.setAccountStatus('active');
    await start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'expired'));
    expect(await own()).toMatchObject([{ rosterEntryId, state: 'due' }]);
    await start();
    expect((await world.payments()).map(({ status }) => status)).toEqual(['expired', 'pending']);
  });

  test('of a full team is refused, with no entry and nothing to pay', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.guardian);
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { maxRosterSize: 2 }));
    const before = await written(world);
    expect(
      await refusal(accept(world, world.guardian, token, { minorName: 'Leo Ray' })),
    ).toMatchObject({ code: 'teamFull' });
    expect(await written(world)).toEqual(before);
  });
});

test('a minor added twice is on the team once', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  await addMinor(world, world.captain);
  expect(await refusal(addMinor(world, world.captain))).toMatchObject({
    field: 'minorName',
    code: 'minorInSeason',
  });
  expect(await rostered(world)).toHaveLength(2);
});

describe('a captain who registers a team in a season with a player price', () => {
  test.each([
    { name: 'absorbed', shown: false, quote: { priceCents: 6_000, amountCents: 6_000 } },
    {
      name: 'shown',
      shown: true,
      quote: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
    },
  ])('is charged what the page named for their own entry: $name', async ({ shown, quote }) => {
    const world = await paymentWorld({ ...PLAYER_PRICED, feeShownToPayer: shown });
    expect(await routeOf(world, world.rival)).toMatchObject({
      teamPayment: null,
      playerPayment: quote,
      payments: 'available',
    });
    const registered = await register(world, world.rival);
    if (registered.status !== 'registered') throw new Error('The season is full');
    await world.startPlayer(world.rival, registered.rosterEntryId);

    expect(await world.onlyPayment()).toMatchObject({
      teamId: registered.teamId,
      rosterEntryId: registered.rosterEntryId,
      payerUserId: world.rival.userId,
      amount: quote.amountCents,
    });
    expect(await lastCall(world)).toMatchObject({ amount: quote.amountCents, fee: 300 });
  });

  test('pays the team price first where there is one, so the player price is not quoted', async () => {
    const world = await paymentWorld(SPLIT);
    expect(await routeOf(world, world.rival)).toMatchObject({
      teamPayment: { priceCents: 40_000 },
      playerPayment: null,
      payments: 'available',
    });
  });

  test('is told nothing about prices or payments while signed out', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    expect(await world.t.query(api.seasons.getForRegistration, SLUGS)).toMatchObject({
      teamPayment: null,
      playerPayment: null,
      payments: null,
    });
  });

  test('joins the waitlist of a full season, and nothing is charged', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await setMaxTeams(world, 1);
    expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
    expect(await world.payments()).toEqual([]);
  });
});

const withStatus = (status: ConnectedAccountStatus) => (world: PaymentWorld) =>
  world.setAccountStatus(status);

const CAUSES: { cause: string; stop: (world: PaymentWorld) => unknown }[] = [
  { cause: 'no account', stop: removeAccount },
  { cause: 'an account in onboarding', stop: withStatus('onboarding') },
  { cause: 'a restricted account', stop: withStatus('restricted') },
  {
    cause: 'no key on a deployment that is not a preview',
    stop: () => vi.stubEnv('IS_TEST', undefined),
  },
];

describe.each(CAUSES)('while the organization takes no payments: $cause', ({ stop }) => {
  test('nobody joins, is added, is placed, or is promoted, and nothing is written', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.player);
    const freeAgentId = await freeAgentOf(world, world.traveller);
    const waitlistEntryId = await waitingWithRoom(world);
    await stop(world);
    const before = await written(world);

    expect((await inviteAnswer(world, token)).payments).toBe('unavailable');
    expect(await refusal(accept(world, world.player, token))).toEqual(UNAVAILABLE);
    expect(await refusal(addMinor(world, world.captain))).toEqual(UNAVAILABLE);
    expect(await refusal(place(world, freeAgentId))).toEqual(UNAVAILABLE);
    expect(await refusal(promote(world, waitlistEntryId))).toEqual(UNAVAILABLE);
    expect(await written(world)).toEqual(before);
  });

  test('no team registers, and nothing is written', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await stop(world);
    const before = await written(world);
    expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
    expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
    expect(await written(world)).toEqual(before);
  });

  test('a team still joins the waitlist of a full season, and a free agent still registers', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await setMaxTeams(world, 1);
    await stop(world);
    expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
    expect(await world.as(world.stranger).mutation(api.freeAgents.register, SLUGS)).toMatchObject({
      status: 'waiting',
    });
  });
});

describe('while the organization takes no payments', () => {
  test('a caller with no right to the team is refused as before, and learns nothing', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.player);
    const freeAgentId = await freeAgentOf(world, world.traveller);
    const waitlistEntryId = await waitingWithRoom(world);
    await world.setAccountStatus('restricted');

    expect(await refusal(accept(world, world.stranger, token))).toEqual({ code: 'emailMismatch' });
    expect(await refusal(accept(world, world.player, 'not-a-token'))).toEqual({ code: 'invalid' });
    for (const call of [
      addMinor(world, world.stranger),
      place(world, freeAgentId, world.foreignAdmin),
      place(world, freeAgentId, world.captain),
      promote(world, waitlistEntryId, world.foreignAdmin),
    ]) {
      expect(await refusal(call)).not.toBeInstanceOf(ConvexError);
      expect(await refusal(call)).toBeInstanceOf(Error);
    }
  });

  const PAID_PLACE: {
    way: string;
    enter: (world: PaymentWorld) => Promise<unknown>;
  }[] = [
    {
      way: 'a player who accepts',
      enter: async (world) => accept(world, world.player, await inviteTo(world, world.player)),
    },
    { way: 'a minor', enter: (world) => addMinor(world, world.captain) },
    {
      way: 'a placed free agent',
      enter: async (world) => place(world, await freeAgentOf(world, world.traveller)),
    },
  ];

  test.each(PAID_PLACE)(
    '$way takes the place a team payment has paid for, and no more',
    async ({ enter }) => {
      const world = await paymentWorld(SPLIT_ONE_SLOT);
      await payForTeam(world);
      await world.setAccountStatus('restricted');
      await enter(world);
      const entryId = (await rostered(world)).at(-1)!;
      expect(await assessmentOf(world, entryId)).toBe('prepaid_slot');
      expect((await world.playerPayments(world.captain))!.rows).toContainEqual({
        rosterEntryId: entryId,
        state: 'due',
      });

      const token = await inviteTo(world, world.guardian);
      expect((await inviteAnswer(world, token)).playerPayment!.freePrepaidSlots).toBe(0);
      expect(await refusal(accept(world, world.guardian, token))).toEqual(UNAVAILABLE);
      expect(await refusal(addMinor(world, world.captain, 'Maya Ray'))).toEqual(UNAVAILABLE);
      expect(await refusal(place(world, await freeAgentOf(world, world.stranger)))).toEqual(
        UNAVAILABLE,
      );
    },
  );

  test('one paid place takes one of two entries, and an invite for both writes nothing', async () => {
    const world = await paymentWorld(SPLIT_ONE_SLOT);
    await payForTeam(world);
    await world.setAccountStatus('restricted');
    const token = await inviteTo(world, world.guardian);
    const before = await written(world);
    expect(await refusal(accept(world, world.guardian, token, { minorName: 'Leo Ray' }))).toEqual(
      UNAVAILABLE,
    );
    expect(await written(world)).toEqual(before);
    await accept(world, world.guardian, token, { joinSelf: false, minorName: 'Leo Ray' });
  });

  test('two paid places take a person and their minor', async () => {
    const world = await paymentWorld(SPLIT);
    await payForTeam(world);
    await world.setAccountStatus('restricted');
    const token = await inviteTo(world, world.guardian);
    expect((await inviteAnswer(world, token)).playerPayment!.freePrepaidSlots).toBe(2);
    const joined = await accept(world, world.guardian, token, { minorName: 'Leo Ray' });
    expect(await assessmentOf(world, joined.rosterEntryId!)).toBe('prepaid_slot');
    expect(await assessmentOf(world, joined.minorRosterEntryId!)).toBe('prepaid_slot');
  });

  test.each([
    { name: 'only a team price', options: {} },
    { name: 'no price', options: { teamPriceCents: null } },
  ])('a team in a season with $name takes players, and its invite says nothing', async (season) => {
    const world = await paymentWorld(season.options);
    const token = await inviteTo(world, world.player);
    const freeAgentId = await freeAgentOf(world, world.traveller);
    await removeAccount(world);
    expect(await inviteAnswer(world, token)).toMatchObject({ playerPayment: null, payments: null });
    await accept(world, world.player, token);
    await addMinor(world, world.captain);
    await place(world, freeAgentId);
    expect(await rostered(world)).toHaveLength(4);
  });
});

test('an invite names no account status, id, or requirement', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  await world.setAccountStatus('restricted');
  const answer = await inviteAnswer(world, await inviteTo(world, world.player));
  expect(answer.playerPayment).toEqual({
    priceCents: 6_000,
    amountCents: 6_000,
    freePrepaidSlots: 0,
    teamPaymentInProgress: false,
  });
  expect(JSON.stringify(answer)).not.toMatch(/acct_|restricted|requirement/i);
});

test('someone whose only entry is a minor’s is quoted the next entry', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  await world.join(world.guardian, 'Leo Ray');
  expect((await world.playerPayments(world.guardian))!.newEntry).toMatchObject({
    amountCents: 6_000,
  });
  expect((await world.playerPayments(world.admin))!.newEntry).toBeNull();
});

describe('on a deployment with no Stripe key', () => {
  const onPreview = () => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
  };

  test('a preview adds people as in a free season, with no Stripe call', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.player);
    const freeAgentId = await freeAgentOf(world, world.traveller);
    const waitlistEntryId = await waitingWithRoom(world);
    onPreview();
    expect((await inviteAnswer(world, token)).payments).toBe('not_configured');
    await accept(world, world.player, token);
    await addMinor(world, world.captain);
    await place(world, freeAgentId);
    await promote(world, waitlistEntryId);
    expect(await register(world, world.stranger)).toMatchObject({ status: 'registered' });
    expect(await rostered(world)).toHaveLength(4);
    expect(await world.t.run((ctx) => ctx.db.query('testStripeCalls').collect())).toEqual([]);
  });

  test('staging, where payments are simulated, follows the account', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const token = await inviteTo(world, world.player);
    onPreview();
    vi.stubEnv('SITE_URL', STAGING_ORIGIN);
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
    expect((await inviteAnswer(world, token)).payments).toBe('available');
    await world.setAccountStatus('onboarding');
    expect((await inviteAnswer(world, token)).payments).toBe('unavailable');
    expect(await refusal(accept(world, world.player, token))).toEqual(UNAVAILABLE);
  });
});
