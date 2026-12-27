import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { insertTournamentTeamWithCaptain } from './lib/rosterWrites';
import { NOW, setupWithPeople, type SetupWithPeople } from './trainingRegistrations.setup';
import { OPEN_NOW, TOURNAMENT_SLUGS, tournamentWorld } from './tournamentWorld.setup';

const COPIED = { feePercentBps: 500, feeFloorCents: 200, feeShownToPayer: false };
const NEW_SETTINGS = { feePercentBps: 700, feeFloorCents: 300, feeShownToPayer: true };
const SINGLE_CLASS_REFUSAL = {
  field: 'classPrice',
  code: 'singleClassNotAllowed',
  message: "Use $0. People can't register for a single class of this training program.",
};
const SELF = { kind: 'self' as const };

beforeEach(() => {
  vi.useFakeTimers();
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

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const error: unknown = await call.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data;
}

const feesIn = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(COPIED).map((field) => [field, row[field]]));

type Pair = readonly [number, number];

/** A tournament's team and player price, or a training program's series and class price. */
interface Program {
  fields: readonly [string, string];
  setPrices(prices: Pair, expected?: Pair, who?: string): Promise<unknown>;
  publish(who?: string): Promise<unknown>;
  row: () => Promise<Record<string, unknown>>;
  view(): Promise<Record<string, unknown> | null>;
  callers: { allowed: readonly string[]; refused: readonly (readonly [string, string])[] };
  /** What locks the prices. */
  registrations: Record<string, () => Promise<unknown>>;
  lockedMessage: string;
  /** The lowest first price, and its refusal a cent below. */
  lowest: readonly [number, string];
}

function takesPayments(ctx: MutationCtx, organizationId: Id<'organizations'>) {
  return ctx.db.insert('connectedAccounts', {
    organizationId,
    stripeAccountId: 'acct_programs',
    contactEmail: 'owner@example.com',
    status: 'active',
    requirementsDue: [],
    linkAttempts: 1,
    checkFailed: false,
    updatedAt: Date.now(),
  });
}

const TEAM = ([teamPriceCents, playerPriceCents]: Pair) => ({ teamPriceCents, playerPriceCents });
const TRAINING = ([seriesPriceCents, classPriceCents]: Pair) => ({
  seriesPriceCents,
  classPriceCents,
});

/** Published before a tournament copied the fee settings. */
async function tournament(status: 'draft' | 'published'): Promise<Program> {
  vi.setSystemTime(OPEN_NOW);
  const w = await tournamentWorld();
  await w.t.run((ctx) =>
    ctx.db.patch('tournaments', w.gulf, {
      feePercentBps: undefined,
      feeFloorCents: undefined,
      feeShownToPayer: undefined,
    }),
  );
  const tournamentId = status === 'draft' ? w.draft : w.gulf;
  const tournamentSlug = status === 'draft' ? 'draft-open' : TOURNAMENT_SLUGS.tournamentSlug;
  const callers = {
    admin: w.as(w.admin),
    assigned: w.as(w.assignedOrganizer),
    unassigned: w.as(w.otherOrganizer),
    otherAdmin: w.as(w.foreignAdmin),
    registrant: w.as(w.captain),
    signedOut: w.t,
  };
  const as = (who = 'admin') => callers[who as keyof typeof callers];
  return {
    fields: ['teamPrice', 'playerPrice'],
    setPrices: (prices, expected = [0, 0], who) =>
      as(who).mutation(api.tournaments.setPrices, {
        tournamentId,
        ...TEAM(prices),
        expected: TEAM(expected),
      }),
    publish: (who) => as(who).mutation(api.tournaments.publish, { tournamentId }),
    row: () => w.t.run(async (ctx) => (await ctx.db.get('tournaments', tournamentId))!),
    view: () =>
      as().query(api.tournaments.getForManagement, { ...TOURNAMENT_SLUGS, tournamentSlug }),
    callers: CALLERS,
    registrations: {
      'a team': () =>
        w.t.run(async (ctx) => {
          const row = (await ctx.db.get('tournaments', tournamentId))!;
          await takesPayments(ctx, row.organizationId);
          await insertTournamentTeamWithCaptain(ctx, row, {
            name: 'Sharks',
            captainUserId: w.captain.userId,
          });
        }),
      'a waitlist entry': () =>
        w.t.run((ctx) => ctx.db.patch('tournaments', tournamentId, { waitlistCount: 1 })),
    },
    lockedMessage: "Prices can't change after a team has registered.",
    lowest: [450, 'Use $0 for no team price, or at least $4.50.'],
  };
}

