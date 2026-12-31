/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { deriveDivisionFromName, formatLabel, isYouth } from './lib/divisions';
import { leagueDivisionLabel } from './lib/leagueDivision';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import {
  addCalendarDays,
  dateAtUtcMinus12,
  registrationIsOpen,
  seasonPhase,
} from './lib/registration';
import { searchWords } from './lib/searchQuery';
import { checkCampSessionFields } from './lib/campSessionInput';
import { checkSeasonFields } from './lib/seasonInput';
import { checkSeasonPrices, seasonPriceLimits } from './lib/seasonPricing';
import { WEEKDAY_NAMES, checkTrainingPattern, weekdayOf } from './lib/trainingPattern';
import { coachNamesOf } from './lib/programCoaches';
import { autoArchiveOf } from './lib/programFinish';
import { programStatus } from './lib/programStatus';
import { DEMO_ORGANIZATION_SLUGS, isReservedSlug, isSlug } from './lib/slugs';
import { sportName } from './lib/sports';
import {
  insertLeague,
  insertLocation,
  insertTenant,
  defaultDivision,
  restoreProgram,
} from './lib/tenantWrites';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import schema from './schema';
import * as seed from './seed';
import {
  insertLeagueWithProgram,
  modules,
  leagueRequiredFields,
  organizationRequiredFields,
} from './test.setup';

function setup() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

const ROWS = {
  organizations: 7,
  locations: 25,
  customLevels: 1,
  leagues: 47,
  seasons: 11,
  tournaments: 9,
  camps: 5,
  campSessions: 7,
  trainings: 4,
  trainingClasses: 20,
  connectedAccounts: 3,
  platformBills: 2,
};
const NO_ROWS = {
  organizations: 0,
  locations: 0,
  customLevels: 0,
  leagues: 0,
  seasons: 0,
  tournaments: 0,
  camps: 0,
  campSessions: 0,
  trainings: 0,
  trainingClasses: 0,
  connectedAccounts: 0,
  platformBills: 0,
};

async function counts(t: T) {
  return t.run(async (ctx) => ({
    organizations: (await ctx.db.query('organizations').collect()).length,
    locations: (await ctx.db.query('locations').collect()).length,
    customLevels: (await ctx.db.query('customLevels').collect()).length,
    leagues: (await ctx.db.query('leagues').collect()).length,
    seasons: (await ctx.db.query('seasons').collect()).length,
    tournaments: (await ctx.db.query('tournaments').collect()).length,
    camps: (await ctx.db.query('camps').collect()).length,
    campSessions: (await ctx.db.query('campSessions').collect()).length,
    trainings: (await ctx.db.query('trainings').collect()).length,
    trainingClasses: (await ctx.db.query('trainingClasses').collect()).length,
    connectedAccounts: (await ctx.db.query('connectedAccounts').collect()).length,
    platformBills: (await ctx.db.query('platformBills').collect()).length,
  }));
}

async function snapshot(t: T) {
  return t.run(async (ctx) => ({
    organizations: await ctx.db.query('organizations').collect(),
    locations: await ctx.db.query('locations').collect(),
    leagues: await ctx.db.query('leagues').collect(),
    seasons: await ctx.db.query('seasons').collect(),
  }));
}

async function sportRecount(t: T) {
  return t.run(async (ctx) => {
    const leagues = await ctx.db.query('leagues').collect();
    const locations = await ctx.db.query('locations').collect();
    const result: Record<
      string,
      { leagues: Record<string, number>; locations: Record<string, number>; rows: string[] }
    > = {};
    for (const organization of await ctx.db.query('organizations').collect()) {
      const own = leagues.filter(
        (league) => league.organizationId === organization._id && league.status === 'published',
      );
      const leagueCounts: Record<string, number> = {};
      const locationCounts: Record<string, number> = {};
      const rows: string[] = [];
      for (const sport of ['beachVolleyball', 'soccer', 'softball']) {
        const ofSport = own.filter((league) => league.sport === sport);
        if (ofSport.length === 0) continue;
        leagueCounts[sport] = ofSport.length;
        const perLocation = new Map<string, number>();
        for (const league of ofSport) {
          for (const id of new Set(league.locationIds)) {
            const name = locations.find((location) => location._id === id)?.name ?? '?';
            perLocation.set(name, (perLocation.get(name) ?? 0) + 1);
          }
        }
        locationCounts[sport] = perLocation.size;
        for (const [name, count] of perLocation) rows.push(`${sport}:${name}:${count}`);
      }
      result[organization.slug] = {
        leagues: leagueCounts,
        locations: Object.fromEntries(Object.entries(locationCounts).filter(([, n]) => n > 0)),
        rows: rows.sort(),
      };
    }
    return result;
  });
}

async function sportStored(t: T) {
  return t.run(async (ctx) => {
    const locations = await ctx.db.query('locations').collect();
    const rows = await ctx.db.query('sportLocations').collect();
    const result: Record<
      string,
      { leagues: Record<string, number>; locations: Record<string, number>; rows: string[] }
    > = {};
    for (const organization of await ctx.db.query('organizations').collect()) {
      result[organization.slug] = {
        leagues: organization.sportLeagueCounts,
        locations: Object.fromEntries(
          Object.entries(organization.sportLocationCounts).filter(([, n]) => n > 0),
        ),
        rows: rows
          .filter((row) => row.organizationId === organization._id)
          .map(
            (row) =>
              `${row.sport}:${locations.find((l) => l._id === row.locationId)?.name}:${row.leagueCount}`,
          )
          .sort(),
      };
    }
    return result;
  });
}

async function insertRaw(t: T): Promise<void> {
  await t.run(async (ctx) => {
    const organizationId = await ctx.db.insert('organizations', {
      ...organizationRequiredFields('Old Club'),
      name: 'Old Club',
      slug: 'old-club',
    });
    const field = await ctx.db.insert('locations', {
      organizationId,
      name: 'Old Field',
      address: '1 Old Road',
      sortName: 'old field',
    });
    await ctx.db.insert('locations', {
      organizationId,
      name: 'Other Field',
      address: '2 Road',
      sortName: 'other field',
    });
    await insertLeagueWithProgram(ctx, {
      ...leagueRequiredFields('softball', 'Beta League'),
      organizationId,
      name: 'Beta League',
      slug: 'beta-league',
      sport: 'softball',
      locationIds: [],
    });
    await insertLeagueWithProgram(ctx, {
      ...leagueRequiredFields('soccer', 'alpha League'),
      organizationId,
      name: 'alpha League',
      slug: 'alpha-league',
      sport: 'soccer',
      locationIds: [field],
    });
  });
}

// 18:00 UTC on Oct 27 is 06:00 on Oct 27 at UTC-12.
const RUN = Date.UTC(2026, 9, 27, 18);

