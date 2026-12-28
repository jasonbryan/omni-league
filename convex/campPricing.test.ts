/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertCampRegistration } from './lib/campRegistrationWrites';
import { insertCampWaitlistEntry } from './lib/campWaitlistWrites';
import { insertDraftCamp, insertTenant } from './lib/tenantWrites';
import { connectAccount } from './paymentWorld.setup';
import schema from './schema';
import { modules } from './test.setup';

const NOW = Date.UTC(2027, 4, 1, 12, 0, 0);
const COPIED = { feePercentBps: 500, feeFloorCents: 200, feeShownToPayer: false };
const NEW_SETTINGS = { feePercentBps: 700, feeFloorCents: 300, feeShownToPayer: true };
const LOCKED = {
  code: 'prices_locked',
  message: "The price can't change after someone has registered.",
};
const SELF = { kind: 'self' as const };
const SLUGS = { orgSlug: 'org-a', campSlug: 'junior-camp' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv('IS_TEST', 'true');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function changeSettings() {
  vi.stubEnv('APPLICATION_FEE_PERCENT_BPS', '700');
  vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '300');
  vi.stubEnv('APPLICATION_FEE_SHOWN_TO_PAYER', 'true');
}
const unsetSettings = () => vi.stubEnv('IS_TEST', undefined);

const WEEK_1 = {
  name: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  places: 20,
  registrationDeadline: '2027-07-01',
};
const WEEK_2 = {
  ...WEEK_1,
  name: 'Week 2',
  startDate: '2027-07-12',
  endDate: '2027-07-16',
  registrationDeadline: '2027-07-08',
};

/** A draft camp with Week 1 and Week 2, neither with a price. */
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenant = (name: string, slug: string) =>
      insertTenant(ctx, {
        organization: { name, slug },
        locations: [{ name: `${name} Field`, address: '1 Field St' }],
        leagues: [],
      });
    const organizationA = await tenant('Org A', 'org-a');
    const organizationB = await tenant('Org B', 'org-b');
    const camp = async (name: string, slug: string) => {
      const location = (await ctx.db.query('locations').collect()).find(
        ({ organizationId }) => organizationId === organizationA,
      )!;
      const campId = await insertDraftCamp(ctx, organizationA, {
        name,
        slug,
        sport: 'beachVolleyball',
        locationIds: [location._id],
        minimumAge: 9,
        maximumAge: 99,
      });
      return (await ctx.db.get('camps', campId))!;
    };
    const { _id: campId, programId } = await camp('Junior Camp', SLUGS.campSlug);
    const other = await camp('Fall Camp', 'fall-camp');
    const member = async (
      authUserId: string,
      organizationId?: Id<'organizations'>,
      programIds?: Id<'programs'>[],
    ) => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (organizationId) {
        await ctx.db.insert('memberships', {
          userId,
          organizationId,
          role: programIds ? 'leagueOrganizer' : 'orgAdmin',
          leagueIds: [],
          ...(programIds && { programIds }),
        });
      }
      return userId;
    };
    await member('admin', organizationA);
    await member('assigned', organizationA, [programId]);
    await member('unassigned', organizationA, [other.programId]);
    await member('other-admin', organizationB);
    const registrantId = await member('registrant');
    return { organizationA, campId, registrantId };
  });
  const as = (authUserId: string) =>
    t.withIdentity({
      subject: authUserId,
      issuer: 'http://127.0.0.1:3211',
      email: `${authUserId}@example.test`,
      emailVerified: false,
      name: authUserId,
      sessionId: 's1',
    });
  const admin = as('admin');
  const add = async (week: typeof WEEK_1 & { priceCents?: number }, caller = admin) =>
    (await caller.mutation(api.campSessions.add, { campId: ids.campId, ...week })).campSessionId;
  const week1 = await add(WEEK_1);
  const week2 = await add(WEEK_2);
  const setPrice = (
    campSessionId: Id<'campSessions'>,
    priceCents: number,
    expected = 0,
    caller: Pick<typeof admin, 'mutation'> = admin,
  ) =>
    caller.mutation(api.campSessions.setPrice, {
      campSessionId,
      priceCents,
      expected: { priceCents: expected },
    });
  return {
    t,
    as,
    admin,
    ...ids,
    week1,
    week2,
    add,
    setPrice,
    publish: () => admin.mutation(api.camps.publish, { campId: ids.campId }),
    session: (id: Id<'campSessions'>) =>
      t.run(async (ctx) => (await ctx.db.get('campSessions', id))!),
    sessionCount: () => t.run(async (ctx) => (await ctx.db.query('campSessions').collect()).length),
    camp: () => t.run(async (ctx) => (await ctx.db.get('camps', ids.campId))!),
    rows: () => admin.query(api.campSessions.listForCamp, { campId: ids.campId }),
    view: () => admin.query(api.camps.getForManagement, SLUGS),
    register: (id: Id<'campSessions'>) =>
      t.run(async (ctx) => {
        const session = (await ctx.db.get('campSessions', id))!;
        await insertCampRegistration(ctx, session, {
          userId: ids.registrantId,
          participant: SELF,
        });
      }),
    wait: (id: Id<'campSessions'>) =>
      t.run(async (ctx) => {
        await insertCampWaitlistEntry(ctx, id, { userId: ids.registrantId, participant: SELF });
      }),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const error: unknown = await call.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data;
}