const CALLERS = {
  allowed: ['admin', 'assigned'],
  refused: [
    ['unassigned', 'Not allowed'],
    ['otherAdmin', 'Not allowed'],
    ['registrant', 'Not allowed'],
    ['signedOut', 'Sign in required'],
  ],
} as const;

function trainingOf(s: SetupWithPeople, key: string): Program {
  const { trainingId, classIds } = s.trainings[key];
  const callers = {
    admin: s.admin,
    assigned: s.asAssigned,
    unassigned: s.asUnassigned,
    otherAdmin: s.asOtherAdmin,
    registrant: s.alice,
    signedOut: s.t,
  };
  const as = (who = 'admin') => callers[who as keyof typeof callers];
  const wait = (classId?: Id<'trainingClasses'>) => () =>
    s.t.run((ctx) =>
      ctx.db.insert('trainingWaitlistEntries', {
        trainingId,
        ...(classId && { classId }),
        organizationId: s.organization,
        userId: s.users['alice'],
        participant: SELF,
        participantKey: 'self',
        status: 'waiting',
        requestedAt: NOW,
      }),
    );
  const register = (classId?: Id<'trainingClasses'>) => () =>
    s.alice.mutation(api.trainingRegistrations.register, {
      trainingId,
      ...(classId && { classId }),
      participant: SELF,
      ageConfirmed: true,
    });
  return {
    fields: ['seriesPrice', 'classPrice'],
    setPrices: (prices, expected = [0, 0], who) =>
      as(who).mutation(api.trainings.setPrices, {
        trainingId,
        ...TRAINING(prices),
        expected: TRAINING(expected),
      }),
    publish: (who) => as(who).mutation(api.trainings.publish, { trainingId }),
    row: () => s.t.run(async (ctx) => (await ctx.db.get('trainings', trainingId))!),
    view: async () => {
      const row = await s.t.run(async (ctx) => {
        const { programId } = (await ctx.db.get('trainings', trainingId))!;
        return (await ctx.db.get('programs', programId))!;
      });
      return as().query(api.trainings.getForManagement, {
        orgSlug: 'org-a',
        trainingSlug: row.slug,
      });
    },
    callers: CALLERS,
    registrations: {
      'a series registration': register(),
      'a class registration': register(classIds[0]),
      'a series waitlist entry': wait(),
      'a class waitlist entry': wait(classIds[0]),
    },
    lockedMessage: "Prices can't change after someone has registered.",
    lowest: [250, 'Use $0 for no series price, or at least $2.50.'],
  };
}

async function training(status: 'draft' | 'published'): Promise<Program> {
  vi.setSystemTime(NOW);
  return trainingOf(await setupWithPeople(), status === 'draft' ? 'draft' : 'dropIn');
}

const PROGRAMS = [
  ['a tournament', tournament],
  ['a training program', training],
] as const;

const pairOf = async ({ row, fields }: Program) => {
  const held = await row();
  return fields.map((field) => held[`${field}Cents`]);
};