beforeEach(() => {
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(RUN);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('seed:demo', () => {
  test('on an empty deployment, creates every demo organization and returns the inserted counts', async () => {
    const t = setup();
    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual(ROWS);
    expect(await counts(t)).toEqual(ROWS);
  });

  test('gives two demo organizations an active Stripe account, one a restricted account, and the rest none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});

    const accounts = await t.run(async (ctx) => {
      const rows = await ctx.db.query('connectedAccounts').collect();
      return Promise.all(
        rows.map(async (row) => ({
          slug: (await ctx.db.get('organizations', row.organizationId))?.slug,
          id: row.stripeAccountId,
          status: row.status,
          requirements: row.requirementsDue.length,
          contactEmail: row.contactEmail,
        })),
      );
    });

    const contactEmail = 'owner@demo.omni-league.test';
    expect(accounts).toEqual([
      {
        slug: 'gulf-coast-sport-social',
        id: 'acct_demo_gulf_coast',
        status: 'active',
        requirements: 0,
        contactEmail,
      },
      {
        slug: 'saguaro-valley-softball',
        id: 'acct_demo_saguaro',
        status: 'active',
        requirements: 0,
        contactEmail,
      },
      {
        slug: 'rockport-sand-volleyball',
        id: 'acct_demo_rockport',
        status: 'restricted',
        requirements: 2,
        contactEmail,
      },
    ]);
  });

  test('adds the two Later draft seasons and the seven published ones of Gulf Coast Sport & Social, a draft of Rockport Sand Volleyball, and one of Saguaro Valley Softball, as seasons.create would take them', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const rows = await t.run(async (ctx) => {
      const seasons = await ctx.db.query('seasons').collect();
      const result = [];
      for (const season of seasons) {
        const league = (await ctx.db.get('leagues', season.leagueId))!;
        const organization = (await ctx.db.get('organizations', season.organizationId))!;
        result.push({
          organization: organization.slug,
          league: league.slug,
          season,
          leagueDivision: {
            playersPerSide: league.playersPerSide,
            minimumRosterSize: league.minimumRosterSize ?? league.playersPerSide,
          },
        });
      }
      return result;
    });
    expect(
      rows.map(({ organization, league, season }) => ({
        organization,
        league,
        name: season.name,
        slug: season.slug,
        playersPerSide: season.playersPerSide,
        minimumRosterSize: season.minimumRosterSize,
        startDate: season.startDate,
        endDate: season.endDate,
        registrationDeadline: season.registrationDeadline,
        status: season.status,
        maxTeams: season.maxTeams,
        maxRosterSize: season.maxRosterSize,
      })),
    ).toEqual([
      {
        organization: 'gulf-coast-sport-social',
        league: 'sunday-reverse-coed-4s',
        name: 'Later season',
        slug: 'later-season',
        playersPerSide: 4,
        minimumRosterSize: 4,
        startDate: '2027-05-08',
        endDate: '2027-07-10',
        registrationDeadline: '2027-04-24',
        status: 'draft',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'coed-7v7-rec',
        name: 'Later season',
        slug: 'later-season',
        playersPerSide: 7,
        minimumRosterSize: 7,
        startDate: '2027-05-04',
        endDate: '2027-07-06',
        registrationDeadline: '2027-04-20',
        status: 'draft',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'sunday-reverse-coed-4s',
        name: 'Upcoming season',
        slug: 'upcoming-season',
        playersPerSide: 4,
        minimumRosterSize: 4,
        startDate: '2027-01-30',
        endDate: '2027-04-24',
        registrationDeadline: '2027-01-16',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: 6,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'coed-7v7-rec',
        name: 'Upcoming season',
        slug: 'upcoming-season',
        playersPerSide: 7,
        minimumRosterSize: 7,
        startDate: '2027-01-26',
        endDate: '2027-04-20',
        registrationDeadline: '2027-01-12',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'thursday-night-coed-2s',
        name: 'Upcoming season',
        slug: 'upcoming-season',
        playersPerSide: 2,
        minimumRosterSize: 2,
        startDate: '2027-01-27',
        endDate: '2027-04-21',
        registrationDeadline: '2027-01-13',
        status: 'published',
        maxTeams: 2,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'sunday-reverse-coed-4s',
        name: 'Current season',
        slug: 'current-season',
        playersPerSide: 4,
        minimumRosterSize: 4,
        startDate: '2026-10-13',
        endDate: '2026-12-22',
        registrationDeadline: '2026-10-06',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'coed-7v7-rec',
        name: 'Next season',
        slug: 'next-season',
        playersPerSide: 7,
        minimumRosterSize: 7,
        startDate: '2026-11-01',
        endDate: '2027-01-24',
        registrationDeadline: '2026-10-25',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'coed-7v7-rec',
        name: 'Past season',
        slug: 'past-season',
        playersPerSide: 7,
        minimumRosterSize: 7,
        startDate: '2026-08-25',
        endDate: '2026-10-20',
        registrationDeadline: '2026-08-18',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'gulf-coast-sport-social',
        league: 'wednesday-coed-slow-pitch',
        name: 'Last season',
        slug: 'last-season',
        playersPerSide: 10,
        minimumRosterSize: 10,
        startDate: '2026-08-31',
        endDate: '2026-10-26',
        registrationDeadline: '2026-08-24',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'rockport-sand-volleyball',
        league: 'wednesday-coed-2s',
        name: 'First season',
        slug: 'first-season',
        playersPerSide: 2,
        minimumRosterSize: 2,
        startDate: '2027-01-09',
        endDate: '2027-03-13',
        registrationDeadline: '2026-12-26',
        status: 'draft',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
      {
        organization: 'saguaro-valley-softball',
        league: 'friday-night-coed-slow-pitch',
        name: 'Upcoming season',
        slug: 'upcoming-season',
        playersPerSide: 10,
        minimumRosterSize: 10,
        startDate: '2027-02-01',
        endDate: '2027-04-26',
        registrationDeadline: '2027-01-18',
        status: 'published',
        maxTeams: undefined,
        maxRosterSize: undefined,
      },
    ]);
    for (const { leagueDivision, season } of rows) {
      expect(
        checkSeasonFields({
          name: season.name,
          slug: season.slug,
          startDate: season.startDate,
          endDate: season.endDate,
          registrationDeadline: season.registrationDeadline,
          maxTeams: season.maxTeams,
          maxRosterSize: season.maxRosterSize,
          minimumRosterSize: season.minimumRosterSize,
        }),
      ).toEqual({});
      expect({
        playersPerSide: season.playersPerSide,
        minimumRosterSize: season.minimumRosterSize,
      }).toEqual(leagueDivision);
    }
  });

  test('prices five seasons, leaves the others free, and gives each one published the test fee settings', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const rows = await t.run(async (ctx) => {
      const seasons = await ctx.db.query('seasons').collect();
      return Promise.all(
        seasons.map(async (season) => ({
          key: `${(await ctx.db.get('leagues', season.leagueId))!.slug} / ${season.slug}`,
          season,
        })),
      );
    });
    const priced = Object.fromEntries(
      rows
        .filter(({ season }) => season.teamPriceCents ?? season.playerPriceCents)
        .map(({ key, season }) => [key, [season.teamPriceCents, season.playerPriceCents]]),
    );
    expect(priced).toEqual({
      'sunday-reverse-coed-4s / upcoming-season': [40000, undefined],
      'sunday-reverse-coed-4s / later-season': [40000, undefined],
      'coed-7v7-rec / upcoming-season': [undefined, 6000],
      'coed-7v7-rec / next-season': [undefined, 6000],
      'friday-night-coed-slow-pitch / upcoming-season': [100000, undefined],
    });
    for (const { key, season } of rows) {
      const { bps, floorCents, shownToPayer } = TEST_FEE_SETTINGS;
      const published = season.status === 'published';
      expect([season.feePercentBps, season.feeFloorCents, season.feeShownToPayer], key).toEqual(
        published ? [bps, floorCents, shownToPayer] : [undefined, undefined, undefined],
      );
      expect(
        checkSeasonPrices(season, seasonPriceLimits(floorCents, season.minimumRosterSize)),
        key,
      ).toEqual({});
    }
    const fours = rows.filter(({ key }) => key.startsWith('sunday-reverse-coed-4s'));
    const latest = fours.reduce((a, b) => (a.season.startDate > b.season.startDate ? a : b));
    expect(latest.key, 'the season the create form starts from').toBe(
      'sunday-reverse-coed-4s / later-season',
    );
  });

  test('leaves a season already under a demo slug alone, whatever its status, and inserts the other', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.run(async (ctx) => {
      const seasons = await ctx.db.query('seasons').collect();
      const coed = seasons.find((s) => s.slug === 'later-season' && s.playersPerSide === 7)!;
      await ctx.db.patch('seasons', coed._id, { status: 'published', minimumRosterSize: 9 });
      const other = seasons.find((s) => s.slug === 'later-season' && s.playersPerSide === 4)!;
      await ctx.db.delete('seasons', other._id);
    });
    const before = await t.run((ctx) => ctx.db.query('seasons').collect());

    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual({
      ...NO_ROWS,
      seasons: 1,
    });
    const after = await t.run((ctx) => ctx.db.query('seasons').collect());
    expect(after).toHaveLength(11);
    for (const season of before) expect(after).toContainEqual(season);
    expect(
      after.find((season) => season.slug === 'later-season' && season.playersPerSide === 7),
    ).toMatchObject({ status: 'published', minimumRosterSize: 9 });
  });

  test('on a deployment where the draft seasons were already seeded, inserts the four published upcoming-season seasons, leaves the later-season drafts unchanged, and a second run inserts nothing', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.run(async (ctx) => {
      for (const season of await ctx.db.query('seasons').collect()) {
        if (season.slug === 'upcoming-season') await ctx.db.delete('seasons', season._id);
      }
    });
    const drafts = await t.run((ctx) => ctx.db.query('seasons').collect());
    expect(drafts.map((season) => [season.slug, season.status])).toEqual([
      ['later-season', 'draft'],
      ['later-season', 'draft'],
      ['current-season', 'published'],
      ['next-season', 'published'],
      ['past-season', 'published'],
      ['last-season', 'published'],
      ['first-season', 'draft'],
    ]);

    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual({
      ...NO_ROWS,
      seasons: 4,
    });
    const after = await t.run((ctx) => ctx.db.query('seasons').collect());
    expect(after).toHaveLength(11);
    for (const draft of drafts) expect(after).toContainEqual(draft);
    const upcoming = after.filter((season) => season.slug === 'upcoming-season');
    expect(
      upcoming.map((season) => [season.name, season.status, season.playersPerSide]).sort(),
    ).toEqual([
      ['Upcoming season', 'published', 10],
      ['Upcoming season', 'published', 2],
      ['Upcoming season', 'published', 4],
      ['Upcoming season', 'published', 7],
    ]);

    const settled = await snapshot(t);
    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual({
      ...NO_ROWS,
    });
    expect(await snapshot(t)).toEqual(settled);
  });

  test('the published demo seasons write no organization row, and a league’s only change is its publishedSeasonCount', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const before = await t.run(async (ctx) => ({
      organizations: await ctx.db.query('organizations').collect(),
      leagues: await ctx.db.query('leagues').collect(),
    }));
    // Deleting the seasons directly bypasses the writers: reset the counters with them.
    await t.run(async (ctx) => {
      for (const season of await ctx.db.query('seasons').collect()) {
        if (season.slug !== 'upcoming-season') continue;
        await ctx.db.delete('seasons', season._id);
        const league = (await ctx.db.get('leagues', season.leagueId))!;
        await ctx.db.patch('leagues', season.leagueId, {
          publishedSeasonCount: league.publishedSeasonCount - 1,
        });
      }
    });
    await t.mutation(internal.seed.insertDemoData, {});
    expect(
      await t.run(async (ctx) => ({
        organizations: await ctx.db.query('organizations').collect(),
        leagues: await ctx.db.query('leagues').collect(),
      })),
    ).toEqual(before);
  });

  test('the demo admin administers an organization with exactly one location and a league', () => {
    const administered = seed.DEMO_ACCOUNTS.admin.memberships
      .filter((membership) => membership.role === 'admin')
      .map((membership) => membership.organizationSlug);
    const single = seed.DEMO.filter(
      (tenant) =>
        administered.includes(tenant.organization.slug) &&
        tenant.locations.length === 1 &&
        tenant.leagues.length > 0,
    );
    expect(single.map((tenant) => tenant.organization.slug)).toEqual(['rockport-sand-volleyball']);
  });

  test('every demo organization slug is a valid slug and reserved, so a created organization never gets demo rows', () => {
    expect(seed.DEMO.map((tenant) => tenant.organization.slug).sort()).toEqual(
      [...DEMO_ORGANIZATION_SLUGS].sort(),
    );
    for (const { organization } of seed.DEMO) {
      expect(isSlug(organization.slug), organization.slug).toBe(true);
      expect(isReservedSlug(organization.slug), organization.slug).toBe(true);
    }
  });

  test('keeps the two mockup organizations exactly as the mockup shows them', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});

    const gulf = await t.query(api.organizations.getPublicPage, {
      slug: 'gulf-coast-sport-social',
    });
    expect(gulf).toEqual({
      name: 'Gulf Coast Sport & Social',
      slug: 'gulf-coast-sport-social',
      cityState: 'Corpus Christi, TX',
      leagueCount: 5,
      locationCount: 3,
      sportCount: 3,
      sports: [
        {
          key: 'beachVolleyball',
          segment: 'beach-volleyball',
          name: 'Beach volleyball',
          leagueCount: 2,
          locationCount: 1,
        },
        { key: 'soccer', segment: 'soccer', name: 'Soccer', leagueCount: 2, locationCount: 1 },
        {
          key: 'softball',
          segment: 'softball',
          name: 'Softball',
          leagueCount: 1,
          locationCount: 2,
        },
      ],
    });
    const gulfLocations = await t.query(api.organizations.listPublicLocations, {
      slug: 'gulf-coast-sport-social',
      page: 1,
    });
    const gulfLeagues = await t.query(api.organizations.listPublicLeagues, {
      slug: 'gulf-coast-sport-social',
      page: 1,
    });
    expect(gulfLocations.rows).toEqual([
      {
        name: 'Bayside Athletic Complex',
        address: '4410 Gullwing Commons Dr, Corpus Christi, TX 78412',
        sportNames: ['Soccer', 'Softball'],
      },
      {
        name: 'Flour Bluff Softball Park',
        address: '2001 Bluff Diamond Rd, Corpus Christi, TX 78418',
        sportNames: ['Softball'],
      },
      {
        name: 'North Beach Sand Courts',
        address: '3500 Sandcourt Ln, Corpus Christi, TX 78402',
        sportNames: ['Beach volleyball'],
      },
    ]);
    expect(gulfLeagues.rows.map((league) => [league.name, league.divisionLabel])).toEqual([
      ['Coed 7v7 Rec', 'Coed · 7v7 · Rec'],
      ['Men Over-30 11v11', 'Men · 11v11 · Rec · 30+'],
      ['Sunday Reverse Coed 4s', 'Coed · 4v4 · BB'],
      ['Thursday Night Coed 2s', 'Coed · 2v2 · B'],
      ['Wednesday Coed Slow-Pitch', 'Coed · 10v10 · Rec'],
    ]);
    expect(
      gulfLeagues.rows.map((league) => [league.name, league.sportName, league.locationNames]),
    ).toEqual([
      ['Coed 7v7 Rec', 'Soccer', ['Bayside Athletic Complex']],
      ['Men Over-30 11v11', 'Soccer', ['Bayside Athletic Complex']],
      ['Sunday Reverse Coed 4s', 'Beach volleyball', ['North Beach Sand Courts']],
      ['Thursday Night Coed 2s', 'Beach volleyball', ['North Beach Sand Courts']],
      [
        'Wednesday Coed Slow-Pitch',
        'Softball',
        ['Flour Bluff Softball Park', 'Bayside Athletic Complex'],
      ],
    ]);

    expect(
      await t.query(api.organizations.getPublicPage, {
        slug: 'port-aransas-beach-volleyball-club',
      }),
    ).toEqual({
      name: 'Port Aransas Beach Volleyball Club',
      slug: 'port-aransas-beach-volleyball-club',
      cityState: 'Port Aransas, TX',
      leagueCount: 0,
      locationCount: 0,
      sportCount: 0,
      sports: [],
    });
  });

  test('covers every sport in at least 2 organizations, one multi-sport and one empty organization', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { organizations, locations, leagues } = await snapshot(t);

    expect(organizations.length).toBeGreaterThanOrEqual(4);
    expect(locations.length).toBeGreaterThanOrEqual(8);
    expect(leagues.length).toBeGreaterThanOrEqual(12);

    const sportsByOrganization = new Map(
      organizations.map((organization) => [
        organization._id,
        new Set(
          leagues
            .filter((league) => league.organizationId === organization._id)
            .map((league) => league.sport),
        ),
      ]),
    );
    for (const sport of ['beachVolleyball', 'soccer', 'softball'] as const) {
      const holders = [...sportsByOrganization.values()].filter((sports) => sports.has(sport));
      expect({ sport, organizations: holders.length >= 2 }).toEqual({
        sport,
        organizations: true,
      });
    }
    expect([...sportsByOrganization.values()].some((sports) => sports.size > 1)).toBe(true);

    const empty = organizations.filter(
      (organization) =>
        !locations.some((location) => location.organizationId === organization._id) &&
        !leagues.some((league) => league.organizationId === organization._id),
    );
    expect(empty.map((organization) => organization.slug)).toEqual([
      'port-aransas-beach-volleyball-club',
    ]);

    for (const league of leagues) {
      expect(league.locationIds.length).toBeGreaterThan(0);
      for (const locationId of league.locationIds) {
        const location = locations.find((candidate) => candidate._id === locationId);
        expect(location?.organizationId).toBe(league.organizationId);
      }
    }
  });

  test('every demo organization has a public page', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { organizations } = await snapshot(t);
    for (const { slug } of organizations) {
      const page = await t.query(api.organizations.getPublicPage, { slug });
      expect(page?.slug).toBe(slug);
    }
  });

  test('a second run inserts nothing, returns zero counts, and changes no row', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const before = await snapshot(t);
    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual({
      ...NO_ROWS,
    });
    expect(await snapshot(t)).toEqual(before);
  });

  test('inserts exactly a missing demo location and a missing demo league, with its links', async () => {
    const t = setup();
    const gulfId = await t.run((ctx) =>
      insertTenant(ctx, {
        organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
        locations: [
          {
            name: 'Bayside Athletic Complex',
            address: '4410 Gullwing Commons Dr, Corpus Christi, TX 78412',
          },
          {
            name: 'North Beach Sand Courts',
            address: '3500 Sandcourt Ln, Corpus Christi, TX 78402',
          },
        ],
        leagues: [
          {
            name: 'Coed 7v7 Rec',
            sport: 'soccer',
            locations: ['Bayside Athletic Complex'],
            division: defaultDivision('soccer'),
          },
          {
            name: 'Men Over-30 11v11',
            sport: 'soccer',
            locations: ['Bayside Athletic Complex'],
            division: defaultDivision('soccer'),
          },
          {
            name: 'Sunday Reverse Coed 4s',
            sport: 'beachVolleyball',
            locations: ['North Beach Sand Courts'],
            division: defaultDivision('beachVolleyball'),
          },
          {
            name: 'Thursday Night Coed 2s',
            sport: 'beachVolleyball',
            locations: ['North Beach Sand Courts'],
            division: defaultDivision('beachVolleyball'),
          },
        ],
      }),
    );
    const before = await snapshot(t);

    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual({
      organizations: ROWS.organizations - 1,
      locations: ROWS.locations - 2,
      customLevels: ROWS.customLevels,
      leagues: ROWS.leagues - 4,
      seasons: ROWS.seasons,
      tournaments: ROWS.tournaments,
      camps: ROWS.camps,
      campSessions: ROWS.campSessions,
      trainings: ROWS.trainings,
      trainingClasses: ROWS.trainingClasses,
      connectedAccounts: ROWS.connectedAccounts,
      platformBills: ROWS.platformBills,
    });

    const after = await snapshot(t);
    expect(after.locations.slice(0, before.locations.length)).toEqual(before.locations);
    const withoutSeasonCount = (league: Doc<'leagues'>) => ({ ...league, publishedSeasonCount: 0 });
    expect(after.leagues.slice(0, before.leagues.length).map(withoutSeasonCount)).toEqual(
      before.leagues.map(withoutSeasonCount),
    );
    const gulf = after.organizations.find((organization) => organization._id === gulfId);
    expect(gulf).toEqual({
      ...before.organizations[0],
      leagueCount: 5,
      draftLeagueCount: 1,
      locationCount: 3,
      sportLeagueCounts: { beachVolleyball: 2, soccer: 2, softball: 1 },
      sportLocationCounts: { beachVolleyball: 1, soccer: 1, softball: 2 },
    });

    const leagues = await t.query(api.organizations.listPublicLeagues, {
      slug: 'gulf-coast-sport-social',
      page: 1,
    });
    expect(leagues.rows.find((league) => league.name === 'Wednesday Coed Slow-Pitch')).toEqual(
      expect.objectContaining({
        sportName: 'Softball',
        locationNames: ['Flour Bluff Softball Park', 'Bayside Athletic Complex'],
      }),
    );
  });

  test('every counter equals a recount after the writers, testing:addLeague, and an incremental run', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const t = setup();
    await t.run(async (ctx) => {
      const id = await insertTenant(ctx, {
        organization: { name: 'Front Range Rec Sports', slug: 'front-range-rec-sports' },
        locations: [
          { name: 'Larkspur Turf Center', address: '455 Larkspur Mesa Dr, Lakewood, CO 80228' },
        ],
        leagues: [
          {
            name: 'Coed 6v6 Indoor',
            sport: 'soccer',
            locations: ['Larkspur Turf Center'],
            division: defaultDivision('soccer'),
          },
        ],
      });
      await insertLocation(ctx, id, {
        name: 'Bluebird Softball Complex',
        address: '7720 Bluebird Ridge Rd, Aurora, CO 80016',
      });
      await insertLeague(ctx, id, {
        name: 'Monday Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Bluebird Softball Complex'],
        division: defaultDivision('softball'),
      });
    });
    await t.mutation(internal.testing.addLeague, {
      organizationSlug: 'front-range-rec-sports',
      name: 'Extra League',
      sport: 'soccer',
      locations: ['Larkspur Turf Center'],
    });

    await t.mutation(internal.seed.insertDemoData, {});

    const { organizations, locations, leagues } = await snapshot(t);
    for (const organization of organizations) {
      const held = leagues.filter((league) => league.organizationId === organization._id);
      expect([
        organization.slug,
        organization.leagueCount,
        organization.draftLeagueCount,
        organization.locationCount,
      ]).toEqual([
        organization.slug,
        held.filter((league) => league.status === 'published').length,
        held.filter((league) => league.status === 'draft').length,
        locations.filter((location) => location.organizationId === organization._id).length,
      ]);
    }
    expect(organizations.find((o) => o.slug === 'front-range-rec-sports')).toMatchObject({
      leagueCount: 7,
      locationCount: 3,
    });
    for (const row of [...locations, ...leagues]) {
      expect(row.sortName, row.name).toBe(row.name.toLowerCase());
    }
    const stored = await sportStored(t);
    expect(stored).toEqual(await sportRecount(t));
    expect(stored['front-range-rec-sports']).toEqual({
      leagues: { soccer: 5, softball: 2 },
      locations: { soccer: 2, softball: 2 },
      rows: [
        'soccer:Cottonwood Creek Fields:2',
        'soccer:Larkspur Turf Center:3',
        'softball:Bluebird Softball Complex:2',
        'softball:Cottonwood Creek Fields:1',
      ],
    });
  });

  test('leaves a non-demo organization, its locations, and its leagues unchanged', async () => {
    const t = setup();
    await t.run((ctx) =>
      insertTenant(ctx, {
        organization: { name: 'Existing Club', slug: 'existing-club' },
        locations: [
          { name: 'Bayside Athletic Complex', address: '1 Existing Way, Springfield, IL 62701' },
        ],
        leagues: [
          {
            name: 'Coed 7v7 Rec',
            sport: 'soccer',
            locations: ['Bayside Athletic Complex'],
            division: defaultDivision('soccer'),
          },
        ],
      }),
    );
    const before = await snapshot(t);

    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual(ROWS);

    const after = await snapshot(t);
    expect(after.organizations[0]).toEqual(before.organizations[0]);
    expect(after.locations[0]).toEqual(before.locations[0]);
    expect(after.leagues[0]).toEqual(before.leagues[0]);
    expect(await counts(t)).toEqual({
      organizations: ROWS.organizations + 1,
      locations: ROWS.locations + 1,
      customLevels: ROWS.customLevels,
      leagues: ROWS.leagues + 1,
      seasons: ROWS.seasons,
      tournaments: ROWS.tournaments,
      camps: ROWS.camps,
      campSessions: ROWS.campSessions,
      trainings: ROWS.trainings,
      trainingClasses: ROWS.trainingClasses,
      connectedAccounts: ROWS.connectedAccounts,
      platformBills: ROWS.platformBills,
    });
  });

  test.each([
    ['unset', undefined],
    ['empty', ''],
    ['another string', '^https://.*\\.netlify\\.app$'],
    ['the pattern with a trailing space', `${PREVIEW_ORIGIN_PATTERN} `],
  ])('throws and writes nothing when PREVIEW_ORIGIN_PATTERN is %s', async (_, value) => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', value);
    const t = setup();
    await insertRaw(t);
    const before = await snapshot(t);
    await expect(t.mutation(internal.seed.insertDemoData, {})).rejects.toThrow(
      /PREVIEW_ORIGIN_PATTERN/,
    );
    expect(await snapshot(t)).toEqual(before);
  });

  test('runs without IS_TEST (previews and staging never set it)', async () => {
    vi.stubEnv('IS_TEST', undefined);
    const t = setup();
    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual(ROWS);
  });

  test('every export is an internal function, so no client can call it', () => {
    const {
      DEMO,
      DEMO_RUN_SEASONS,
      DEMO_TOURNAMENTS,
      DEMO_ARCHIVED_TOURNAMENT,
      DEMO_CAMPS,
      DEMO_ACCOUNTS,
      DEMO_ACCOUNT_DOMAIN,
      DEMO_TEAM_SEASON,
      DEMO_CAPTAINS,
      DEMO_TEAMS,
      DEMO_TOURNAMENT,
      DEMO_TOURNAMENT_TEAMS,
      DEMO_BRACKET_TOURNAMENT,
      DEMO_BRACKET_TEAMS,
      DEMO_POOL_TOURNAMENT,
      DEMO_POOL_TEAMS,
      DEMO_HARVEST_TOURNAMENT,
      DEMO_HARVEST_TEAMS,
      DEMO_DOUBLE_TOURNAMENT,
      DEMO_DOUBLE_TEAMS,
      DEMO_FULL_SEASON,
      DEMO_FULL_SEASON_TEAMS,
      DEMO_WAITLIST_ENTRY,
      DEMO_FULL_TOURNAMENT,
      DEMO_FULL_TOURNAMENT_TEAMS,
      DEMO_TOURNAMENT_WAITLIST_ENTRY,
      DEMO_FREE_AGENT_PEOPLE,
      DEMO_FREE_AGENTS,
      ...functions
    } = seed;
    expect(Array.isArray(DEMO)).toBe(true);
    expect(Array.isArray(DEMO_RUN_SEASONS)).toBe(true);
    expect(Array.isArray(DEMO_TOURNAMENTS)).toBe(true);
    expect(DEMO_ARCHIVED_TOURNAMENT).toBeTypeOf('object');
    expect(Array.isArray(DEMO_CAMPS)).toBe(true);
    expect(Object.keys(DEMO_ACCOUNTS)).toEqual([
      'owner',
      'admin',
      'organizer',
      'coach',
      'player',
      'captain',
      'guardian',
    ]);
    expect(DEMO_ACCOUNT_DOMAIN).toBe('demo.omni-league.test');
    expect(DEMO_TEAM_SEASON.seasonSlug).toBe('upcoming-season');
    expect(DEMO_FULL_SEASON.seasonSlug).toBe('upcoming-season');
    expect(DEMO_CAPTAINS).toHaveLength(3);
    expect(DEMO_TEAMS).toHaveLength(4);
    expect(DEMO_TOURNAMENT.tournamentSlug).toBe('gulf-coast-beach-open');
    expect(DEMO_BRACKET_TOURNAMENT.tournamentSlug).toBe('labor-day-sand-slam');
    expect(DEMO_BRACKET_TEAMS).toHaveLength(6);
    expect(DEMO_POOL_TOURNAMENT.tournamentSlug).toBe('fall-pool-play-open');
    expect(DEMO_POOL_TEAMS).toHaveLength(8);
    expect(DEMO_HARVEST_TOURNAMENT.tournamentSlug).toBe('harvest-pools-classic');
    expect(DEMO_HARVEST_TEAMS).toHaveLength(6);
    expect(DEMO_DOUBLE_TOURNAMENT.tournamentSlug).toBe('double-trouble-doubles');
    expect(DEMO_DOUBLE_TEAMS).toHaveLength(6);
    expect(DEMO_TOURNAMENT_TEAMS.map((team) => team.name)).toEqual([
      'Sand Crabs',
      'Beach Bombers',
      'Set Point',
      'Spike Squad',
    ]);
    expect(DEMO_TOURNAMENT_TEAMS[0]?.captainEmail).toBe(`player@${DEMO_ACCOUNT_DOMAIN}`);
    expect(DEMO_FULL_SEASON.leagueSlug).toBe('thursday-night-coed-2s');
    expect(DEMO_FULL_SEASON_TEAMS).toHaveLength(2);
    expect(DEMO_WAITLIST_ENTRY.teamName).toBe('Late Lobsters');
    expect(DEMO_FULL_TOURNAMENT.tournamentSlug).toBe('gulf-coast-king-of-the-beach');
    expect(DEMO_FULL_TOURNAMENT_TEAMS).toHaveLength(4);
    expect(DEMO_TOURNAMENT_WAITLIST_ENTRY.teamName).toBe('Sunrise Setters');
    expect(DEMO_FREE_AGENT_PEOPLE).toHaveLength(3);
    expect(DEMO_FREE_AGENTS).toHaveLength(7);
    const exports = Object.entries(functions);
    expect(exports.map(([name]) => name).sort()).toEqual([
      'demo',
      'demoLogosNeeded',
      'findDemoCredential',
      'findFictionalDemoUser',
      'grantDemoMemberships',
      'insertDemoCampRegistration',
      'insertDemoCampWaitlist',
      'insertDemoCoachInvite',
      'insertDemoData',
      'insertDemoFeeLimit',
      'insertDemoFreeAgents',
      'insertDemoInvite',
      'insertDemoMinor',
      'insertDemoOfflinePayment',
      'insertDemoPaidClass',
      'insertDemoPaidTeam',
      'insertDemoPlayerPricedTeam',
      'insertDemoSchedule',
      'insertDemoTeamInvites',
      'insertDemoTeamPayment',
      'insertDemoTeamPlayer',
      'insertDemoTeams',
      'insertDemoTournamentInvites',
      'insertDemoTournamentPayment',
      'insertDemoTrainingClassWaitlist',
      'insertDemoTrainingRegistration',
      'insertDemoTrainingWaitlist',
      'setDemoLogo',
    ]);
    for (const [name, fn] of exports) {
      const markers = fn as Partial<Record<'isInternal' | 'isPublic', boolean>>;
      expect({ name, isInternal: markers.isInternal }).toEqual({ name, isInternal: true });
      expect({ name, isPublic: markers.isPublic }).toEqual({ name, isPublic: undefined });
    }
  });
});