const feesIn = (row: Record<string, unknown>) =>
  Object.fromEntries(
    Object.keys(COPIED)
      .filter((field) => field in row)
      .map((field) => [field, row[field]]),
  );

const REFUSED = [
  [249, 'priceBelowMinimum', 'Use $0 for no session price, or at least $2.50.'],
  [-1, 'priceBelowMinimum', 'Use $0 for no session price, or at least $2.50.'],
  [1_000_001, 'priceAboveMaximum', 'Use $10,000.00 or less.'],
  [250.5, 'priceNotWholeCents', 'Round to the cent, such as 40.01.'],
  [Number.NaN, 'priceInvalid', 'Enter a price in dollars, such as 400 or 60.50.'],
] as const;

describe('the price of a camp session', () => {
  test('is $2.50 or more, saves on a draft with no fee settings, and $0 removes it', async () => {
    const s = await setup();
    await expect(s.setPrice(s.week1, 250)).resolves.toBeNull();
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 250 });
    expect(await s.session(s.week2)).not.toHaveProperty('priceCents');
    await s.setPrice(s.week1, 1_000_000, 250);
    await s.setPrice(s.week1, 0, 1_000_000);
    expect(await s.session(s.week1)).not.toHaveProperty('priceCents');
    expect(feesIn(await s.camp())).toEqual({});
  });

  test.each(REFUSED)('refuses %d in an edit and in a new session', async (cents, code, message) => {
    const s = await setup();
    const refused = { field: 'price', code, message };
    await expect(refusal(s.setPrice(s.week1, cents))).resolves.toEqual(refused);
    await expect(refusal(s.add({ ...WEEK_1, priceCents: cents }))).resolves.toEqual(refused);
    expect(await s.session(s.week1)).not.toHaveProperty('priceCents');
    expect(await s.sessionCount()).toBe(2);
  });

  test('is stored with a new session, and $0 stores none', async () => {
    const s = await setup();
    const priced = await s.add({ ...WEEK_1, name: 'Week 3', priceCents: 250 });
    expect(await s.session(priced)).toMatchObject({ priceCents: 250 });
    const free = await s.add({ ...WEEK_1, name: 'Week 4', priceCents: 0 });
    expect(await s.session(free)).not.toHaveProperty('priceCents');
  });

  test('returns when a deleted session is added back with it', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.admin.mutation(api.campSessions.remove, { campSessionId: s.week1 });
    const again = await s.add({ ...WEEK_1, priceCents: 15000 });
    expect(await s.session(again)).toMatchObject({ name: 'Week 1', priceCents: 15000 });
  });

  test('a save made without seeing someone else’s price is refused with what the session holds', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.setPrice(s.week1, 16000, 15000, s.as('assigned'));
    await expect(refusal(s.setPrice(s.week1, 9000, 15000))).resolves.toEqual({
      code: 'prices_changed',
      message: 'Someone else has changed the prices since.',
      current: { priceCents: 16000 },
    });
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 16000 });
    await s.setPrice(s.week1, 9000, 16000);
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 9000 });
  });

  test('a save sent again after its answer was lost changes nothing', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await expect(s.setPrice(s.week1, 15000)).resolves.toBeNull();
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 15000 });
  });
});

