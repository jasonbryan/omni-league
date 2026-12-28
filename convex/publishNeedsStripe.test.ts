/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import type { ConnectedAccountStatus } from './lib/connectedAccounts';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import {
  defaultDivision,
  insertCampSession,
  insertDraftCamp,
  insertDraftLeague,
  insertDraftTournament,
  insertDraftTraining,
  insertSeason,
  insertTenant,
  insertTrainingClasses,
} from './lib/tenantWrites';
import {
  ACCOUNT,
  addPlatformBill,
  connectAccount,
  OTHER_ACCOUNT,
  refusal,
  stubPaymentEnv,
} from './paymentWorld.setup';
import schema from './schema';
import { modules } from './test.setup';

// 2027-01-04, a Monday, at noon UTC.
const NOW = Date.UTC(2027, 0, 4, 12, 0, 0);

const MESSAGE =
  "Your organization's Stripe account must be able to take payments before you publish.";
const REFUSED_ORGANIZER = { code: 'stripe_not_active', message: MESSAGE };
const REFUSED_ADMIN = {
  ...REFUSED_ORGANIZER,
  paymentsPath: '/app/organizations/org-a/payments',
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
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

const SEASON = {
  startDate: '2027-03-01',
  endDate: '2027-05-01',
  registrationDeadline: '2027-02-15',
  playersPerSide: 7,
  minimumRosterSize: 7,
};

const SESSION = {
  name: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  dailyStartTime: '09:00',
  dailyEndTime: '12:00',
  places: 20,
  registrationDeadline: '2027-07-01',
};

// 2027-02-02 is a Tuesday.
const PATTERN = {
  weekday: 2,
  startTime: '18:00',
  endTime: '19:00',
  firstDate: '2027-02-02',
  weeks: 3,
  placesPerClass: 12,
  registrationDeadline: '2027-02-01',
  allowSingleRegistration: false,
};

/** Every program of organization A that the tests publish, each a draft. */
async function insertDrafts(ctx: MutationCtx, a: Id<'organizations'>) {
  const [{ _id: field }] = await ctx.db.query('locations').collect();
  const place = { locationIds: [field] };
  const beach = { ...place, sport: 'beachVolleyball' } as const;
  const [league] = await ctx.db.query('leagues').collect();
  const draftLeagueId = await insertDraftLeague(ctx, a, {
    ...{ ...place, name: 'Draft League', slug: 'draft-league' },
    ...{ sport: 'soccer', division: defaultDivision('soccer') },
  });
  const draftLeague = (await ctx.db.get('leagues', draftLeagueId))!;
  const season = { ...SEASON, name: 'Spring 2027', slug: 'spring-2027' };
  const camp = (name: string, slug: string) =>
    insertDraftCamp(ctx, a, { ...beach, name, slug, minimumAge: 9, maximumAge: 14 });
  const training = (name: string, slug: string) =>
    insertDraftTraining(ctx, a, { ...beach, name, slug, coachName: 'Sam Coach' });
  const campId = await camp('Summer Camp', 'summer-camp');
  await insertCampSession(ctx, (await ctx.db.get('camps', campId))!, SESSION);
  const trainingId = await training('Serve Clinic', 'serve-clinic');
  await insertTrainingClasses(ctx, (await ctx.db.get('trainings', trainingId))!, PATTERN);
  return {
    leagueId: league._id,
    draftLeagueId,
    seasonId: await insertSeason(ctx, league, season),
    seasonOfDraftLeagueId: await insertSeason(ctx, draftLeague, season),
    tournamentId: await insertDraftTournament(ctx, a, {
      ...{ ...beach, name: 'Winter Classic', slug: 'winter-classic', maximumTeams: 16 },
      division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
      ...{ startDate: '2027-01-16', endDate: '2027-01-17', registrationDeadline: '2027-01-09' },
    }),
    campId,
    emptyCampId: await camp('Empty Camp', 'empty-camp'),
    trainingId,
    emptyTrainingId: await training('Empty Clinic', 'empty-clinic'),
  };
}

async function setup(account?: ConnectedAccountStatus) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const a = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [
        {
          ...{ name: 'Coed 7v7', sport: 'soccer', locations: ['Alpha Field'] },
          division: defaultDivision('soccer'),
        },
      ],
    });
    const drafts = await insertDrafts(ctx, a);
    const b = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [],
      leagues: [],
    });
    const user = (authUserId: string) =>
      ctx.db.insert('users', { authUserId, name: authUserId, adultConfirmedAt: 1 });
    const orgAdmin = { role: 'orgAdmin' as const, leagueIds: [] };
    await ctx.db.insert('memberships', {
      ...{ userId: await user('admin-a'), organizationId: a },
      ...orgAdmin,
    });
    const organizer = await user('organizer');
    await ctx.db.insert('memberships', {
      ...{ userId: organizer, organizationId: a, role: 'leagueOrganizer' },
      leagueIds: [drafts.leagueId],
      programIds: (await ctx.db.query('programs').collect()).map(({ _id }) => _id),
    });
    // An org admin elsewhere is still only an organizer here.
    await ctx.db.insert('memberships', { userId: organizer, organizationId: b, ...orgAdmin });
    await ctx.db.insert('memberships', {
      ...{ userId: await user('admin-b'), organizationId: b },
      ...orgAdmin,
    });
    if (account) await connectAccount(ctx, a, ACCOUNT, account);
    return { a, b, ...drafts };
  });
  return {
    t,
    ...ids,
    admin: t.withIdentity(identity('admin-a')),
    organizer: t.withIdentity(identity('organizer')),
    adminB: t.withIdentity(identity('admin-b')),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type Caller = Setup['admin'];

const everything = ({ t }: Setup) =>
  t.run(async (ctx) => ({
    organizations: await ctx.db.query('organizations').collect(),
    leagues: await ctx.db.query('leagues').collect(),
    programs: await ctx.db.query('programs').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    tournaments: await ctx.db.query('tournaments').collect(),
    camps: await ctx.db.query('camps').collect(),
    trainings: await ctx.db.query('trainings').collect(),
  }));

const PUBLISHES = [
  {
    type: 'season',
    publish: ({ seasonId }: Setup, who: Caller) => who.mutation(api.seasons.publish, { seasonId }),
    statusOf: async (ctx: MutationCtx, { seasonId }: Setup) =>
      (await ctx.db.get('seasons', seasonId))!.status,
  },
  {
    type: 'tournament',
    publish: ({ tournamentId }: Setup, who: Caller) =>
      who.mutation(api.tournaments.publish, { tournamentId }),
    statusOf: async (ctx: MutationCtx, { tournamentId }: Setup) => {
      const { programId } = (await ctx.db.get('tournaments', tournamentId))!;
      return (await ctx.db.get('programs', programId))!.status;
    },
  },
  {
    type: 'camp',
    publish: ({ campId }: Setup, who: Caller) => who.mutation(api.camps.publish, { campId }),
    statusOf: async (ctx: MutationCtx, { campId }: Setup) => {
      const { programId } = (await ctx.db.get('camps', campId))!;
      return (await ctx.db.get('programs', programId))!.status;
    },
  },
  {
    type: 'training program',
    publish: ({ trainingId }: Setup, who: Caller) =>
      who.mutation(api.trainings.publish, { trainingId }),
    statusOf: async (ctx: MutationCtx, { trainingId }: Setup) => {
      const { programId } = (await ctx.db.get('trainings', trainingId))!;
      return (await ctx.db.get('programs', programId))!.status;
    },
  },
] as const;

type Publish = (typeof PUBLISHES)[number];

async function expectRefused(s: Setup, { publish }: Publish, data: unknown = REFUSED_ADMIN) {
  const before = await everything(s);
  expect(await refusal(publish(s, s.admin))).toEqual(data);
  expect(await everything(s)).toEqual(before);
}

async function expectPublished(s: Setup, { publish, statusOf }: Publish) {
  expect(await publish(s, s.admin)).toBeNull();
  expect(await s.t.run((ctx) => statusOf(ctx, s))).toBe('published');
}

describe.each(PUBLISHES)('publishing a $type', (each) => {
  test.each([undefined, 'creating', 'onboarding', 'restricted'] as const)(
    'is refused, and changes nothing, while the Stripe account is %s',
    async (status) => {
      await expectRefused(await setup(status), each);
    },
  );

  test('works with an active Stripe account', async () => {
    await expectPublished(await setup('active'), each);
  });

  test("is refused while only another organization's account is active", async () => {
    const s = await setup();
    await s.t.run((ctx) => connectAccount(ctx, s.b, OTHER_ACCOUNT));
    await expectRefused(s, each);
  });

  test('gives the Payments page to an org admin of the organization only', async () => {
    const s = await setup();
    expect(await refusal(each.publish(s, s.admin))).toEqual(REFUSED_ADMIN);
    expect(await refusal(each.publish(s, s.organizer))).toEqual(REFUSED_ORGANIZER);
  });

  test('tells someone who may not publish it nothing about the account', async () => {
    const s = await setup();
    await expect(each.publish(s, s.adminB)).rejects.toThrow(/Not allowed/);
    await expect(each.publish(s, s.t as unknown as Caller)).rejects.toThrow(/Sign in required/);
  });

  test('again, once published, is never refused and changes nothing', async () => {
    const s = await setup('active');
    await each.publish(s, s.admin);
    const before = await everything(s);
    for (const status of ['restricted', 'disconnected'] as const) {
      await s.t.run(async (ctx) => {
        const [{ _id }] = await ctx.db.query('connectedAccounts').collect();
        await ctx.db.patch('connectedAccounts', _id, { status });
      });
      expect(await each.publish(s, s.admin)).toBeNull();
    }
    await s.t.run(async (ctx) => {
      const [{ _id }] = await ctx.db.query('connectedAccounts').collect();
      await ctx.db.delete('connectedAccounts', _id);
    });
    expect(await each.publish(s, s.organizer)).toBeNull();
    expect(await everything(s)).toEqual(before);
  });
});

describe.each(PUBLISHES)('publishing a $type outside a test deployment', (each) => {
  beforeEach(() => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('APPLICATION_FEE_PERCENT_BPS', '500');
    vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '200');
    vi.stubEnv('APPLICATION_FEE_SHOWN_TO_PAYER', 'false');
  });

  test('works with no account on a preview, where nobody can connect one', async () => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    await expectPublished(await setup(), each);
  });

  describe('on staging, where payments are simulated', () => {
    beforeEach(() => {
      vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
    });

    test.each([undefined, 'restricted'] as const)(
      'is refused while the account is %s',
      async (status) => {
        await expectRefused(await setup(status), each);
      },
    );

    test('works with an active account', async () => {
      await expectPublished(await setup('active'), each);
    });
  });

  test('is refused with no Stripe key and no preview origin, whatever the account', async () => {
    await expectRefused(await setup('active'), each);
  });

  test('needs an active account where a Stripe key is set', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_example');
    await expectRefused(await setup(), each);
    await expectPublished(await setup('active'), each);
  });
});

