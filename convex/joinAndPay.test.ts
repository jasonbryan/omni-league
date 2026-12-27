/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import { insertFreeAgent, insertTeamInvite } from './lib/rosterWrites';
import {
  checkoutEvent,
  DAY,
  deliver,
  NOW,
  PARENTS,
  paymentWorld,
  promoteTeam as promote,
  registerTeam as register,
  registrationRoute,
  removeAccount,
  SEASON_SLUGS,
  setMaxTeams,
  stubPaymentEnv,
  waitingWithRoom,
  type PaymentWorld,
} from './paymentWorld.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

type Options = Parameters<typeof paymentWorld>[0];

const FREE = { teamPriceCents: null, minimumRosterSize: 4 } as const;
const PLAYER_PRICED = { ...FREE, playerPriceCents: 6_000 } as const;
const TEAM_PRICED = { teamPriceCents: 40_000, minimumRosterSize: 4 } as const;
const SPLIT = { ...TEAM_PRICED, playerPriceCents: 3_000 } as const;
/** Its team payment pays for the captain and one place. */
const SPLIT_ONE_SLOT = { ...SPLIT, minimumRosterSize: 2 } as const;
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

const routeOf = (world: PaymentWorld, who: Person) => registrationRoute(world.as(who), world);

async function inviteAnswer({ t }: PaymentWorld, token: string) {
  const answer = await t.query(api.teamInvites.getByToken, { token });
  if (answer.status !== 'valid') throw new Error('The invite is not usable');
  return answer;
}

/** Only a season has free agents. */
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
    tournaments: await ctx.db.query('tournaments').collect(),
    billedFees: await ctx.db.query('billedFees').collect(),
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

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(PARENTS)('what an entry that joins a %s team is charged', (parent) => {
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
      const world = await paymentWorld({ ...options, parent });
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
      const world = await paymentWorld({ ...options, parent });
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

describe.each(PARENTS)('an invitee to a %s team', (parent) => {
  test('who joins with a minor gets an entry for each, and the minor’s price stays due', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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
    const world = await paymentWorld({ ...SPLIT_ONE_SLOT, parent });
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
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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
    const world = await paymentWorld({ ...SPLIT, parent });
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
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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
});

test('an invite of a full season team is refused, with no entry and nothing to pay', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  const token = await inviteTo(world, world.guardian);
  await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { maxRosterSize: 2 }));
  const before = await written(world);
  expect(
    await refusal(accept(world, world.guardian, token, { minorName: 'Leo Ray' })),
  ).toMatchObject({ code: 'teamFull' });
  expect(await written(world)).toEqual(before);
});

test.each(PARENTS)('a minor added twice to a %s team is on it once', async (parent) => {
  const world = await paymentWorld({ ...PLAYER_PRICED, parent });
  await addMinor(world, world.captain);
  expect(await refusal(addMinor(world, world.captain))).toMatchObject({
    field: 'minorName',
    code: 'minorInSeason',
  });
  expect(await rostered(world)).toHaveLength(2);
});