describe('seed:demo league search text', () => {
  test('every demo league holds its sport name and every word of the division label its row shows', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const held = await t.run(async (ctx) => {
      const leagues = await ctx.db.query('leagues').collect();
      return Promise.all(
        leagues.map(async (league) => ({
          name: league.name,
          words: searchWords(league.searchText),
          sport: searchWords(sportName(league.sport)),
          label: searchWords(await leagueDivisionLabel(ctx, league)),
        })),
      );
    });
    expect(held).toHaveLength(ROWS.leagues);
    for (const { name, words, sport, label } of held) {
      expect(label.length, name).toBeGreaterThan(0);
      expect(
        [...sport, ...label].filter((word) => !words.includes(word)),
        name,
      ).toEqual([]);
    }
  });
});

describe('seed:demo league programs', () => {
  test('every demo league has one program row equal to it, in its own organization, and a second run adds none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.mutation(internal.seed.insertDemoData, {});
    const { leagues, programs } = await t.run(async (ctx) => ({
      leagues: await ctx.db.query('leagues').collect(),
      programs: (await ctx.db.query('programs').collect()).filter(
        (program) => program.type === 'league',
      ),
    }));
    expect(programs).toHaveLength(ROWS.leagues);
    for (const league of leagues) {
      const matching = programs.filter((program) => program.leagueId === league._id);
      expect(matching, league.name).toHaveLength(1);
      expect(league.programId, league.name).toBe(matching[0]._id);
      expect(matching[0], league.name).toMatchObject({
        organizationId: league.organizationId,
        type: 'league',
        name: league.name,
        slug: league.slug,
        sport: league.sport,
        status: league.status,
        gender: league.gender,
        playersPerSide: league.playersPerSide,
        level: league.level,
        ageGroup: league.ageGroup,
      });
    }
  });
});

