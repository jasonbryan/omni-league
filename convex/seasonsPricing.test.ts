/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertFreeAgent, insertTeamWithCaptain } from './lib/rosterWrites';
import { defaultDivision, insertSeason, insertTenant, type NewSeason } from './lib/tenantWrites';
import schema from './schema';
import { modules } from './test.setup';

const LOCKED = {
  code: 'prices_locked',
  message: "Prices can't change after a team or player has registered.",
};
const LIMITS = { floorCents: 200, minimumTeamPriceCents: 850, minimumPlayerPriceCents: 250 };
const COPIED = { feePercentBps: 500, feeFloorCents: 200, feeShownToPayer: false };

const FALL: NewSeason = {
  name: 'Fall 2030',
  slug: 'fall-2030',
  startDate: '2030-09-08',
  endDate: '2030-11-10',
  registrationDeadline: '2030-08-25',
  playersPerSide: 4,
  minimumRosterSize: 4,
};

const WINTER = {
  name: 'Winter 2031',
  slug: 'winter-2031',
  startDate: '2031-01-08',
  endDate: '2031-03-10',
  registrationDeadline: '2030-12-25',
};

beforeEach(() => {
  vi.stubEnv('IS_TEST', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

async function setup({ season = {} }: { season?: Partial<NewSeason> } = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const fourPlayers = { ...defaultDivision('beachVolleyball'), playersPerSide: 4 };
    const league = (name: string) => ({
      name,
      sport: 'beachVolleyball' as const,
      locations: ['Alpha Beach'],
      division: fourPlayers,
    });
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Beach', address: '1 Alpha St' }],
      leagues: [league('Coed 4s'), league('Mens 4s'), league('Empty 4s')],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [{ name: 'Alpha Beach', address: '9 B St' }],
      leagues: [league('Coed 4s')],
    });
    const leagueRow = async (slug: string) =>
      (await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_slug', (q) =>
          q.eq('organizationId', organizationA).eq('slug', slug),
        )
        .unique())!;
    const coed = await leagueRow('coed-4s');
    const mens = await leagueRow('mens-4s');
    const empty = await leagueRow('empty-4s');
    const draftId = await insertSeason(ctx, coed, {
      ...FALL,
      name: 'Draft',
      slug: 'draft',
      startDate: '2030-01-08',
    });
    const publishedId = await insertSeason(ctx, coed, { ...FALL, ...season }, 'published');
    const goneId = await insertSeason(ctx, coed, { ...FALL, slug: 'gone' });
    await ctx.db.delete('seasons', goneId);
    const person = (authUserId: string) =>
      ctx.db.insert('users', { authUserId, name: authUserId, adultConfirmedAt: 1 });
    const member = async (
      authUserId: string,
      organizationId: Id<'organizations'>,
      role: 'orgAdmin' | 'leagueOrganizer',
      leagueIds: Id<'leagues'>[] = [],
    ) => {
      const userId = await person(authUserId);
      await ctx.db.insert('memberships', { userId, organizationId, role, leagueIds });
    };
    await member('admin-a', organizationA, 'orgAdmin');
    await member('organizer-coed', organizationA, 'leagueOrganizer', [coed._id]);
    await member('organizer-mens', organizationA, 'leagueOrganizer', [mens._id]);
    await member('admin-b', organizationB, 'orgAdmin');
    const captainId = await person('captain');
    return { coedId: coed._id, emptyId: empty._id, draftId, publishedId, goneId, captainId };
  });
  const as = (authUserId: string) => t.withIdentity(identity(authUserId));
  return { t, ...ids, as, organizer: as('organizer-coed') };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const seasonRow = (s: Setup, id: Id<'seasons'>) =>
  s.t.run(async (ctx) => (await ctx.db.get('seasons', id))!);

const pricesOf = async (s: Setup, id: Id<'seasons'>) => {
  const { teamPriceCents, playerPriceCents } = await seasonRow(s, id);
  return { teamPriceCents, playerPriceCents };
};

const feesOf = async (s: Setup, id: Id<'seasons'>) => {
  const { feePercentBps, feeFloorCents, feeShownToPayer } = await seasonRow(s, id);
  return { feePercentBps, feeFloorCents, feeShownToPayer };
};

const view = (s: Setup, seasonSlug: string) =>
  s.organizer.query(api.seasons.getOrganizerView, {
    orgSlug: 'org-a',
    leagueSlug: 'coed-4s',
    seasonSlug,
  });

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const error: unknown = await call.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data;
}