describe('which refusal comes first', () => {
  test.each([
    {
      first: 'a camp with no session',
      publish: ({ admin, emptyCampId }: Setup) =>
        admin.mutation(api.camps.publish, { campId: emptyCampId }),
      code: 'noSessions',
    },
    {
      first: 'a training program with no classes',
      publish: ({ admin, emptyTrainingId }: Setup) =>
        admin.mutation(api.trainings.publish, { trainingId: emptyTrainingId }),
      code: 'noClasses',
    },
  ])('$first is refused as such, with no Stripe account', async ({ publish, code }) => {
    expect(await refusal(publish(await setup()))).toMatchObject({ code });
  });

  test('a season of a draft league is refused as such, with no Stripe account', async () => {
    const { admin, seasonOfDraftLeagueId } = await setup();
    await expect(
      admin.mutation(api.seasons.publish, { seasonId: seasonOfDraftLeagueId }),
    ).rejects.toThrow('Publish the league first');
  });

  test.each(PUBLISHES.slice(0, 2))(
    "a $type's past-due bill, then its disconnected account, come before an account that takes no payments",
    async (each) => {
      const s = await setup('restricted');
      const billId = await addPlatformBill(s);
      await expectRefused(s, each, { code: 'platform_bill_past_due' });
      await s.t.run(async (ctx) => {
        await ctx.db.patch('platformBills', billId, { status: 'paid' });
        const [{ _id }] = await ctx.db.query('connectedAccounts').collect();
        await ctx.db.patch('connectedAccounts', _id, { status: 'disconnected' });
      });
      await expectRefused(s, each, { code: 'stripe_disconnected' });
    },
  );

  test.each(PUBLISHES.slice(2))(
    'a $type is refused for a disconnected account like for any other that takes no payments',
    async (each) => {
      await expectRefused(await setup('disconnected'), each);
    },
  );

  test('a season priced below the minimum shows that only once the account is active', async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch('seasons', s.seasonId, { teamPriceCents: 100 }));
    await expectRefused(s, PUBLISHES[0]);
    await s.t.run((ctx) => connectAccount(ctx, s.a));
    expect(await refusal(PUBLISHES[0].publish(s, s.admin))).toMatchObject({
      field: 'teamPrice',
      code: 'priceBelowMinimum',
    });
  });
});

test('a league publishes with no Stripe account', async () => {
  const { t, admin, draftLeagueId } = await setup();
  expect(await admin.mutation(api.leagues.publish, { leagueId: draftLeagueId })).toBeNull();
  expect((await t.run((ctx) => ctx.db.get('leagues', draftLeagueId)))!.status).toBe('published');
});