describe('seed:demo tournaments', () => {
  async function winterDoublesClassic(t: T, slug = 'winter-doubles-classic') {
    return t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'gulf-coast-sport-social'))
        .unique();
      const program = await ctx.db
        .query('programs')
        .withIndex('by_organizationId_and_slug', (q) =>
          q.eq('organizationId', organization!._id).eq('slug', slug),
        )
        .unique();
      const tournaments = await ctx.db.query('tournaments').collect();
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization!._id).eq('name', 'North Beach Sand Courts'),
        )
        .unique();
      return {
        organizationId: organization!._id,
        location: location!._id,
        program,
        tournaments,
        tournament: tournaments.find((row) => row.programId === program?._id),
      };
    });
  }

  test('adds the draft Winter Doubles Classic of Gulf Coast Sport & Social, dated after the run, and a second run adds none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const second = await t.mutation(internal.seed.insertDemoData, {});
    expect(second.tournaments).toBe(0);
    const { organizationId, location, program, tournaments, tournament } =
      await winterDoublesClassic(t);
    expect(tournaments).toHaveLength(9);
    expect(program).toMatchObject({
      organizationId,
      type: 'tournament',
      name: 'Winter Doubles Classic',
      sport: 'beachVolleyball',
      status: 'draft',
      locationIds: [location],
      gender: 'coed',
      playersPerSide: 2,
      level: 'open',
      ageGroup: 'adult',
    });
    expect(tournament).toMatchObject({
      organizationId,
      maximumTeams: 16,
      minimumRosterSize: 2,
      structure: 'bracket',
      bracketType: 'single',
    });
    const today = new Date().toISOString().slice(0, 10);
    expect(tournament!.registrationDeadline > today).toBe(true);
    expect(tournament!.startDate > tournament!.registrationDeadline).toBe(true);
    expect(tournament!.endDate >= tournament!.startDate).toBe(true);
  });

  test('adds the published Gulf Coast Beach Open with registration open, and its public page answers', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { organizationId, location, program, tournament } = await winterDoublesClassic(
      t,
      'gulf-coast-beach-open',
    );
    expect(program).toMatchObject({
      organizationId,
      type: 'tournament',
      name: 'Gulf Coast Beach Open',
      sport: 'beachVolleyball',
      status: 'published',
      locationIds: [location],
      gender: 'coed',
      playersPerSide: 2,
      level: 'open',
      ageGroup: 'adult',
    });
    expect(tournament).toMatchObject({ organizationId, maximumTeams: 16, minimumRosterSize: 2 });
    expect(registrationIsOpen(tournament!, Date.now())).toBe(true);
    expect(tournament!.startDate > tournament!.registrationDeadline).toBe(true);
    expect(tournament!.endDate >= tournament!.startDate).toBe(true);
    expect(
      await t.query(api.tournaments.getPublicPage, {
        orgSlug: 'gulf-coast-sport-social',
        tournamentSlug: 'gulf-coast-beach-open',
      }),
    ).toMatchObject({
      name: 'Gulf Coast Beach Open',
      divisionLabel: 'Coed · 2v2 · Open',
      locations: [{ name: 'North Beach Sand Courts' }],
    });
  });

  test('lists the published tournaments, not the draft, on the page and the beach volleyball view of Gulf Coast Sport & Social, and among its open registrations', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const slug = 'gulf-coast-sport-social';
    const beach = { organizationSlug: slug, page: 1, sport: 'beachVolleyball' as const };
    const names = (rows: { name: string }[]) => rows.map((row) => row.name);
    const OPEN = ['Gulf Coast Beach Open', 'Gulf Coast King of the Beach'];
    // The Labor Day Sand Slam, the Fall Pool Play Open, the Harvest Pools Classic, and the Double Trouble Doubles have closed registration and end first, so only the lists of upcoming tournaments hold them. They fill the first page of 5 with the Gulf Coast Beach Open, and the King of the Beach is on page 2.
    const UPCOMING = [
      'Labor Day Sand Slam',
      'Fall Pool Play Open',
      'Harvest Pools Classic',
      'Double Trouble Doubles',
      'Gulf Coast Beach Open',
    ];
    expect(
      names((await t.query(api.tournaments.listPublic, { organizationSlug: slug, page: 1 })).rows),
    ).toEqual(UPCOMING);
    expect(names((await t.query(api.tournaments.listPublic, beach)).rows)).toEqual(UPCOMING);
    expect(names((await t.query(api.tournaments.listPublic, { ...beach, page: 2 })).rows)).toEqual([
      'Gulf Coast King of the Beach',
    ]);
    expect((await t.query(api.tournaments.listPublic, { ...beach, sport: 'soccer' })).rows).toEqual(
      [],
    );
    expect(
      names(await t.query(api.tournaments.listOpenForOrganization, { organizationSlug: slug })),
    ).toEqual(OPEN);
  });

  test('adds only the tournament whose web address is free where a program holds the other', async () => {
    const t = setup();
    await t.run(async (ctx) => {
      await insertTenant(ctx, {
        organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
        locations: [{ name: 'North Beach Sand Courts', address: '1 Sand Ln' }],
        leagues: [
          {
            name: 'Winter Doubles Classic',
            sport: 'beachVolleyball',
            locations: ['North Beach Sand Courts'],
            division: defaultDivision('beachVolleyball'),
          },
        ],
      });
    });
    const result = await t.mutation(internal.seed.insertDemoData, {});
    expect(result.tournaments).toBe(8);
    const held = await winterDoublesClassic(t);
    expect(held.tournaments).toHaveLength(8);
    expect(held.program?.type).toBe('league');
  });
});