/** Saves as an organizer does who sees the season's current prices. */
const setPrices = async (
  s: Setup,
  seasonId: Id<'seasons'>,
  teamPriceCents: number,
  playerPriceCents = 0,
) => {
  const held = await s.t.run((ctx) => ctx.db.get('seasons', seasonId));
  return s.organizer.mutation(api.seasons.setPrices, {
    seasonId,
    teamPriceCents,
    playerPriceCents,
    expected: {
      teamPriceCents: held?.teamPriceCents ?? 0,
      playerPriceCents: held?.playerPriceCents ?? 0,
    },
  });
};

const registrations = {
  'one team': (s: Setup) =>
    s.t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', s.publishedId))!;
      await insertTeamWithCaptain(ctx, season, { name: 'Sharks', captainUserId: s.captainId });
    }),
  'one free agent': (s: Setup) =>
    s.t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', s.publishedId))!;
      await insertFreeAgent(ctx, season, s.captainId);
    }),
  'one waitlist entry': (s: Setup) =>
    s.t.run((ctx) => ctx.db.patch('seasons', s.publishedId, { waitlistCount: 1 })),
};

const REFUSED_VALUES = [
  [500, 'priceBelowMinimum', 'Use $0 for no team price, or at least $8.50.'],
  [-1, 'priceBelowMinimum', 'Use $0 for no team price, or at least $8.50.'],
  [12.5, 'priceNotWholeCents', 'Round to the cent, such as 40.01.'],
  [1000001, 'priceAboveMaximum', 'Use $10,000.00 or less.'],
  [Number.NaN, 'priceInvalid', 'Enter a price in dollars, such as 400 or 60.50.'],
] as const;

describe('seasons.create with prices', () => {
  test('stores a team price and no player price, and no fee settings on the draft', async () => {
    const s = await setup();
    const { seasonId } = await s.organizer.mutation(api.seasons.create, {
      leagueId: s.coedId,
      ...WINTER,
      teamPriceCents: 40000,
      playerPriceCents: 0,
    });
    const season = await seasonRow(s, seasonId);
    expect(season).toMatchObject({ status: 'draft', teamPriceCents: 40000 });
    for (const field of ['playerPriceCents', ...Object.keys(COPIED)]) {
      expect(season).not.toHaveProperty(field);
    }
  });

  test('still takes the arguments of the release before prices', async () => {
    const s = await setup();
    const { seasonId } = await s.organizer.mutation(api.seasons.create, {
      leagueId: s.coedId,
      ...WINTER,
    });
    expect(await pricesOf(s, seasonId)).toEqual({});
  });

  test.each(REFUSED_VALUES)(
    'refuses a team price of %d under its field',
    async (teamPriceCents, code, message) => {
      const s = await setup();
      const data = await refusal(
        s.organizer.mutation(api.seasons.create, { leagueId: s.coedId, ...WINTER, teamPriceCents }),
      );
      expect(data).toEqual({ field: 'teamPrice', code, message });
      expect(
        await s.t.run(async (ctx) =>
          (await ctx.db.query('seasons').collect()).map(({ slug }) => slug),
        ),
      ).not.toContain(WINTER.slug);
    },
  );

  test('refuses a player price below its own minimum under its field', async () => {
    const s = await setup();
    await expect(
      refusal(
        s.organizer.mutation(api.seasons.create, {
          leagueId: s.coedId,
          ...WINTER,
          teamPriceCents: 40000,
          playerPriceCents: 200,
        }),
      ),
    ).resolves.toEqual({
      field: 'playerPrice',
      code: 'priceBelowMinimum',
      message: 'Use $0 for no player price, or at least $2.50.',
    });
  });
});