describe('the price lock', () => {
  test.each([
    ['a registration', (s: Setup) => s.register(s.week1)],
    ['a waiting entry', (s: Setup) => s.wait(s.week1)],
  ])('%s locks its own session, for a save and for an Undo of one', async (_, takePlace) => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.setPrice(s.week1, 16000, 15000);
    expect((await s.rows()).map(({ priceLocked }) => priceLocked)).toEqual([false, false]);
    await takePlace(s);
    const before = await s.session(s.week1);
    await expect(refusal(s.setPrice(s.week1, 15000, 16000))).resolves.toEqual(LOCKED);
    // The lock answers before every other rule, so no edit looks possible.
    await expect(refusal(s.setPrice(s.week1, 1))).resolves.toEqual(LOCKED);
    expect(await s.session(s.week1)).toEqual(before);
    await s.setPrice(s.week2, 12000);
    expect(
      (await s.rows()).map(({ priceCents, priceLocked }) => [priceCents, priceLocked]),
    ).toEqual([
      [16000, true],
      [12000, false],
    ]);
  });
});

describe('the fee settings of a camp', () => {
  test('are copied when it is published, and a later change leaves them', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.publish();
    const published = await s.camp();
    expect(published).toMatchObject({ status: 'published', ...COPIED });
    changeSettings();
    await s.publish();
    expect(await s.camp()).toEqual(published);
  });

  test('set the lowest price of a published camp, whatever the current ones are', async () => {
    const s = await setup();
    await s.publish();
    changeSettings();
    await s.setPrice(s.week1, 250);
    await s.add({ ...WEEK_1, name: 'Week 3', priceCents: 250 });
    unsetSettings();
    await s.setPrice(s.week1, 300, 250);
    await s.add({ ...WEEK_1, name: 'Week 4', priceCents: 250 });
    expect(await s.view()).toMatchObject({ priceLimits: { floorCents: 200 } });
    expect(feesIn(await s.camp())).toEqual(COPIED);
  });

  test.each([
    ['an edit', (s: Setup) => s.setPrice(s.week1, 15000)],
    ['a new session', (s: Setup) => s.add({ ...WEEK_1, name: 'Week 3', priceCents: 15000 })],
  ])(
    'are copied by the first price, from %s, of a camp published without them',
    async (_, price) => {
      const s = await setup();
      await s.publish();
      await s.t.run((ctx) =>
        ctx.db.patch('camps', s.campId, {
          feePercentBps: undefined,
          feeFloorCents: undefined,
          feeShownToPayer: undefined,
        }),
      );
      await s.add({ ...WEEK_1, name: 'Week 9' });
      expect(feesIn(await s.camp())).toEqual({});
      await price(s);
      expect(feesIn(await s.camp())).toEqual(COPIED);
      changeSettings();
      await s.setPrice(s.week2, 250);
      expect(feesIn(await s.camp())).toEqual(COPIED);
    },
  );

  test('changed since a draft was priced: it is not published, and the refusal names the session', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.setPrice(s.week2, 250);
    changeSettings();
    await expect(refusal(s.publish())).resolves.toEqual({
      field: 'price',
      code: 'priceBelowMinimum',
      message: 'Use $0 for no session price, or at least $3.50.',
      sessionName: 'Week 2',
    });
    const draft = await s.camp();
    expect(draft).toMatchObject({ status: 'draft' });
    expect(feesIn(draft)).toEqual({});
    await s.setPrice(s.week2, 350, 250);
    await s.publish();
    expect(feesIn(await s.camp())).toEqual(NEW_SETTINGS);
  });

  test('not ready: a draft is not published, priced or free', async () => {
    const s = await setup();
    vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', 'abc');
    await expect(refusal(s.publish())).resolves.toEqual({ code: 'fee_settings_invalid' });
    expect(await s.camp()).toMatchObject({ status: 'draft' });
  });

  test('unset: no price saves, and a session with no price is still added', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    unsetSettings();
    const unset = { code: 'fee_settings_unset' };
    await expect(refusal(s.setPrice(s.week1, 16000, 15000))).resolves.toEqual(unset);
    await expect(refusal(s.add({ ...WEEK_1, name: 'Week 3', priceCents: 15000 }))).resolves.toEqual(
      unset,
    );
    await s.add({ ...WEEK_1, name: 'Week 3' });
    expect(await s.sessionCount()).toBe(3);
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 15000 });
    expect(await s.view()).not.toHaveProperty('priceLimits');
  });
});