describe('seed:demo program statuses', () => {
  test('gives the Gulf Coast league list a draft, a published league between seasons, one in progress, and an ended one', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const statuses = await t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'gulf-coast-sport-social'))
        .unique();
      const leagues = await ctx.db.query('leagues').collect();
      const seasons = await ctx.db.query('seasons').collect();
      return leagues
        .filter((league) => league.organizationId === organization!._id)
        .map((league) =>
          programStatus(
            league.status,
            seasons.filter(
              (season) => season.leagueId === league._id && season.status === 'published',
            ),
            Date.now(),
          ),
        );
    });
    expect(new Set(statuses)).toEqual(new Set(['draft', 'published', 'inProgress', 'ended']));
  });

  test('gives each Gulf Coast tournament, camp, and training list a draft, a published program still to come, and an ended one', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const today = dateAtUtcMinus12(Date.now());
    const programs = await t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'gulf-coast-sport-social'))
        .unique();
      const all = await ctx.db.query('programs').collect();
      return all.filter((program) => program.organizationId === organization!._id);
    });
    for (const type of ['tournament', 'camp', 'training'] as const) {
      const held = programs.filter((program) => program.type === type);
      const published = held.filter((program) => program.status === 'published');
      expect(
        held.some((program) => program.status === 'draft'),
        type,
      ).toBe(true);
      expect(
        published.some((program) => program.endDate! >= today),
        type,
      ).toBe(true);
      expect(
        published.some((program) => program.endDate! < today),
        type,
      ).toBe(true);
    }
  });
});

describe('seed:demo programs that will be archived by themselves', () => {
  test.each(['2026-10-27', '2027-03-03', '2027-06-15', '2028-02-29'])(
    'show their archive day for a week after a run on %s, one of each type',
    async (date) => {
      vi.setSystemTime(Date.parse(`${date}T18:00:00Z`));
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      const today = dateAtUtcMinus12(Date.now());
      const ended = await t.run(async (ctx) => {
        const found = [];
        for (const program of await ctx.db.query('programs').collect()) {
          const autoArchive = await autoArchiveOf(ctx, program);
          if (autoArchive && autoArchive.lastDay < today) found.push({ program, ...autoArchive });
        }
        return found;
      });
      expect(ended.map(({ program }) => [program.type, program.name]).sort()).toEqual([
        ['camp', 'Softball Fundamentals Camp'],
        ['league', 'Wednesday Coed Slow-Pitch'],
        ['tournament', 'Bayside Sevens Cup'],
        ['training', 'Footwork Clinic'],
      ]);
      for (const { program, finishDay } of ended) {
        expect(finishDay, program.name).toBe(addCalendarDays(today, -1));
      }
    },
  );
});

describe('seed:demo archived program', () => {
  const archivedPrograms = (t: T) =>
    t.run(async (ctx) =>
      (await ctx.db.query('programs').collect()).filter(({ status }) => status === 'archived'),
    );

  test('archives one ended tournament of an organization that owner@ owns, and a second run leaves a restored one alone', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const [program, ...others] = await archivedPrograms(t);
    expect(others).toEqual([]);
    expect(program).toMatchObject({
      slug: seed.DEMO_ARCHIVED_TOURNAMENT.slug,
      type: 'tournament',
      archivedFrom: 'published',
    });
    expect(program.endDate! < dateAtUtcMinus12(Date.now())).toBe(true);
    expect(
      seed.DEMO_ACCOUNTS.owner.memberships.map(({ organizationSlug }) => organizationSlug),
    ).toContain(seed.DEMO_ARCHIVED_TOURNAMENT.organizationSlug);

    await t.run((ctx) => restoreProgram(ctx, program));
    await t.mutation(internal.seed.insertDemoData, {});
    expect(await archivedPrograms(t)).toEqual([]);
  });
});

describe('seed:demo camps', () => {
  async function campRows(t: T) {
    return t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'gulf-coast-sport-social'))
        .unique();
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization!._id).eq('name', 'North Beach Sand Courts'),
        )
        .unique();
      const camps = await ctx.db.query('camps').collect();
      const programs = [];
      for (const camp of camps) programs.push((await ctx.db.get('programs', camp.programId))!);
      return { organizationId: organization!._id, location: location!._id, camps, programs };
    });
  }

  test('adds the published Junior Beach Volleyball Camp, ages 9 to 14, the published Adult Beach Skills Camp and Beach Defense Camp, ages 18 to 99, and the draft Fall Break Camp to Gulf Coast Sport & Social, and a second run adds none', async () => {
    const t = setup();
    expect((await t.mutation(internal.seed.insertDemoData, {})).camps).toBe(5);
    expect((await t.mutation(internal.seed.insertDemoData, {})).camps).toBe(0);
    const { organizationId, location, camps, programs } = await campRows(t);
    expect(camps).toHaveLength(5);
    const byName = (name: string) => {
      const program = programs.find((row) => row.name === name)!;
      return { program, camp: camps.find((row) => row.programId === program._id)! };
    };
    const junior = byName('Junior Beach Volleyball Camp');
    expect(junior.program).toMatchObject({
      organizationId,
      type: 'camp',
      slug: 'junior-beach-volleyball-camp',
      sport: 'beachVolleyball',
      status: 'published',
      locationIds: [location],
    });
    expect(junior.camp).toMatchObject({ organizationId, minimumAge: 9, maximumAge: 14 });
    const adult = byName('Adult Beach Skills Camp');
    expect(adult.program).toMatchObject({
      organizationId,
      type: 'camp',
      slug: 'adult-beach-skills-camp',
      sport: 'beachVolleyball',
      status: 'published',
      locationIds: [location],
    });
    expect(adult.camp).toMatchObject({ organizationId, minimumAge: 18, maximumAge: 99 });
    const defense = byName('Beach Defense Camp');
    expect(defense.program).toMatchObject({
      organizationId,
      type: 'camp',
      slug: 'beach-defense-camp',
      sport: 'beachVolleyball',
      status: 'published',
      locationIds: [location],
    });
    expect(defense.camp).toMatchObject({ organizationId, minimumAge: 18, maximumAge: 99 });
    const fall = byName('Fall Break Camp');
    expect(fall.program).toMatchObject({ type: 'camp', status: 'draft', slug: 'fall-break-camp' });
    expect(fall.camp.minimumAge).toBeLessThanOrEqual(fall.camp.maximumAge);
  });

  test('lists the published camps on the organization page with Junior Beach Volleyball Camp’s open sessions, and not the draft', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const args = { organizationSlug: 'gulf-coast-sport-social' };
    const listed = await t.query(api.camps.listPublic, { ...args, page: 1 });
    expect(listed.rows.map((row) => row.name)).toEqual([
      'Adult Beach Skills Camp',
      'Junior Beach Volleyball Camp',
      'Beach Defense Camp',
    ]);
    const open = await t.query(api.camps.listOpenForOrganization, args);
    expect(
      open.filter((card) => card.name === 'Junior Beach Volleyball Camp').map((c) => c.sessionName),
    ).toEqual(['Week 1', 'Week 2', 'Week 3', 'Week 4']);
  });

  test("gives every demo season its league's sport", async () => {
    const t = setup();

    await t.mutation(internal.seed.insertDemoData, {});

    const rows = await t.run(async (ctx) =>
      Promise.all(
        (await ctx.db.query('seasons').collect()).map(async (season) => ({
          season: season.sport,
          league: (await ctx.db.get('leagues', season.leagueId))?.sport,
        })),
      ),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.season !== undefined && row.season === row.league)).toBe(true);
  });

  test('adds only the camp whose web address is free where a program holds the other', async () => {
    const t = setup();
    await t.run(async (ctx) => {
      await insertTenant(ctx, {
        organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
        locations: [{ name: 'North Beach Sand Courts', address: '1 Sand Ln' }],
        leagues: [
          {
            name: 'Fall Break Camp',
            sport: 'beachVolleyball',
            locations: ['North Beach Sand Courts'],
            division: defaultDivision('beachVolleyball'),
          },
        ],
      });
    });
    expect((await t.mutation(internal.seed.insertDemoData, {})).camps).toBe(4);
    const { camps } = await campRows(t);
    expect(camps).toHaveLength(4);
  });
});