describe('seasons.setPrices', () => {
  test('saves both prices on a draft, copies no fee settings, and $0 removes a price', async () => {
    const s = await setup();
    await expect(setPrices(s, s.draftId, 40000, 6000)).resolves.toBeNull();
    expect(await pricesOf(s, s.draftId)).toEqual({ teamPriceCents: 40000, playerPriceCents: 6000 });
    await setPrices(s, s.draftId, 0, 6000);
    const season = await seasonRow(s, s.draftId);
    expect(season.playerPriceCents).toBe(6000);
    for (const field of ['teamPriceCents', ...Object.keys(COPIED)]) {
      expect(season).not.toHaveProperty(field);
    }
  });

  test.each(REFUSED_VALUES)(
    'refuses a team price of %d under its field and changes nothing',
    async (teamPriceCents, code, message) => {
      const s = await setup();
      const before = await seasonRow(s, s.draftId);
      await expect(refusal(setPrices(s, s.draftId, teamPriceCents))).resolves.toEqual({
        field: 'teamPrice',
        code,
        message,
      });
      expect(await seasonRow(s, s.draftId)).toEqual(before);
    },
  );

  test('a published season with no fee settings and no registration takes the current ones', async () => {
    const s = await setup();
    expect(await feesOf(s, s.publishedId)).toEqual({});
    await setPrices(s, s.publishedId, 40000);
    expect(await feesOf(s, s.publishedId)).toEqual(COPIED);
  });

  test('a published season keeps its copied fee settings and is checked against its copied floor', async () => {
    const s = await setup({ season: { fees: COPIED } });
    vi.stubEnv('APPLICATION_FEE_PERCENT_BPS', '700');
    vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '300');
    vi.stubEnv('APPLICATION_FEE_SHOWN_TO_PAYER', 'true');
    await setPrices(s, s.publishedId, 850);
    expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 850 });
    expect(await feesOf(s, s.publishedId)).toEqual(COPIED);
    expect((await view(s, 'fall-2030'))?.priceLimits).toEqual(LIMITS);
    expect((await view(s, 'draft'))?.priceLimits?.minimumTeamPriceCents).toBe(1250);
  });
});

describe('a price another organizer has saved since', () => {
  const save = (s: Setup, teamPriceCents: number, expectedTeamPriceCents: number) =>
    s.organizer.mutation(api.seasons.setPrices, {
      seasonId: s.publishedId,
      teamPriceCents,
      playerPriceCents: 0,
      expected: { teamPriceCents: expectedTeamPriceCents, playerPriceCents: 0 },
    });

  test('refuses a save that expects the earlier price, names the current ones, and keeps them', async () => {
    const s = await setup({ season: { teamPriceCents: 40000 } });
    await setPrices(s, s.publishedId, 50000, 6000);
    await expect(refusal(save(s, 45000, 40000))).resolves.toEqual({
      code: 'prices_changed',
      message: 'Someone else has changed the prices since.',
      current: { teamPriceCents: 50000, playerPriceCents: 6000 },
    });
    expect(await pricesOf(s, s.publishedId)).toEqual({
      teamPriceCents: 50000,
      playerPriceCents: 6000,
    });
  });

  test('refuses a save that does not say what it expects, and keeps the price', async () => {
    const s = await setup({ season: { teamPriceCents: 40000 } });
    const unsaid = { seasonId: s.publishedId, teamPriceCents: 45000, playerPriceCents: 0 };
    await expect(s.organizer.mutation(api.seasons.setPrices, unsaid as never)).rejects.toThrow(
      /Validator error.*`expected`/,
    );
    expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 40000 });
  });

  test('takes a save that expects the current price, and the same save sent again', async () => {
    const s = await setup({ season: { teamPriceCents: 40000 } });
    await expect(save(s, 45000, 40000)).resolves.toBeNull();
    await expect(save(s, 45000, 40000)).resolves.toBeNull();
    expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 45000 });
  });
});

describe('the price lock', () => {
  test('a published season with no registration is not locked', async () => {
    const s = await setup({ season: { teamPriceCents: 40000 } });
    expect((await view(s, 'fall-2030'))?.pricesLocked).toBe(false);
    await setPrices(s, s.publishedId, 50000);
    expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 50000 });
  });

  test.each(Object.entries(registrations))(
    '%s locks the prices, for a save and for an Undo of one',
    async (_, register) => {
      const s = await setup({ season: { teamPriceCents: 40000 } });
      await setPrices(s, s.publishedId, 50000);
      await register(s);
      await expect(refusal(setPrices(s, s.publishedId, 40000))).resolves.toEqual(LOCKED);
      // The lock answers before the price rules, so no edit looks possible.
      await expect(refusal(setPrices(s, s.publishedId, 1))).resolves.toEqual(LOCKED);
      expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 50000 });
      expect(await view(s, 'fall-2030')).toMatchObject({
        pricesLocked: true,
        teamPriceCents: 50000,
      });
    },
  );

  test('registrations of one season leave another season’s prices open', async () => {
    const s = await setup();
    await registrations['one free agent'](s);
    await expect(setPrices(s, s.draftId, 40000)).resolves.toBeNull();
  });
});