describe.each(PARENTS)('a captain who registers a team in a %s with a player price', (parent) => {
  test.each([
    { name: 'absorbed', shown: false, quote: { priceCents: 6_000, amountCents: 6_000 } },
    {
      name: 'shown',
      shown: true,
      quote: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
    },
  ])('is charged what the page named for their own entry: $name', async ({ shown, quote }) => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent, feeShownToPayer: shown });
    expect(await routeOf(world, world.rival)).toMatchObject({
      teamPayment: null,
      playerPayment: quote,
      payments: 'available',
    });
    const registered = await register(world, world.rival);
    if (registered.status !== 'registered') throw new Error('There is no place');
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
    const world = await paymentWorld({ ...SPLIT, parent });
    expect(await routeOf(world, world.rival)).toMatchObject({
      teamPayment: { priceCents: 40_000 },
      playerPayment: null,
      payments: 'available',
    });
  });

  test('is told nothing about prices or payments while signed out', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    expect(await registrationRoute(world.t, world)).toMatchObject({
      teamPayment: null,
      playerPayment: null,
      payments: null,
    });
  });

  test('joins the waitlist when there is no place, and nothing is charged', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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

const CLOSED = PARENTS.flatMap((parent) => CAUSES.map((cause) => ({ parent, ...cause })));

describe.each(CLOSED)(
  'while the organization of a $parent takes no payments: $cause',
  ({ parent, stop }) => {
    test('nobody joins, is added, or is promoted, and nothing is written', async () => {
      const world = await paymentWorld({ ...PLAYER_PRICED, parent });
      const token = await inviteTo(world, world.player);
      const waitlistEntryId = await waitingWithRoom(world, { name: 'Late Lobsters', maximum: 3 });
      await stop(world);
      const before = await written(world);

      expect((await inviteAnswer(world, token)).payments).toBe('unavailable');
      expect(await refusal(accept(world, world.player, token))).toEqual(UNAVAILABLE);
      expect(await refusal(addMinor(world, world.captain))).toEqual(UNAVAILABLE);
      expect(await refusal(promote(world, waitlistEntryId))).toEqual(UNAVAILABLE);
      expect(await written(world)).toEqual(before);
    });

    test('no team registers, and nothing is written', async () => {
      const world = await paymentWorld({ ...PLAYER_PRICED, parent });
      await stop(world);
      const before = await written(world);
      expect((await routeOf(world, world.rival))!.payments).toBe('unavailable');
      expect(await refusal(register(world, world.rival))).toEqual(UNAVAILABLE);
      expect(await written(world)).toEqual(before);
    });

    test('a team still joins the waitlist when there is no place', async () => {
      const world = await paymentWorld({ ...PLAYER_PRICED, parent });
      await setMaxTeams(world, 1);
      await stop(world);
      expect(await register(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
    });
  },
);

describe.each(CAUSES)(
  'while the organization of a season takes no payments: $cause',
  ({ stop }) => {
    test('a free agent registers, and is not placed', async () => {
      const world = await paymentWorld(PLAYER_PRICED);
      const freeAgentId = await freeAgentOf(world, world.traveller);
      await stop(world);
      const before = await written(world);
      expect(await refusal(place(world, freeAgentId))).toEqual(UNAVAILABLE);
      expect(await written(world)).toEqual(before);
      expect(
        await world.as(world.stranger).mutation(api.freeAgents.register, SEASON_SLUGS),
      ).toMatchObject({ status: 'waiting' });
    });
  },
);

interface WayToJoin {
  way: string;
  enter: (world: PaymentWorld) => Promise<unknown>;
}

const PLACED_FREE_AGENT: WayToJoin = {
  way: 'a placed free agent',
  enter: async (world) => place(world, await freeAgentOf(world, world.traveller)),
};

describe.each(PARENTS)('while the organization of a %s takes no payments', (parent) => {
  test('a caller with no right to the team is refused as before, and learns nothing', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    const token = await inviteTo(world, world.player);
    const waitlistEntryId = await waitingWithRoom(world, { name: 'Late Lobsters', maximum: 3 });
    await world.setAccountStatus('restricted');

    expect(await refusal(accept(world, world.stranger, token))).toEqual({ code: 'emailMismatch' });
    expect(await refusal(accept(world, world.player, 'not-a-token'))).toEqual({ code: 'invalid' });
    for (const call of [
      addMinor(world, world.stranger),
      promote(world, waitlistEntryId, world.foreignAdmin),
    ]) {
      expect(await refusal(call)).not.toBeInstanceOf(ConvexError);
      expect(await refusal(call)).toBeInstanceOf(Error);
    }
  });

  const PAID_PLACE: WayToJoin[] = [
    {
      way: 'a player who accepts',
      enter: async (world) => accept(world, world.player, await inviteTo(world, world.player)),
    },
    { way: 'a minor', enter: (world) => addMinor(world, world.captain) },
    ...(parent === 'season' ? [PLACED_FREE_AGENT] : []),
  ];

  test.each(PAID_PLACE)(
    '$way takes the place a team payment has paid for, and no more',
    async ({ enter }) => {
      const world = await paymentWorld({ ...SPLIT_ONE_SLOT, parent });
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
      if (parent === 'season') {
        const freeAgentId = await freeAgentOf(world, world.stranger);
        expect(await refusal(place(world, freeAgentId))).toEqual(UNAVAILABLE);
      }
    },
  );

  test('one paid place takes one of two entries, and an invite for both writes nothing', async () => {
    const world = await paymentWorld({ ...SPLIT_ONE_SLOT, parent });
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
    const world = await paymentWorld({ ...SPLIT, parent });
    await payForTeam(world);
    await world.setAccountStatus('restricted');
    const token = await inviteTo(world, world.guardian);
    expect((await inviteAnswer(world, token)).playerPayment!.freePrepaidSlots).toBe(2);
    const joined = await accept(world, world.guardian, token, { minorName: 'Leo Ray' });
    expect(await assessmentOf(world, joined.rosterEntryId!)).toBe('prepaid_slot');
    expect(await assessmentOf(world, joined.minorRosterEntryId!)).toBe('prepaid_slot');
  });

  test.each([
    { name: 'only a team price', options: TEAM_PRICED },
    { name: 'no price', options: FREE },
  ])('a team with $name takes players, and its invite says nothing', async ({ options }) => {
    const world = await paymentWorld({ ...options, parent });
    const token = await inviteTo(world, world.player);
    await removeAccount(world);
    expect(await inviteAnswer(world, token)).toMatchObject({ playerPayment: null, payments: null });
    await accept(world, world.player, token);
    await addMinor(world, world.captain);
    if (parent === 'season') await place(world, await freeAgentOf(world, world.traveller));
    expect(await rostered(world)).toHaveLength(parent === 'season' ? 4 : 3);
  });
});

test('a free agent is placed only by the season’s own organizers while no payments are taken', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  const freeAgentId = await freeAgentOf(world, world.traveller);
  await world.setAccountStatus('restricted');
  for (const who of [world.foreignAdmin, world.captain]) {
    const failure = await refusal(place(world, freeAgentId, who));
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ConvexError);
  }
});