describe('seed:demo training', () => {
  async function trainingRows(t: T) {
    return t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'gulf-coast-sport-social'))
        .unique();
      const location = await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organization!._id).eq('name', 'North Beach Sand Courts'),
        )
        .unique();
      const trainings = await ctx.db.query('trainings').collect();
      const programs = [];
      for (const row of trainings) programs.push((await ctx.db.get('programs', row.programId))!);
      return { organizationId: organization!._id, location: location!._id, trainings, programs };
    });
  }

  test('adds the published Tuesday Serving Clinic, coached by Dana Ruiz with no ages, and the Thursday Drop-in Clinic, coached by Marcus Webb and Priya Nair, to Gulf Coast Sport & Social, and a second run adds none', async () => {
    const t = setup();
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainings).toBe(4);
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainings).toBe(0);
    const { organizationId, location, trainings, programs } = await trainingRows(t);
    expect(trainings).toHaveLength(4);
    for (const [index, [name, slug, coachNames]] of (
      [
        ['Tuesday Serving Clinic', 'tuesday-serving-clinic', ['Dana Ruiz']],
        ['Thursday Drop-in Clinic', 'thursday-drop-in-clinic', ['Marcus Webb', 'Priya Nair']],
      ] as const
    ).entries()) {
      expect(programs[index]).toMatchObject({
        organizationId,
        type: 'training',
        name,
        slug,
        sport: 'beachVolleyball',
        status: 'published',
        locationIds: [location],
      });
      expect(trainings[index]).toMatchObject({
        organizationId,
        programId: programs[index]?._id,
        status: 'published',
        sport: 'beachVolleyball',
      });
      expect(await t.run((ctx) => coachNamesOf(ctx, programs[index]._id))).toEqual(coachNames);
      expect(trainings[index]?.lastClassDate).toBeDefined();
      expect(trainings[index]).not.toHaveProperty('minimumAge');
      expect(trainings[index]).not.toHaveProperty('maximumAge');
    }
  });

  test('publishes the Tuesday Serving Clinic when it is a draft with classes, and a second run changes nothing', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.run(async (ctx) => {
      const training = (await ctx.db.query('trainings').first())!;
      await ctx.db.patch('programs', training.programId, { status: 'draft' });
      await ctx.db.patch('trainings', training._id, { status: 'draft' });
    });
    await t.mutation(internal.seed.insertDemoData, {});
    const published = await trainingRows(t);
    expect(published.programs[0]?.status).toBe('published');
    expect(published.trainings[0]?.status).toBe('published');
    await t.mutation(internal.seed.insertDemoData, {});
    expect(await trainingRows(t)).toEqual(published);
  });

  test('shows the Tuesday Serving Clinic on the organization page, the public page, and Find a program', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const rows = await t.query(api.trainings.listPublic, {
      organizationSlug: 'gulf-coast-sport-social',
      page: 1,
    });
    expect(rows.rows.map((row) => row.name).sort()).toEqual([
      'Thursday Drop-in Clinic',
      'Tuesday Serving Clinic',
    ]);
    const page = await t.query(api.trainings.getPublicPage, {
      orgSlug: 'gulf-coast-sport-social',
      trainingSlug: 'tuesday-serving-clinic',
    });
    expect(page?.classes).toHaveLength(8);
    const found = await t.query(api.search.programs, { q: 'serving', withTraining: true });
    expect(found.rows.map((row) => [row.type, row.name])).toEqual([
      ['training', 'Tuesday Serving Clinic'],
    ]);
  });

  test('adds none where a program already holds the web address', async () => {
    const t = setup();
    await t.run(async (ctx) => {
      await insertTenant(ctx, {
        organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
        locations: [{ name: 'North Beach Sand Courts', address: '1 Sand Ln' }],
        leagues: [
          {
            name: 'Tuesday Serving Clinic',
            sport: 'beachVolleyball',
            locations: ['North Beach Sand Courts'],
            division: defaultDivision('beachVolleyball'),
          },
        ],
      });
    });
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainings).toBe(3);
  });
});

describe('seed:demo training classes', () => {
  const classesOfServing = (t: T) =>
    t.run(async (ctx) => {
      const program = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'tuesday-serving-clinic',
      )!;
      const training = (await ctx.db
        .query('trainings')
        .withIndex('by_programId', (q) => q.eq('programId', program._id))
        .unique())!;
      const rows = await ctx.db
        .query('trainingClasses')
        .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', training._id))
        .collect();
      return { training, rows };
    });

  test('gives the Tuesday Serving Clinic 8 weekly classes on Tuesdays, 6 to 7 PM, 12 places each, the first on or after 14 days after the run, and a second run adds none', async () => {
    const t = setup();
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainingClasses).toBe(20);
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainingClasses).toBe(0);
    const { training, rows } = await classesOfServing(t);
    const today = dateAtUtcMinus12(Date.now());
    const first = rows[0].date;
    expect(weekdayOf(first)).toBe(WEEKDAY_NAMES.indexOf('Tuesday'));
    expect(first >= addCalendarDays(today, 14)).toBe(true);
    expect(first <= addCalendarDays(today, 20)).toBe(true);
    expect(rows.map((row) => row.date)).toEqual(
      Array.from({ length: 8 }, (_, week) => addCalendarDays(first, week * 7)),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        trainingId: training._id,
        organizationId: training.organizationId,
        startTime: '18:00',
        endTime: '19:00',
        places: 12,
        registeredCount: 0,
        status: 'scheduled',
      });
      expect(weekdayOf(row.date)).toBe(weekdayOf(first));
    }
    expect(training.pattern).toEqual({
      weekday: weekdayOf(first),
      startTime: '18:00',
      endTime: '19:00',
      firstDate: first,
      weeks: 8,
      placesPerClass: 12,
      registrationDeadline: addCalendarDays(today, 7),
      allowSingleRegistration: true,
    });
    expect(checkTrainingPattern(training.pattern!, today)).toEqual({});
  });

  test('gives the Thursday Drop-in Clinic 4 weekly classes on Thursdays, 6 to 7 PM, 1 place each, with single-class registration, the first on or after 14 days after the run', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { training, rows } = await t.run(async (ctx) => {
      const program = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'thursday-drop-in-clinic',
      )!;
      const found = (await ctx.db
        .query('trainings')
        .withIndex('by_programId', (q) => q.eq('programId', program._id))
        .unique())!;
      const classes = await ctx.db
        .query('trainingClasses')
        .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', found._id))
        .collect();
      return { training: found, rows: classes };
    });
    const today = dateAtUtcMinus12(Date.now());
    const first = rows[0].date;
    expect(rows).toHaveLength(4);
    expect(weekdayOf(first)).toBe(WEEKDAY_NAMES.indexOf('Thursday'));
    expect(first >= addCalendarDays(today, 14)).toBe(true);
    expect(first <= addCalendarDays(today, 20)).toBe(true);
    expect(rows.map((row) => row.date)).toEqual(
      Array.from({ length: 4 }, (_, week) => addCalendarDays(first, week * 7)),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        places: 1,
        registeredCount: 0,
        startTime: '18:00',
        endTime: '19:00',
      });
    }
    expect(training.pattern).toMatchObject({
      placesPerClass: 1,
      weeks: 4,
      registrationDeadline: addCalendarDays(today, 7),
      allowSingleRegistration: true,
    });
    expect(checkTrainingPattern(training.pattern!, today)).toEqual({});
  });

  test('gives classes to the Tuesday Serving Clinic when it has none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query('trainingClasses').collect()) {
        await ctx.db.delete('trainingClasses', row._id);
      }
      const training = (await ctx.db.query('trainings').first())!;
      await ctx.db.replace('trainings', training._id, {
        programId: training.programId,
        organizationId: training.organizationId,
        status: training.status,
        sport: training.sport,
      });
    });
    expect((await t.mutation(internal.seed.insertDemoData, {})).trainingClasses).toBe(8);
  });
});

describe('seed:demo camp coaches', () => {
  test('gives the Junior Beach Volleyball Camp two coaches and the Fall Break Camp none, and a second run adds none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.mutation(internal.seed.insertDemoData, {});
    const namesOf = (slug: string) =>
      t.run(async (ctx) => {
        const program = (await ctx.db.query('programs').collect()).find((row) => row.slug === slug);
        return coachNamesOf(ctx, program!._id);
      });
    expect(await namesOf('junior-beach-volleyball-camp')).toEqual(['Dana Ruiz', 'Priya Nair']);
    expect(await namesOf('fall-break-camp')).toEqual([]);
  });
});