describe('seasons.getPricing', () => {
  const pricing = (s: Setup, leagueId = s.coedId) =>
    s.organizer.query(api.seasons.getPricing, { leagueId });

  test('gives the floor, both minimums, and the prices of the season that starts last', async () => {
    const s = await setup({ season: { teamPriceCents: 40000 } });
    await setPrices(s, s.draftId, 9900, 9900);
    await expect(pricing(s)).resolves.toEqual({
      available: true,
      limits: LIMITS,
      teamPriceCents: 40000,
    });
  });

  test('gives no prices when the latest season has none or the league has no season', async () => {
    const s = await setup();
    await setPrices(s, s.draftId, 9900);
    await expect(pricing(s)).resolves.toEqual({ available: true, limits: LIMITS });
    await expect(
      s.as('admin-a').query(api.seasons.getPricing, { leagueId: s.emptyId }),
    ).resolves.toEqual({ available: true, limits: LIMITS });
  });

  test('uses the minimum roster size the league raised', async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch('leagues', s.coedId, { minimumRosterSize: 6 }));
    await expect(pricing(s)).resolves.toMatchObject({ limits: { minimumTeamPriceCents: 1250 } });
  });
});

describe('fee settings that are not ready', () => {
  test.each([
    ['invalid', 'fee_settings_invalid', () => vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', 'abc')],
    ['unset', 'fee_settings_unset', () => vi.stubEnv('IS_TEST', undefined)],
  ])(
    '%s: a season is created with no prices, and nothing saves a price',
    async (_, code, breakSettings) => {
      const s = await setup({ season: { fees: COPIED } });
      await setPrices(s, s.draftId, 40000);
      breakSettings();
      await expect(
        s.organizer.query(api.seasons.getPricing, { leagueId: s.coedId }),
      ).resolves.toEqual({ available: false });
      await expect(
        s.organizer.mutation(api.seasons.create, { leagueId: s.coedId, ...WINTER }),
      ).resolves.toHaveProperty('seasonId');
      await expect(
        refusal(
          s.organizer.mutation(api.seasons.create, {
            leagueId: s.coedId,
            ...WINTER,
            slug: 'priced',
            teamPriceCents: 40000,
          }),
        ),
      ).resolves.toEqual({ code });

      const draft = await view(s, 'draft');
      expect(draft).toMatchObject({
        name: 'Draft',
        teamPriceCents: 40000,
        pricesLocked: false,
        pricesAvailable: false,
      });
      expect(draft).not.toHaveProperty('priceLimits');
      await expect(refusal(setPrices(s, s.draftId, 50000))).resolves.toEqual({ code });
      expect(await pricesOf(s, s.draftId)).toEqual({ teamPriceCents: 40000 });

      // A season published before has its own copy, so its prices still save.
      expect(await view(s, 'fall-2030')).toMatchObject({
        pricesAvailable: true,
        priceLimits: LIMITS,
      });
      await expect(setPrices(s, s.publishedId, 40000)).resolves.toBeNull();
    },
  );
});

describe('who may read and set prices', () => {
  const calls = (s: Setup, caller: ReturnType<Setup['as']> | Setup['t']) => ({
    create: () =>
      caller.mutation(api.seasons.create, {
        leagueId: s.coedId,
        ...WINTER,
        teamPriceCents: 40000,
      }),
    setPrices: () =>
      caller.mutation(api.seasons.setPrices, {
        seasonId: s.publishedId,
        teamPriceCents: 50000,
        playerPriceCents: 0,
        expected: { teamPriceCents: 0, playerPriceCents: 0 },
      }),
    getPricing: () => caller.query(api.seasons.getPricing, { leagueId: s.coedId }),
  });

  test.each(['admin-a', 'organizer-coed'])('%s may', async (who) => {
    const s = await setup();
    for (const call of Object.values(calls(s, s.as(who))))
      await expect(call()).resolves.not.toThrow();
    expect(await pricesOf(s, s.publishedId)).toEqual({ teamPriceCents: 50000 });
  });

  test.each([
    ['an organizer of another league', 'organizer-mens', 'Not allowed'],
    ['an org admin of another organization', 'admin-b', 'Not allowed'],
    ['the captain of a team in the season', 'captain', 'Not allowed'],
    ['a signed-out caller', null, 'Sign in required'],
  ])('%s is refused, and nothing changes', async (_, who, message) => {
    const s = await setup();
    await registrations['one team'](s);
    const before = await s.t.run((ctx) => ctx.db.query('seasons').collect());
    for (const call of Object.values(calls(s, who === null ? s.t : s.as(who)))) {
      await expect(call()).rejects.toThrow(message);
    }
    expect(await s.t.run((ctx) => ctx.db.query('seasons').collect())).toEqual(before);
  });

  test('an unknown season is refused as another organization’s is', async () => {
    const s = await setup();
    await expect(setPrices(s, s.goneId, 40000)).rejects.toThrow('Not allowed');
  });
});