test.each(PARENTS)(
  'an invite to a %s team names no account status, id, or requirement',
  async (parent) => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    await world.setAccountStatus('restricted');
    const answer = await inviteAnswer(world, await inviteTo(world, world.player));
    expect(answer.playerPayment).toEqual({
      priceCents: 6_000,
      amountCents: 6_000,
      freePrepaidSlots: 0,
      teamPaymentInProgress: false,
    });
    expect(JSON.stringify(answer)).not.toMatch(/acct_|restricted|requirement/i);
  },
);

test.each(PARENTS)(
  'someone whose only entry on a %s team is a minor’s is quoted the next entry',
  async (parent) => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    await world.join(world.guardian, 'Leo Ray');
    expect((await world.playerPayments(world.guardian))!.newEntry).toMatchObject({
      amountCents: 6_000,
    });
    expect((await world.playerPayments(world.admin))!.newEntry).toBeNull();
  },
);

describe.each(PARENTS)('for a %s on a deployment with no Stripe key', (parent) => {
  const onPreview = () => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
  };

  test('a preview adds people as with no price, with no Stripe call', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    const token = await inviteTo(world, world.player);
    const waitlistEntryId = await waitingWithRoom(world, { name: 'Late Lobsters', maximum: 3 });
    onPreview();
    expect((await inviteAnswer(world, token)).payments).toBe('not_configured');
    await accept(world, world.player, token);
    await addMinor(world, world.captain);
    if (parent === 'season') await place(world, await freeAgentOf(world, world.traveller));
    await promote(world, waitlistEntryId);
    expect(await register(world, world.stranger)).toMatchObject({ status: 'registered' });
    expect(await rostered(world)).toHaveLength(parent === 'season' ? 4 : 3);
    expect(await world.t.run((ctx) => ctx.db.query('testStripeCalls').collect())).toEqual([]);
  });

  test('staging, where payments are simulated, follows the account', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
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