describe('seed:demo camp sessions', () => {
  const sessionsOfJunior = (t: T) =>
    t.run(async (ctx) => {
      const junior = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'junior-beach-volleyball-camp',
      )!;
      const camp = (await ctx.db
        .query('camps')
        .withIndex('by_programId', (q) => q.eq('programId', junior._id))
        .unique())!;
      const rows = await ctx.db
        .query('campSessions')
        .withIndex('by_campId_and_startDate', (q) => q.eq('campId', camp._id))
        .collect();
      return { camp, rows };
    });

  test('gives the Junior Beach Volleyball Camp 4 sessions, Week 1 to Week 4, 9 AM to 12 PM, 20 places each but Week 4 with 1, dated from the run', async () => {
    const t = setup();
    expect((await t.mutation(internal.seed.insertDemoData, {})).campSessions).toBe(7);
    const { camp, rows } = await sessionsOfJunior(t);
    expect(rows.map((row) => row.name)).toEqual(['Week 1', 'Week 2', 'Week 3', 'Week 4']);
    expect(camp.sessionCount).toBe(4);
    expect(rows.map((row) => row.startDate)).toEqual([
      '2026-11-10',
      '2026-11-17',
      '2026-11-24',
      '2026-12-01',
    ]);
    expect(rows.map((row) => row.places)).toEqual([20, 20, 20, 1]);
    for (const row of rows) {
      expect(row).toMatchObject({
        campId: camp._id,
        organizationId: camp.organizationId,
        dailyStartTime: '09:00',
        dailyEndTime: '12:00',
        registeredCount: 0,
      });
      expect(
        checkCampSessionFields({
          name: row.name,
          startDate: row.startDate,
          endDate: row.endDate,
          dailyStartTime: row.dailyStartTime,
          dailyEndTime: row.dailyEndTime,
          places: row.places,
          registrationDeadline: row.registrationDeadline,
        }),
      ).toEqual({});
      expect(row.registrationDeadline < row.startDate).toBe(true);
    }
  });

  test('gives the Adult Beach Skills Camp one session, Week 1, with 12 places, starting 30 days after the run and closing 23 days after it', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const week = await t.run(async (ctx) => {
      const program = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'adult-beach-skills-camp',
      )!;
      const camp = (await ctx.db
        .query('camps')
        .withIndex('by_programId', (q) => q.eq('programId', program._id))
        .unique())!;
      return ctx.db
        .query('campSessions')
        .withIndex('by_campId_and_startDate', (q) => q.eq('campId', camp._id))
        .collect();
    });
    const today = dateAtUtcMinus12(Date.now());
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({
      name: 'Week 1',
      places: 12,
      registeredCount: 0,
      startDate: addCalendarDays(today, 30),
      registrationDeadline: addCalendarDays(today, 23),
    });
    expect(registrationIsOpen(week[0], Date.now())).toBe(true);
  });

  test('gives the Beach Defense Camp one session, Week 1, with 1 place, 9 AM to 12 PM, starting 40 days after the run and closing 37 days after it, and lists its card', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const week = await t.run(async (ctx) => {
      const program = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'beach-defense-camp',
      )!;
      const camp = (await ctx.db
        .query('camps')
        .withIndex('by_programId', (q) => q.eq('programId', program._id))
        .unique())!;
      return ctx.db
        .query('campSessions')
        .withIndex('by_campId_and_startDate', (q) => q.eq('campId', camp._id))
        .collect();
    });
    const today = dateAtUtcMinus12(Date.now());
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({
      name: 'Week 1',
      places: 1,
      registeredCount: 0,
      dailyStartTime: '09:00',
      dailyEndTime: '12:00',
      startDate: addCalendarDays(today, 40),
      endDate: addCalendarDays(today, 44),
      registrationDeadline: addCalendarDays(today, 37),
    });
    expect(registrationIsOpen(week[0], Date.now())).toBe(true);
    const open = await t.query(api.camps.listOpenForOrganization, {
      organizationSlug: 'gulf-coast-sport-social',
    });
    expect(open.find((card) => card.slug === 'beach-defense-camp')?.placesLeft).toBe(1);
  });

  test('publishes the Junior Beach Volleyball Camp with registration open for all 4 sessions, and leaves the Fall Break Camp a draft', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { rows } = await sessionsOfJunior(t);
    const today = dateAtUtcMinus12(Date.now());
    for (const row of rows) {
      expect(registrationIsOpen(row, Date.now()), row.name).toBe(true);
      expect(row.registrationDeadline >= today, row.name).toBe(true);
    }
    const statuses = await t.run(async (ctx) =>
      (await ctx.db.query('programs').collect())
        .filter((program) => program.type === 'camp')
        .map((program) => [program.slug, program.status]),
    );
    expect(statuses).toEqual(
      expect.arrayContaining([
        ['junior-beach-volleyball-camp', 'published'],
        ['fall-break-camp', 'draft'],
      ]),
    );
  });

  test('prices one session of two camps, shows the others free, and gives each published camp the test fee settings', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const pricesOf = async (campSlug: string) => {
      const page = await t.query(api.camps.getPublicPage, {
        orgSlug: 'gulf-coast-sport-social',
        campSlug,
      });
      return page!.sessions.map(({ name, priceCents }) => [name, priceCents]);
    };
    expect(await pricesOf('adult-beach-skills-camp')).toEqual([['Week 1', 15000]]);
    expect(await pricesOf('junior-beach-volleyball-camp')).toEqual([
      ['Week 1', 0],
      ['Week 2', 12000],
      ['Week 3', 0],
      ['Week 4', 0],
    ]);
    expect(await pricesOf('beach-defense-camp')).toEqual([['Week 1', 0]]);
    const camps = await t.run((ctx) => ctx.db.query('camps').collect());
    for (const camp of camps) {
      expect(camp.feeFloorCents, camp.status).toBe(camp.status === 'published' ? 200 : undefined);
    }
  });

  test('publishes the Junior Beach Volleyball Camp when it is a draft with sessions', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    await t.run(async (ctx) => {
      const program = (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'junior-beach-volleyball-camp',
      )!;
      await ctx.db.patch('programs', program._id, { status: 'draft' });
    });
    await t.mutation(internal.seed.insertDemoData, {});
    const program = await t.run(async (ctx) =>
      (await ctx.db.query('programs').collect()).find(
        (row) => row.slug === 'junior-beach-volleyball-camp',
      ),
    );
    expect(program?.status).toBe('published');
  });

  test('puts no session on the Fall Break Camp, and a second run adds none', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    expect((await t.mutation(internal.seed.insertDemoData, {})).campSessions).toBe(0);
    expect(await t.run((ctx) => ctx.db.query('campSessions').collect())).toHaveLength(7);
  });

  test('adds only the camp sessions a camp lacks, by name', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { rows } = await sessionsOfJunior(t);
    await t.run(async (ctx) => {
      await ctx.db.delete('campSessions', rows[0]._id);
      await ctx.db.delete('campSessions', rows[2]._id);
    });
    expect((await t.mutation(internal.seed.insertDemoData, {})).campSessions).toBe(2);
    expect((await sessionsOfJunior(t)).rows.map((row) => row.name)).toEqual([
      'Week 1',
      'Week 2',
      'Week 3',
      'Week 4',
    ]);
  });
});

describe('seed:demo seasons dated from the run', () => {
  const seasonsOf = (t: T, slug: string) =>
    t.run(async (ctx) => {
      const found = [];
      for (const season of await ctx.db.query('seasons').collect()) {
        if (season.slug !== slug) continue;
        const league = (await ctx.db.get('leagues', season.leagueId))!;
        found.push({ league: league.slug, season });
      }
      return found;
    });

  const RUNS = ['2026-10-27', '2027-03-03', '2027-06-15', '2028-02-29'].map(
    (date) => [date, Date.parse(`${date}T18:00:00Z`)] as const,
  );
  const GULF_COAST = 'gulf-coast-sport-social';
  const OPEN_LEAGUES = ['coed-7v7-rec', 'thursday-night-coed-2s', 'sunday-reverse-coed-4s'];

  const openSeasons = async (t: T, run: number) => {
    const published = await t.query(api.seasons.listOpenForOrganization, { orgSlug: GULF_COAST });
    return published.filter((season) => registrationIsOpen(season, run));
  };

  describe.each(RUNS)('a run at 18:00 UTC on %s', (_date, run) => {
    beforeEach(() => {
      vi.setSystemTime(run);
    });

    test('leaves exactly one season open for registration in each of the three open leagues, whatever the addresses', async () => {
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      const open = await openSeasons(t, run);
      expect(open.map((season) => season.league.slug).sort()).toEqual([...OPEN_LEAGUES].sort());
    });

    test('opens exactly the three Upcoming seasons', async () => {
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      const open = await openSeasons(t, run);
      expect(open.map((season) => [season.league.slug, season.slug])).toEqual([
        ['sunday-reverse-coed-4s', 'upcoming-season'],
        ['thursday-night-coed-2s', 'upcoming-season'],
        ['coed-7v7-rec', 'upcoming-season'],
      ]);
    });

    test('puts one demo season in progress, one with registration closed, one ended, and four open', async () => {
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      const [current] = await seasonsOf(t, 'current-season');
      const [next] = await seasonsOf(t, 'next-season');
      const [past] = await seasonsOf(t, 'past-season');
      expect(current?.league).toBe('sunday-reverse-coed-4s');
      expect(seasonPhase(current.season, run)).toBe('inProgress');
      expect(next?.league).toBe('coed-7v7-rec');
      expect(seasonPhase(next.season, run)).toBe('registrationClosed');
      expect(past?.league).toBe('coed-7v7-rec');
      expect(seasonPhase(past.season, run)).toBe('ended');
      expect(current?.season.status).toBe('published');
      expect(next?.season.status).toBe('published');
      expect(past?.season.status).toBe('published');

      const upcoming = await seasonsOf(t, 'upcoming-season');
      expect(upcoming.map((found) => found.league).sort()).toEqual(
        [...OPEN_LEAGUES, 'friday-night-coed-slow-pitch'].sort(),
      );
      for (const { league, season } of upcoming) {
        expect(season.status, league).toBe('published');
        expect(seasonPhase(season, run), league).toBe('registrationOpen');
      }
    });

    test('keeps both Later seasons drafts, with a deadline after the run and a start after the Upcoming season of their league', async () => {
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      const upcoming = await seasonsOf(t, 'upcoming-season');
      const later = await seasonsOf(t, 'later-season');
      expect(later.map((found) => found.league).sort()).toEqual([
        'coed-7v7-rec',
        'sunday-reverse-coed-4s',
      ]);
      const today = dateAtUtcMinus12(run);
      for (const { league, season } of later) {
        const sibling = upcoming.find((found) => found.league === league)!.season;
        expect(season.status, league).toBe('draft');
        expect(season.registrationDeadline > today, league).toBe(true);
        expect(season.startDate > sibling.endDate, league).toBe(true);
      }
    });
  });

  test('gives the closed demo season a later open season of its league to link to, and the open one its address and division', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const slugs = { orgSlug: 'gulf-coast-sport-social', leagueSlug: 'coed-7v7-rec' };
    const closed = await t.query(api.seasons.getPublicPage, {
      ...slugs,
      seasonSlug: 'next-season',
    });
    const upcoming = closed?.league.upcomingSeasons ?? [];
    expect(upcoming.map((season) => season.slug)).toContain('upcoming-season');
    const next = upcoming.find(
      (season) => season.slug !== 'next-season' && registrationIsOpen(season, RUN),
    );
    expect(next?.slug).toBe('upcoming-season');
    const open = await t.query(api.seasons.getPublicPage, {
      ...slugs,
      seasonSlug: 'upcoming-season',
    });
    expect(open?.league.locations?.[0]?.address).toMatch(/Corpus Christi/);
    expect(open?.league.divisionLabel).toBe('Coed · 7v7 · Rec');
  });

  test('gives the public pages the prices of the three open seasons', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const prices = [
      ['sunday-reverse-coed-4s', { teamPriceCents: 40000, playerPriceCents: 0 }],
      ['thursday-night-coed-2s', { teamPriceCents: 0, playerPriceCents: 0 }],
      ['coed-7v7-rec', { teamPriceCents: 0, playerPriceCents: 6000 }],
    ] as const;
    const cards = await openSeasons(t, RUN);
    expect(cards.map(({ league }) => league.slug)).toEqual(prices.map(([slug]) => slug));
    for (const [index, [leagueSlug, priced]] of prices.entries()) {
      expect(cards[index], leagueSlug).toMatchObject({ ...priced, feeShownToPayer: false });
      expect(
        await t.query(api.seasons.getPublicPage, {
          orgSlug: GULF_COAST,
          leagueSlug,
          seasonSlug: 'upcoming-season',
        }),
        leagueSlug,
      ).toMatchObject({ ...priced, feeShownToPayer: false });
    }
  });

  test('prices one tournament and one training program, leaves the others free, and gives each one published the test fee settings', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { tournaments, trainings } = await t.run(async (ctx) => ({
      tournaments: await ctx.db.query('tournaments').collect(),
      trainings: await ctx.db.query('trainings').collect(),
    }));
    for (const { status, feePercentBps, feeFloorCents, feeShownToPayer } of [
      ...tournaments,
      ...trainings,
    ]) {
      expect([feePercentBps, feeFloorCents, feeShownToPayer]).toEqual(
        status === 'draft' ? [undefined, undefined, undefined] : [500, 200, false],
      );
    }
    expect(
      tournaments.map(({ teamPriceCents, playerPriceCents }) => [teamPriceCents, playerPriceCents]),
    ).toEqual(
      expect.arrayContaining([
        [8000, undefined],
        [undefined, undefined],
      ]),
    );
    expect(tournaments.filter(({ teamPriceCents }) => teamPriceCents)).toHaveLength(1);
    expect(
      trainings.map(({ seriesPriceCents, classPriceCents }) => [seriesPriceCents, classPriceCents]),
    ).toEqual([
      [12000, 2000],
      [undefined, undefined],
      [undefined, undefined],
      [undefined, undefined],
    ]);
    const tournament = await t.query(api.tournaments.getPublicPage, {
      orgSlug: GULF_COAST,
      tournamentSlug: 'gulf-coast-beach-open',
    });
    expect(tournament).toMatchObject({ teamPriceCents: 8000, playerPriceCents: 0 });
  });

  test('shows the public league pages their card, statuses, and empty state', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const orgSlug = 'gulf-coast-sport-social';
    const sunday = await t.query(api.leagues.getPublicPage, {
      orgSlug,
      leagueSlug: 'sunday-reverse-coed-4s',
    });
    const phases = (sunday?.seasons ?? []).map((season) => [season.slug, seasonPhase(season, RUN)]);
    expect(phases).toEqual([
      ['upcoming-season', 'registrationOpen'],
      ['current-season', 'inProgress'],
    ]);
    const coed = await t.query(api.leagues.getPublicPage, {
      orgSlug,
      leagueSlug: 'coed-7v7-rec',
    });
    expect(coed?.seasons?.map((season) => [season.slug, seasonPhase(season, RUN)])).toEqual([
      ['upcoming-season', 'registrationOpen'],
      ['next-season', 'registrationClosed'],
      ['past-season', 'ended'],
    ]);
    const overThirty = await t.query(api.leagues.getPublicPage, {
      orgSlug,
      leagueSlug: 'men-over-30-11v11',
    });
    expect(overThirty?.seasons).toEqual([]);
  });

  test('is insert-only: a run 90 days later changes no field of the demo seasons', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const first = await t.run((ctx) => ctx.db.query('seasons').collect());
    expect(first).toHaveLength(11);
    vi.setSystemTime(RUN + 90 * 24 * 60 * 60 * 1000);
    await expect(t.mutation(internal.seed.insertDemoData, {})).resolves.toEqual(NO_ROWS);
    expect(await t.run((ctx) => ctx.db.query('seasons').collect())).toEqual(first);
  });
});