describe.each(PROGRAMS)('the prices of %s', (_, open) => {
  test('save on a draft with no fee settings, and $0 removes a price', async () => {
    const p = await open('draft');
    await expect(p.setPrices([8000, 0])).resolves.toBeNull();
    expect(await pairOf(p)).toEqual([8000, undefined]);
    await p.setPrices([0, 0], [8000, 0]);
    const row = await p.row();
    for (const field of [...p.fields.map((name) => `${name}Cents`), ...Object.keys(COPIED)]) {
      expect(row).not.toHaveProperty(field);
    }
  });

  test('are refused a cent below the lowest price, above $10,000.00, and at a part of a cent', async () => {
    const p = await open('published');
    const [lowest, message] = p.lowest;
    const before = await p.row();
    const field = p.fields[0];
    await expect(refusal(p.setPrices([lowest - 1, 0]))).resolves.toEqual({
      field,
      code: 'priceBelowMinimum',
      message,
    });
    await expect(refusal(p.setPrices([1_000_001, 0]))).resolves.toMatchObject({
      field,
      code: 'priceAboveMaximum',
    });
    await expect(refusal(p.setPrices([lowest + 0.5, 0]))).resolves.toMatchObject({
      field,
      code: 'priceNotWholeCents',
    });
    await expect(refusal(p.setPrices([0, 249]))).resolves.toMatchObject({
      field: p.fields[1],
      code: 'priceBelowMinimum',
      message: expect.stringContaining('or at least $2.50.') as string,
    });
    expect(await p.row()).toEqual(before);
    await p.setPrices([lowest, 250]);
    expect(await pairOf(p)).toEqual([lowest, 250]);
  });

  test('set on one published before it had fee settings copy the current ones, once', async () => {
    const p = await open('published');
    expect(await p.row()).not.toHaveProperty('feeFloorCents');
    await p.setPrices([8000, 0]);
    expect(feesIn(await p.row())).toEqual(COPIED);
    changeSettings();
    const [lowest] = p.lowest;
    await p.setPrices([lowest, 0], [8000, 0]);
    expect(feesIn(await p.row())).toEqual(COPIED);
    expect(await p.view()).toMatchObject({
      pricesAvailable: true,
      priceLimits: { floorCents: 200 },
    });
  });

  test('publishing copies the fee settings, and a later change leaves them', async () => {
    const p = await open('draft');
    await p.setPrices([8000, 0]);
    await p.publish();
    const published = await p.row();
    expect(published).toMatchObject({ status: 'published', ...COPIED });
    changeSettings();
    await p.publish();
    expect(await p.row()).toEqual(published);
  });

  test('a draft below the lowest price of changed settings is not published, and says which price', async () => {
    const p = await open('draft');
    const [lowest] = p.lowest;
    await p.setPrices([lowest, 0]);
    changeSettings();
    await expect(refusal(p.publish())).resolves.toMatchObject({
      field: p.fields[0],
      code: 'priceBelowMinimum',
    });
    const draft = await p.row();
    expect(draft).toMatchObject({ status: 'draft' });
    expect(draft).not.toHaveProperty('feeFloorCents');
    await p.setPrices([8000, 0], [lowest, 0]);
    await p.publish();
    expect(feesIn(await p.row())).toEqual(NEW_SETTINGS);
  });

  test('with unset fee settings, no price saves and the page says so', async () => {
    const p = await open('draft');
    await p.setPrices([8000, 0]);
    unsetSettings();
    await expect(refusal(p.setPrices([9000, 0], [8000, 0]))).resolves.toEqual({
      code: 'fee_settings_unset',
    });
    const view = await p.view();
    expect(view).toMatchObject({ pricesLocked: false, pricesAvailable: false });
    expect(view).not.toHaveProperty('priceLimits');
    expect(await pairOf(p)).toEqual([8000, undefined]);
  });

  test('a save made without seeing someone else’s price is refused with what the program holds', async () => {
    const p = await open('published');
    await p.setPrices([8000, 0]);
    await p.setPrices([8000, 3000], [8000, 0], 'assigned');
    await expect(refusal(p.setPrices([9000, 0], [8000, 0]))).resolves.toEqual({
      code: 'prices_changed',
      message: 'Someone else has changed the prices since.',
      current: { [`${p.fields[0]}Cents`]: 8000, [`${p.fields[1]}Cents`]: 3000 },
    });
    expect(await pairOf(p)).toEqual([8000, 3000]);
    await p.setPrices([9000, 3000], [8000, 3000]);
    expect(await pairOf(p)).toEqual([9000, 3000]);
  });

  test('a save sent again after its answer was lost changes nothing', async () => {
    const p = await open('published');
    await p.setPrices([8000, 0]);
    await expect(p.setPrices([8000, 0])).resolves.toBeNull();
    expect(await pairOf(p)).toEqual([8000, undefined]);
  });

  test('are open to an org admin and an assigned organizer, and to nobody else', async () => {
    const p = await open('published');
    await p.setPrices([8000, 0], [0, 0], 'admin');
    await p.setPrices([9000, 0], [8000, 0], 'assigned');
    const before = await p.row();
    for (const [who, message] of p.callers.refused) {
      await expect(p.setPrices([5000, 0], [9000, 0], who), who).rejects.toThrow(message);
    }
    expect(await p.row()).toEqual(before);
  });
});