describe('who may set a session price', () => {
  test.each(['admin', 'assigned'])('%s may, in an edit and in a new session', async (who) => {
    const s = await setup();
    await s.setPrice(s.week1, 15000, 0, s.as(who));
    const added = await s.add({ ...WEEK_1, name: 'Week 3', priceCents: 12000 }, s.as(who));
    expect(await s.session(s.week1)).toMatchObject({ priceCents: 15000 });
    expect(await s.session(added)).toMatchObject({ priceCents: 12000 });
  });

  test.each([
    ['unassigned', 'Not allowed'],
    ['other-admin', 'Not allowed'],
    ['registrant', 'Not allowed'],
    [null, 'Sign in required'],
  ])('%s is refused before the lock is told, and nothing changes', async (who, message) => {
    const s = await setup();
    await s.register(s.week1);
    const before = await s.session(s.week1);
    const caller = who === null ? s.t : s.as(who);
    await expect(s.setPrice(s.week1, 15000, 0, caller)).rejects.toThrow(message);
    await expect(
      caller.mutation(api.campSessions.add, { campId: s.campId, ...WEEK_1, priceCents: 15000 }),
    ).rejects.toThrow(message);
    expect(await s.session(s.week1)).toEqual(before);
    expect(await s.sessionCount()).toBe(2);
  });

  test('a session that no longer exists is refused as another organization’s is', async () => {
    const s = await setup();
    await s.admin.mutation(api.campSessions.remove, { campSessionId: s.week1 });
    await expect(s.setPrice(s.week1, 15000)).rejects.toThrow('Not allowed');
  });
});

describe('what a signed-out visitor reads', () => {
  test('the camp page and the open list give each session’s price and who pays the fee, never its rate or floor', async () => {
    const s = await setup();
    await s.setPrice(s.week1, 15000);
    await s.publish();
    const page = await s.t.query(api.camps.getPublicPage, SLUGS);
    expect(page).toMatchObject({
      feeShownToPayer: false,
      sessions: [
        { name: 'Week 1', priceCents: 15000 },
        { name: 'Week 2', priceCents: 0 },
      ],
    });
    const cards = await s.t.query(api.camps.listOpenForOrganization, { organizationSlug: 'org-a' });
    expect(cards).toMatchObject([
      { sessionName: 'Week 1', priceCents: 15000, feeShownToPayer: false },
      { sessionName: 'Week 2', priceCents: 0, feeShownToPayer: false },
    ]);
    expect(JSON.stringify([page, cards])).not.toMatch(/feePercentBps|feeFloorCents/);
  });
});

test.each([
  ['free session bills the floor and pays', 0, [200]],
  ['priced session bills and pays', 15000, []],
])('registering for a %s nothing by itself', async (_, priceCents, billedCents) => {
  const s = await setup();
  if (priceCents) await s.setPrice(s.week1, priceCents);
  await s.publish();
  await s.t.run((ctx) => connectAccount(ctx, s.organizationA));
  await s.as('registrant').mutation(api.campRegistrations.register, {
    sessionId: s.week1,
    participant: SELF,
    ageConfirmed: true,
  });
  const { billed, ...written } = await s.t.run(async (ctx) => ({
    feeAssessments: await ctx.db.query('feeAssessments').collect(),
    payments: await ctx.db.query('payments').collect(),
    billed: await ctx.db.query('billedFees').collect(),
  }));
  expect(written).toEqual({ feeAssessments: [], payments: [] });
  expect(billed.map(({ amountCents }) => amountCents)).toEqual(billedCents);
});