const DEMO_CITY_STATES: Readonly<Record<string, string>> = {
  'gulf-coast-sport-social': 'Corpus Christi, TX',
  'port-aransas-beach-volleyball-club': 'Port Aransas, TX',
  'front-range-rec-sports': 'Denver, CO',
  'lakeshore-sand-league': 'Chicago, IL',
  'saguaro-valley-softball': 'Phoenix, AZ',
  'rockport-sand-volleyball': 'Rockport, TX',
  'confluence-sport-social': 'Sacramento, CA',
};

describe('seed:demo divisions on an empty deployment', () => {
  test('inserts each demo organization with its City, state', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const rows = await t.run((ctx) => ctx.db.query('organizations').collect());
    expect(Object.fromEntries(rows.map((row) => [row.slug, row.cityState ?? null]))).toEqual(
      DEMO_CITY_STATES,
    );
  });

  test('gives every demo league its division, and the custom level to the league that uses it', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});

    const stored = await t.run(async (ctx) => {
      const organizations = await ctx.db.query('organizations').collect();
      const leagues = await ctx.db.query('leagues').collect();
      return leagues.map((league) => ({
        organization: organizations.find((o) => o._id === league.organizationId)!.slug,
        league,
      }));
    });
    const demoLeagues = seed.DEMO.flatMap((tenant) =>
      tenant.leagues.map((league) => ({ organization: tenant.organization.slug, league })),
    );
    expect(stored).toHaveLength(demoLeagues.length);
    for (const { organization, league } of demoLeagues) {
      const row = stored.find(
        (entry) => entry.organization === organization && entry.league.name === league.name,
      )?.league;
      expect(row, league.name).toMatchObject({
        gender: league.division.gender,
        playersPerSide: league.division.playersPerSide,
        level: league.division.level,
        ageGroup: league.division.ageGroup,
      });
    }

    const levels = await t.run((ctx) => ctx.db.query('customLevels').collect());
    expect(levels).toEqual([
      expect.objectContaining({ name: 'D', standardLevel: 'rec', sport: 'softball' }),
    ]);
    const used = stored.filter((entry) => entry.league.customLevelId !== undefined);
    expect(used.map((entry) => [entry.organization, entry.league.name])).toEqual([
      ['saguaro-valley-softball', 'Men D Division Slow-Pitch'],
    ]);
    expect(used[0].league.customLevelId).toBe(levels[0]._id);
    expect(levels[0].organizationId).toBe(used[0].league.organizationId);
  });

  test('raises the minimum roster size of Coed 6v6 Indoor to 8 and adds the youth league U10 Girls Fall Rec', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { leagues, frontRange } = await t.run(async (ctx) => ({
      leagues: await ctx.db.query('leagues').collect(),
      frontRange: await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'front-range-rec-sports'))
        .unique(),
    }));
    expect(
      leagues.find(
        (league) => league.name === 'Coed 6v6 Indoor' && league.organizationId === frontRange?._id,
      ),
    ).toMatchObject({
      playersPerSide: 6,
      minimumRosterSize: 8,
    });
    const youth = leagues.find((league) => league.name === 'U10 Girls Fall Rec');
    expect(youth).toMatchObject({
      gender: 'womens',
      playersPerSide: 7,
      level: 'rec',
      ageGroup: 'u10',
      sport: 'soccer',
    });
    const location = await t.run((ctx) => ctx.db.get('locations', youth!.locationIds[0]));
    expect(location?.name).toBe('Cottonwood Creek Fields');
    expect(leagues.filter((league) => league.minimumRosterSize !== undefined)).toHaveLength(1);
  });

  test('adds the youth league U10 Girls Select, a second one at a different location, so the youth filters list two', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const { leagues, frontRange } = await t.run(async (ctx) => ({
      leagues: await ctx.db.query('leagues').collect(),
      frontRange: await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'front-range-rec-sports'))
        .unique(),
    }));
    const select = leagues.find((league) => league.name === 'U10 Girls Select');
    expect(select).toMatchObject({
      organizationId: frontRange?._id,
      gender: 'womens',
      playersPerSide: 7,
      level: 'competitive',
      ageGroup: 'u10',
      sport: 'soccer',
      status: 'published',
    });
    const location = await t.run((ctx) => ctx.db.get('locations', select!.locationIds[0]));
    expect(location?.name).toBe('Larkspur Turf Center');
    const youth = leagues.filter(
      (league) => league.sport === 'soccer' && league.ageGroup === 'u10',
    );
    expect(youth.map((league) => league.name).sort()).toEqual([
      'U10 Girls Fall Rec',
      'U10 Girls Select',
    ]);
  });

  test('the demo seasons store players per side and no format', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const seasons = await t.run((ctx) => ctx.db.query('seasons').collect());
    expect(seasons.map((row) => formatLabel(row.playersPerSide)).sort()).toEqual([
      '10v10',
      '10v10',
      '2v2',
      '2v2',
      '4v4',
      '4v4',
      '4v4',
      '7v7',
      '7v7',
      '7v7',
      '7v7',
    ]);
    for (const row of seasons) expect(row).not.toHaveProperty('format');
  });
});

describe('seed:demo names read as their divisions', () => {
  const DERIVED_FIELDS = ['gender', 'playersPerSide', 'level', 'ageGroup'] as const;
  const named = [
    ...seed.DEMO.flatMap((tenant) =>
      tenant.leagues.map((league) => ({
        name: league.name,
        sport: league.sport,
        division: league.division,
      })),
    ),
    ...[...seed.DEMO_TOURNAMENTS, seed.DEMO_ARCHIVED_TOURNAMENT].map(
      ({ name, sport, division }) => ({ name, sport, division }),
    ),
  ];

  test('covers every demo league and tournament', () => {
    expect(named).toHaveLength(ROWS.leagues + ROWS.tournaments);
  });

  test('every value deriveDivisionFromName reads from a demo name equals the stored one', () => {
    for (const { name, sport, division } of named) {
      const derived = deriveDivisionFromName(name, sport);
      for (const field of DERIVED_FIELDS) {
        if (derived[field] === undefined) continue;
        expect({ name, field, value: division?.[field] }).toEqual({
          name,
          field,
          value: derived[field],
        });
      }
    }
  });

  test('reads the age group of each youth demo league from its name', () => {
    const youth = named.filter(
      ({ division }) => division !== undefined && isYouth(division.ageGroup),
    );
    expect(youth.map(({ name }) => name).sort()).toEqual([
      'U10 Girls Fall Rec',
      'U10 Girls Select',
      'U12 Boys Fall Rec',
    ]);
    for (const { name, sport, division } of youth) {
      expect(deriveDivisionFromName(name, sport).ageGroup, name).toBe(division?.ageGroup);
    }
  });
});