describe.each([
  ['a team', tournament],
  ['a waitlist entry', tournament],
  ['a series registration', training],
  ['a class registration', training],
  ['a series waitlist entry', training],
  ['a class waitlist entry', training],
] as const)('%s', (registration, open) => {
  test('locks the prices, for a save and for an Undo of one', async () => {
    const p = await open('published');
    await p.setPrices([8000, 0]);
    await p.setPrices([9000, 0], [8000, 0]);
    expect(await p.view()).toMatchObject({ pricesLocked: false });
    await p.registrations[registration]();
    const locked = { code: 'prices_locked', message: p.lockedMessage };
    await expect(refusal(p.setPrices([8000, 0], [9000, 0]))).resolves.toEqual(locked);
    // The lock answers before every other rule, so no edit looks possible.
    await expect(refusal(p.setPrices([1, 0]))).resolves.toEqual(locked);
    expect(await pairOf(p)).toEqual([9000, undefined]);
    expect(await p.view()).toMatchObject({ pricesLocked: true });
  });
});

describe('a class price', () => {
  test.each(['open', 'unscheduled'])(
    'is refused while people cannot register for one class: %s',
    async (key) => {
      vi.setSystemTime(NOW);
      const p = trainingOf(await setupWithPeople(), key);
      await expect(refusal(p.setPrices([12000, 2000]))).resolves.toEqual(SINGLE_CLASS_REFUSAL);
      expect(await pairOf(p)).toEqual([undefined, undefined]);
      await p.setPrices([12000, 0]);
      expect(await pairOf(p)).toEqual([12000, undefined]);
    },
  );
});

test('registering in another program leaves the prices open', async () => {
  vi.setSystemTime(NOW);
  const s = await setupWithPeople();
  await trainingOf(s, 'dropIn').registrations['a series registration']();
  await expect(trainingOf(s, 'open').setPrices([12000, 0])).resolves.toBeNull();
});

describe('creating and copying a tournament', () => {
  const NEW = {
    name: 'Winter Doubles',
    slug: 'winter-doubles',
    sport: 'beachVolleyball' as const,
    gender: 'coed' as const,
    playersPerSide: 2,
    level: 'open' as const,
    ageGroup: 'adult',
    startDate: '2030-07-01',
    registrationDeadline: '2030-06-20',
    maximumTeams: 8,
  };

  async function world() {
    vi.setSystemTime(OPEN_NOW);
    const w = await tournamentWorld();
    const locationIds = await w.t.run(async (ctx) => {
      const rows = await ctx.db.query('locations').collect();
      return rows.filter((row) => row.organizationId === w.a).map((row) => row._id);
    });
    const create = (more: object = {}) =>
      w.as(w.admin).mutation(api.tournaments.create, {
        organizationId: w.a,
        ...NEW,
        locationIds,
        ...more,
      });
    const pricing = (who: Parameters<typeof w.as>[0] | null) =>
      (who ? w.as(who) : w.t).query(api.tournaments.getPricing, { organizationId: w.a });
    return { ...w, create, pricing };
  }

  test('stores its prices, and a copy starts from them', async () => {
    const w = await world();
    await w.create({ teamPriceCents: 450, playerPriceCents: 250 });
    const copy = await w
      .as(w.admin)
      .query(api.tournaments.getForCopy, { organizationSlug: 'org-a', slug: NEW.slug });
    expect(copy).toMatchObject({ teamPriceCents: 450, playerPriceCents: 250 });
  });

  test('refuses a team price below what its format needs, under its field', async () => {
    const w = await world();
    await expect(refusal(w.create({ playersPerSide: 4, teamPriceCents: 450 }))).resolves.toEqual({
      field: 'teamPrice',
      code: 'priceBelowMinimum',
      message: 'Use $0 for no team price, or at least $8.50.',
    });
  });

  test('needs no fee settings without a price, and refuses one with a price', async () => {
    const w = await world();
    expect(await w.pricing(w.admin)).toEqual({ available: true, floorCents: 200 });
    unsetSettings();
    expect(await w.pricing(w.admin)).toEqual({ available: false });
    await expect(w.create()).resolves.toHaveProperty('tournamentId');
    await expect(refusal(w.create({ slug: 'priced', teamPriceCents: 8000 }))).resolves.toEqual({
      code: 'fee_settings_unset',
    });
  });

  test('gives the floor to the organization’s org admins only', async () => {
    const w = await world();
    for (const who of [w.leagueOrganizer, w.assignedOrganizer, w.foreignAdmin, w.stranger]) {
      await expect(w.pricing(who), who.name).rejects.toThrow('Not allowed');
    }
    await expect(w.pricing(null)).rejects.toThrow('Sign in required');
  });
});

describe('what a signed-out visitor reads', () => {
  test('the tournament page and the open list give the prices and who pays the fee, never its rate or floor', async () => {
    vi.setSystemTime(OPEN_NOW);
    const w = await tournamentWorld();
    await w.as(w.admin).mutation(api.tournaments.setPrices, {
      tournamentId: w.gulf,
      ...TEAM([8000, 4000]),
      expected: TEAM([0, 0]),
    });
    const priced = { ...TEAM([8000, 4000]), feeShownToPayer: false };
    const page = await w.t.query(api.tournaments.getPublicPage, TOURNAMENT_SLUGS);
    expect(page).toMatchObject(priced);
    const cards = await w.t.query(api.tournaments.listOpenForOrganization, {
      organizationSlug: 'org-a',
    });
    expect(cards.find(({ slug }) => slug === TOURNAMENT_SLUGS.tournamentSlug)).toMatchObject(
      priced,
    );
    expect(cards.find(({ slug }) => slug === 'second-open')).toMatchObject(TEAM([0, 0]));
    expect(JSON.stringify([page, cards])).not.toMatch(/feePercentBps|feeFloorCents/);
  });

  test('the training page gives the prices, never the fee’s rate or floor', async () => {
    vi.setSystemTime(NOW);
    const s = await setupWithPeople();
    await trainingOf(s, 'dropIn').setPrices([12000, 2000]);
    const page = (trainingSlug: string) =>
      s.t.query(api.trainings.getPublicPage, { orgSlug: 'org-a', trainingSlug });
    expect(await page('drop-in-clinic')).toMatchObject(TRAINING([12000, 2000]));
    expect(await page('tuesday-serving-clinic')).toMatchObject(TRAINING([0, 0]));
    expect(JSON.stringify(await page('drop-in-clinic'))).not.toMatch(/feePercentBps|feeFloorCents/);
  });
});

test.each([
  { name: 'free', teamPriceCents: 0, billed: 1 },
  { name: 'priced', teamPriceCents: 8000, billed: 0 },
])(
  'a team that registers in a published $name tournament writes no payment, and bills $billed entries',
  async ({ teamPriceCents, billed }) => {
    vi.setSystemTime(OPEN_NOW);
    const w = await tournamentWorld();
    if (teamPriceCents) {
      await w.as(w.admin).mutation(api.tournaments.setPrices, {
        tournamentId: w.draft,
        ...TEAM([teamPriceCents, 0]),
        expected: TEAM([0, 0]),
      });
    }
    await w.as(w.admin).mutation(api.tournaments.publish, { tournamentId: w.draft });
    await w.t.run(async (ctx) => {
      await takesPayments(ctx, (await ctx.db.get('tournaments', w.draft))!.organizationId);
    });
    await w.as(w.captain).mutation(api.teams.registerForTournament, {
      ...TOURNAMENT_SLUGS,
      tournamentSlug: 'draft-open',
      name: 'Sharks',
    });
    const written = await w.t.run(async (ctx) => [
      (await ctx.db.query('feeAssessments').collect()).length,
      (await ctx.db.query('billedFees').collect()).length,
      (await ctx.db.query('payments').collect()).length,
    ]);
    expect(written).toEqual([billed, billed, 0]);
  },
);
