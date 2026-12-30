import { TestBed } from '@angular/core/testing';
import { getFunctionName, makeFunctionReference } from 'convex/server';
import { convexToJson, type Value } from 'convex/values';
import { api } from '../../../../../convex/_generated/api';
import {
  getCampPublicPageReturns,
  getTrainingPublicPageReturns,
  getLeaguePublicPageReturns,
  getPublicPageReturns,
  getSeasonPublicPageReturns,
  getTournamentPublicPageReturns,
  publicCampsValidator,
  publicTrainingsValidator,
  publicLeagueFacetsValidator,
  publicLeaguesValidator,
  publicLocationsValidator,
  publicOpenCampSessionsValidator,
  publicOpenSeasonsValidator,
  publicOpenTournamentsValidator,
  publicSeasonScheduleValidator,
  getLeagueStandingsReturns,
  publicSeasonsValidator,
  publicTeamsValidator,
  publicTournamentsValidator,
  searchLeaguesBySportValidator,
  searchLeaguesValidator,
  searchOrganizationsValidator,
  searchProgramsBrowseValidator,
  searchProgramsValidator,
} from '../../../../../convex/lib/publicPage';
import { OFFLINE_SAVED_QUERIES } from './offline-saved-queries';
import {
  ConvexSavedCopies,
  SAVED_COPY_MAX_AGE_MS,
  SAVED_COPY_MAX_ENTRIES,
  SAVED_COPY_MAX_FUTURE_MS,
  SAVED_COPY_MAX_TOTAL_LENGTH,
  savedCopyKey,
} from './saved-copies';
import { plantSavedCopy } from './testing/saved-copy';

const getPublicPage = api.organizations.getPublicPage;
const listPublicLeagues = api.organizations.listPublicLeagues;
const listPublicLocations = api.organizations.listPublicLocations;
const listedAnyArgs = makeFunctionReference<'query', Record<string, unknown>, unknown>(
  'organizations:getPublicPage',
);
const myTeams = makeFunctionReference<'query', { leagueId: string }, unknown>('teams:mine');

const START = Date.UTC(2026, 9, 10, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const VERSION = OFFLINE_SAVED_QUERIES[0].version;

const page = (name: string) => ({
  name,
  slug: 'org',
  leagueCount: 0,
  locationCount: 0,
  sportCount: 0,
  sports: [],
});

const list = (rows: Value[]) => ({ rows, page: 1, pageCount: 1, total: rows.length });

const savedKeys = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith('cvx-saved:'))
    .sort();

describe('ConvexSavedCopies', () => {
  let store: ConvexSavedCopies;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    store = TestBed.inject(ConvexSavedCopies);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lists the organization, league, season, tournament, camp, training, and find page queries, deliberately public and caller-independent, each with its own returns validator', () => {
    expect(
      OFFLINE_SAVED_QUERIES.map(({ query, returns }) => [getFunctionName(query), returns]),
    ).toEqual([
      ['organizations:getPublicPage', getPublicPageReturns],
      ['organizations:listPublicLeagues', publicLeaguesValidator],
      ['organizations:listPublicLocations', publicLocationsValidator],
      ['seasons:listOpenForOrganization', publicOpenSeasonsValidator],
      ['tournaments:listPublic', publicTournamentsValidator],
      ['tournaments:listOpenForOrganization', publicOpenTournamentsValidator],
      ['camps:listPublic', publicCampsValidator],
      ['camps:listOpenForOrganization', publicOpenCampSessionsValidator],
      ['trainings:listPublic', publicTrainingsValidator],
      ['organizations:listPublicLeagueFacets', publicLeagueFacetsValidator],
      ['leagues:getPublicPage', getLeaguePublicPageReturns],
      ['seasons:listPublic', publicSeasonsValidator],
      ['seasons:getPublicPage', getSeasonPublicPageReturns],
      ['teams:listPublic', publicTeamsValidator],
      ['leagueGames:listPublic', publicSeasonScheduleValidator],
      ['leagueStandings:forSeason', getLeagueStandingsReturns],
      ['tournaments:getPublicPage', getTournamentPublicPageReturns],
      ['camps:getPublicPage', getCampPublicPageReturns],
      ['trainings:getPublicPage', getTrainingPublicPageReturns],
      ['search:leagues', searchLeaguesValidator],
      ['search:leaguesBySport', searchLeaguesBySportValidator],
      ['search:organizations', searchOrganizationsValidator],
      ['search:programs', searchProgramsValidator],
      ['search:programsBrowse', searchProgramsBrowseValidator],
    ]);
    for (const { returns, version } of OFFLINE_SAVED_QUERIES) {
      expect(Number.isInteger(version)).toBe(true);
      expect(returns).toBeDefined();
    }
    expect(Number.isInteger(VERSION)).toBe(true);
  });

  describe('key', () => {
    it('is cvx-saved:<function>:<JSON args with sorted keys>, nested objects included', () => {
      expect(savedCopyKey(getPublicPage, { slug: 'gulf-coast' })).toBe(
        'cvx-saved:organizations:getPublicPage:{"slug":"gulf-coast"}',
      );
      expect(savedCopyKey(listedAnyArgs, { b: 1, a: { d: 2, c: [{ f: 1, e: 2 }] } })).toBe(
        'cvx-saved:organizations:getPublicPage:{"a":{"c":[{"e":2,"f":1}],"d":2},"b":1}',
      );
    });

    it('uses one key for the same args written in two key orders', () => {
      store.write(listedAnyArgs, { season: 's1', page: 2 }, page('One'));
      vi.setSystemTime(START + 1000);
      store.write(listedAnyArgs, { page: 2, season: 's1' }, page('Two'));
      expect(savedKeys()).toEqual([
        'cvx-saved:organizations:getPublicPage:{"page":2,"season":"s1"}',
      ]);
      expect(store.read(listedAnyArgs, { season: 's1', page: 2 })).toEqual({
        value: page('Two'),
        savedAt: START + 1000,
      });
    });
  });

  describe('write', () => {
    it('stores { v: convexToJson(result), savedAt, usedAt, version } for a listed query', () => {
      const result = {
        name: 'Gulf Coast',
        slug: 'gulf-coast',
        leagueCount: 1,
        locationCount: 1,
        sportCount: 0,
        sports: [],
      };
      store.write(getPublicPage, { slug: 'gulf-coast' }, result);
      const raw = localStorage.getItem(
        'cvx-saved:organizations:getPublicPage:{"slug":"gulf-coast"}',
      );
      expect(JSON.parse(raw ?? 'null')).toEqual({
        v: convexToJson(result),
        savedAt: START,
        usedAt: START,
        version: VERSION,
      });
      expect(store.read(getPublicPage, { slug: 'gulf-coast' })).toEqual({
        value: result,
        savedAt: START,
      });
    });

    it.each([
      [
        'organizations:listPublicLeagues',
        listPublicLeagues,
        list([
          {
            name: 'Coed 2s',
            slug: 'coed-2s',
            sportName: 'Beach volleyball',
            locationNames: ['Bayside'],
          },
        ]),
      ],
      [
        'organizations:listPublicLocations',
        listPublicLocations,
        list([{ name: 'Bayside', address: '4410 Gullwing Commons Dr' }]),
      ],
    ])(
      'saves page 1 of %s under a key with its slug and page, and reads it back',
      (name, query, result) => {
        const args = { slug: 'gulf-coast', page: 1 };
        store.write(query, args, result);
        const raw = localStorage.getItem(`cvx-saved:${name}:{"page":1,"slug":"gulf-coast"}`);
        expect(JSON.parse(raw ?? 'null')).toEqual({
          v: convexToJson(result),
          savedAt: START,
          usedAt: START,
          version: VERSION,
        });
        expect(store.read(query, args)).toEqual({ value: result, savedAt: START });
        expect(store.read(query, { slug: 'gulf-coast', page: 2 })).toBeUndefined();
      },
    );

    it('keeps the header and the two lists of one organization as three separate copies', () => {
      store.write(getPublicPage, { slug: 'a' }, page('A'));
      store.write(listPublicLeagues, { slug: 'a', page: 1 }, list([]));
      store.write(listPublicLocations, { slug: 'a', page: 1 }, list([]));
      expect(savedKeys()).toHaveLength(3);
      store.write(getPublicPage, { slug: 'a' }, null);
      expect(savedKeys()).toHaveLength(2);
    });

    it('writes nothing for a query that is not on the allow-list, and never reads one', () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      store.write(myTeams, { leagueId: 'a' }, ['Sharks']);
      expect(setItem).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);

      localStorage.setItem(
        'cvx-saved:teams:mine:{"leagueId":"a"}',
        JSON.stringify({ v: ['Sharks'], savedAt: START, usedAt: START, version: VERSION }),
      );
      const getItem = vi.spyOn(Storage.prototype, 'getItem');
      expect(store.read(myTeams, { leagueId: 'a' })).toBeUndefined();
      expect(getItem).not.toHaveBeenCalled();
    });

    it('removes the entry when the live result is null or undefined', () => {
      store.write(getPublicPage, { slug: 'a' }, page('A'));
      store.write(getPublicPage, { slug: 'b' }, page('B'));
      expect(savedKeys()).toHaveLength(2);
      store.write(getPublicPage, { slug: 'a' }, null);
      store.write(getPublicPage, { slug: 'b' }, undefined);
      expect(savedKeys()).toEqual([]);
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
    });

    it(`keeps at most ${SAVED_COPY_MAX_ENTRIES} entries, removing the least recently used first`, () => {
      for (let i = 0; i < SAVED_COPY_MAX_ENTRIES; i++) {
        vi.setSystemTime(START + i * 1000);
        store.write(getPublicPage, { slug: `org-${i}` }, page(`Org ${i}`));
      }
      expect(savedKeys()).toHaveLength(SAVED_COPY_MAX_ENTRIES);

      vi.setSystemTime(START + 100_000);
      expect(store.read(getPublicPage, { slug: 'org-0' })?.value).toEqual(page('Org 0'));

      vi.setSystemTime(START + 200_000);
      store.write(getPublicPage, { slug: 'org-new' }, page('New'));
      const keys = savedKeys();
      expect(keys).toHaveLength(SAVED_COPY_MAX_ENTRIES);
      expect(keys).toContain(savedCopyKey(getPublicPage, { slug: 'org-0' }));
      expect(keys).toContain(savedCopyKey(getPublicPage, { slug: 'org-new' }));
      expect(keys).not.toContain(savedCopyKey(getPublicPage, { slug: 'org-1' }));

      vi.setSystemTime(START + 300_000);
      store.write(getPublicPage, { slug: 'org-newer' }, page('Newer'));
      expect(savedKeys()).toHaveLength(SAVED_COPY_MAX_ENTRIES);
      expect(savedKeys()).not.toContain(savedCopyKey(getPublicPage, { slug: 'org-2' }));
    });

    it(`given ${String(SAVED_COPY_MAX_ENTRIES + 1)} saved results, one more write removes the least recently used down to the limit`, () => {
      for (let i = 0; i <= SAVED_COPY_MAX_ENTRIES; i++) {
        const at = START + i * 1000;
        localStorage.setItem(
          savedCopyKey(getPublicPage, { slug: `org-${String(i)}` }),
          JSON.stringify({
            v: page(`Org ${String(i)}`),
            savedAt: at,
            usedAt: at,
            version: VERSION,
          }),
        );
      }
      expect(savedKeys()).toHaveLength(SAVED_COPY_MAX_ENTRIES + 1);

      vi.setSystemTime(START + 100_000);
      store.write(getPublicPage, { slug: 'org-new' }, page('New'));
      const keys = savedKeys();
      expect(keys).toHaveLength(SAVED_COPY_MAX_ENTRIES);
      expect(keys).toContain(savedCopyKey(getPublicPage, { slug: 'org-new' }));
      expect(keys).not.toContain(savedCopyKey(getPublicPage, { slug: 'org-0' }));
      expect(keys).not.toContain(savedCopyKey(getPublicPage, { slug: 'org-1' }));
      expect(keys).toContain(savedCopyKey(getPublicPage, { slug: 'org-2' }));
      expect(keys).toContain(
        savedCopyKey(getPublicPage, { slug: `org-${String(SAVED_COPY_MAX_ENTRIES)}` }),
      );
    });

    it('updating an existing entry removes nothing else', () => {
      for (let i = 0; i < SAVED_COPY_MAX_ENTRIES; i++) {
        vi.setSystemTime(START + i * 1000);
        store.write(getPublicPage, { slug: `org-${i}` }, page(`Org ${i}`));
      }
      vi.setSystemTime(START + 100_000);
      store.write(getPublicPage, { slug: 'org-10' }, page('Org 10 renamed'));
      expect(savedKeys()).toHaveLength(SAVED_COPY_MAX_ENTRIES);
      expect(store.read(getPublicPage, { slug: 'org-10' })).toEqual({
        value: page('Org 10 renamed'),
        savedAt: START + 100_000,
      });
    });

    it('does not save a result larger than the size budget, and drops the older copy of it', () => {
      store.write(getPublicPage, { slug: 'big' }, page('Small'));
      const huge = page('x'.repeat(SAVED_COPY_MAX_TOTAL_LENGTH));
      store.write(getPublicPage, { slug: 'big' }, huge);
      expect(savedKeys()).toEqual([]);
      expect(store.read(getPublicPage, { slug: 'big' })).toBeUndefined();
    });

    it('removes the least recently used entries until all of them fit the size budget', () => {
      const quarter = page('x'.repeat(Math.floor(SAVED_COPY_MAX_TOTAL_LENGTH / 4)));
      for (let i = 0; i < 4; i++) {
        vi.setSystemTime(START + i * 1000);
        store.write(getPublicPage, { slug: `q-${i}` }, quarter);
      }
      expect(savedKeys()).toEqual([
        savedCopyKey(getPublicPage, { slug: 'q-1' }),
        savedCopyKey(getPublicPage, { slug: 'q-2' }),
        savedCopyKey(getPublicPage, { slug: 'q-3' }),
      ]);
    });

    it('does not save a live result that does not match the query result, and removes the older copy', () => {
      store.write(getPublicPage, { slug: 'a' }, page('A'));
      store.write(getPublicPage, { slug: 'a' }, { name: 'Shape Only' });
      expect(savedKeys()).toEqual([]);
      store.write(getPublicPage, { slug: 'a' }, 42);
      expect(savedKeys()).toEqual([]);
    });

    it('removes entries of another version, of an unlisted query, or saved in the future when it makes room', () => {
      plantSavedCopy(getPublicPage, { slug: 'old-version' }, page('Old'), START, {
        version: VERSION + 1,
      });
      plantSavedCopy(getPublicPage, { slug: 'future' }, page('Future'), START + DAY);
      localStorage.setItem(
        'cvx-saved:teams:mine:{"leagueId":"a"}',
        JSON.stringify({ v: ['Sharks'], savedAt: START, usedAt: START, version: VERSION }),
      );
      localStorage.setItem('cvx-savedX-not-ours', 'kept');
      store.write(getPublicPage, { slug: 'new' }, page('New'));
      expect(savedKeys()).toEqual([savedCopyKey(getPublicPage, { slug: 'new' })]);
      expect(localStorage.getItem('cvx-savedX-not-ours')).toBe('kept');
    });

    it('removes expired entries when it makes room', () => {
      store.write(getPublicPage, { slug: 'old' }, page('Old'));
      vi.setSystemTime(START + SAVED_COPY_MAX_AGE_MS + 1);
      store.write(getPublicPage, { slug: 'new' }, page('New'));
      expect(savedKeys()).toEqual([savedCopyKey(getPublicPage, { slug: 'new' })]);
    });
  });

  describe('read', () => {
    it('uses an entry up to 14 days old', () => {
      store.write(getPublicPage, { slug: 'a' }, page('A'));
      vi.setSystemTime(START + SAVED_COPY_MAX_AGE_MS);
      expect(store.read(getPublicPage, { slug: 'a' })).toEqual({
        value: page('A'),
        savedAt: START,
      });
    });

    it('does not use an entry older than 14 days, and removes it', () => {
      expect(SAVED_COPY_MAX_AGE_MS).toBe(14 * DAY);
      store.write(getPublicPage, { slug: 'a' }, page('A'));
      vi.setSystemTime(START + SAVED_COPY_MAX_AGE_MS + 1);
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });

    it('returns nothing for a missing entry, and drops an entry that is not a saved copy', () => {
      expect(store.read(getPublicPage, { slug: 'none' })).toBeUndefined();
      const key = savedCopyKey(getPublicPage, { slug: 'bad' });
      for (const raw of ['not json', '{"savedAt":1}', '{"v":1,"savedAt":"x"}', 'null']) {
        localStorage.setItem(key, raw);
        expect(store.read(getPublicPage, { slug: 'bad' }), raw).toBeUndefined();
        expect(localStorage.getItem(key), raw).toBeNull();
      }
    });

    it.each([
      ['an object missing fields', { name: 'Shape Only' }],
      ['a number', 42],
      ['a string', 'x'],
      ['an array', [1, 2]],
      ['a total of the wrong type', { ...page('A'), leagueCount: 'none' }],
      [
        'the earlier shape with lists and no totals',
        { name: 'A', slug: 'org', leagues: [], locations: [] },
      ],
      ['null (write never stores it)', null],
    ])(
      'does not use a value that does not match the query result (%s), and removes it',
      (_, value) => {
        plantSavedCopy(getPublicPage, { slug: 'bad' }, value, START);
        expect(store.read(getPublicPage, { slug: 'bad' })).toBeUndefined();
        expect(savedKeys()).toEqual([]);
      },
    );

    it('uses a value with a field the query result does not name (a newer build added it)', () => {
      plantSavedCopy(getPublicPage, { slug: 'a' }, { ...page('A'), seasonCount: 0 }, START);
      expect(store.read(getPublicPage, { slug: 'a' })?.value).toEqual({
        ...page('A'),
        seasonCount: 0,
      });
    });

    const league = { name: 'L', slug: 'l', sportName: 'Soccer', locationNames: ['Field'] };
    const location = { name: 'Field', address: '1 Main St' };
    it.each([
      ['a nested field of the wrong type', { ...list([]), rows: [{ ...league, name: 1 }] }],
      [
        'a nested list item of the wrong type',
        { ...list([]), rows: [{ ...league, locationNames: [1] }] },
      ],
      ['a nested required field missing', { ...list([]), rows: [{ name: 'L' }] }],
      ['a null list item', { ...list([]), rows: [null] }],
      ['rows that are not an array', { ...list([]), rows: 'none' }],
      ['a top-level required field missing', { rows: [], page: 1, pageCount: 1 }],
    ])('does not use a list of the wrong shape (%s), and removes it', (_, value) => {
      plantSavedCopy(listPublicLeagues, { slug: 'bad', page: 1 }, value, START);
      expect(store.read(listPublicLeagues, { slug: 'bad', page: 1 })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });

    it('does not use a league row where a location row belongs, or the reverse, and removes it', () => {
      plantSavedCopy(listPublicLocations, { slug: 'a', page: 1 }, list([league]), START);
      plantSavedCopy(listPublicLeagues, { slug: 'a', page: 1 }, list([location]), START);
      expect(store.read(listPublicLocations, { slug: 'a', page: 1 })).toBeUndefined();
      expect(store.read(listPublicLeagues, { slug: 'a', page: 1 })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });

    describe('a saved search', () => {
      const searchLeagues = api.search.leagues;
      const args = { q: 'coed 4s austin' };

      it('uses a copy saved before suggestions existed', () => {
        const copy = { rows: [], more: false };
        plantSavedCopy(searchLeagues, args, copy, START);
        expect(store.read(searchLeagues, args)?.value).toEqual(copy);
      });

      it('uses a copy with suggestions', () => {
        const copy = { rows: [], more: false, suggestions: ['coed 4s'] };
        plantSavedCopy(searchLeagues, args, copy, START);
        expect(store.read(searchLeagues, args)?.value).toEqual(copy);
      });

      it('does not use a copy whose suggestions are not strings, and removes it', () => {
        plantSavedCopy(searchLeagues, args, { rows: [], more: false, suggestions: [1] }, START);
        expect(store.read(searchLeagues, args)).toBeUndefined();
        expect(savedKeys()).toEqual([]);
      });
    });

    describe('a season saved before it had prices', () => {
      const season = {
        name: 'Summer 2027',
        slug: 'summer-2027',
        startDate: '2027-06-06',
        endDate: '2027-08-29',
        registrationDeadline: '2027-05-23',
        minimumRosterSize: 4,
        isFull: false,
        league: { ...league, divisionLabel: 'Coed · 7v7 · Rec' },
      };
      const seasonPage = {
        ...season,
        formatName: '7v7',
        organization: { name: 'Org', slug: 'org' },
      };
      const prices = { teamPriceCents: 40000, playerPriceCents: 0, feeShownToPayer: false };
      const pageArgs = { orgSlug: 'org', leagueSlug: 'l', seasonSlug: 'summer-2027' };
      const readPage = (value: Value) => {
        plantSavedCopy(api.seasons.getPublicPage, pageArgs, value, START);
        return store.read(api.seasons.getPublicPage, pageArgs)?.value;
      };
      const readOpen = (value: Value) => {
        plantSavedCopy(api.seasons.listOpenForOrganization, { orgSlug: 'org' }, value, START);
        return store.read(api.seasons.listOpenForOrganization, { orgSlug: 'org' })?.value;
      };

      it('is used on the season page and in the open list, as is one with prices', () => {
        expect(readPage(seasonPage)).toEqual(seasonPage);
        expect(readPage({ ...seasonPage, ...prices })).toEqual({ ...seasonPage, ...prices });
        expect(readOpen([season])).toEqual([season]);
        expect(readOpen([{ ...season, ...prices }])).toEqual([{ ...season, ...prices }]);
      });

      it.each([
        ['a price', { teamPriceCents: '400' }],
        ['who pays the fee', { feeShownToPayer: 'yes' }],
      ])('is not used with %s of the wrong type', (_, wrong) => {
        expect(readPage({ ...seasonPage, ...prices, ...wrong })).toBeUndefined();
        expect(readOpen([{ ...season, ...prices, ...wrong }])).toBeUndefined();
      });
    });

    describe('a tournament, camp, or training program saved before it had prices', () => {
      const program = {
        name: 'Program',
        slug: 'program',
        sportName: 'Beach volleyball',
      };
      const organization = { name: 'Org', slug: 'org' };
      const dates = {
        startDate: '2027-06-12',
        endDate: '2027-06-13',
        registrationDeadline: '2027-06-05',
        minimumRosterSize: 2,
        divisionLabel: 'Coed · 2v2 · Open',
      };
      const ages = { minimumAge: 9, maximumAge: 14 };
      const sessionDates = {
        startDate: '2027-07-05',
        endDate: '2027-07-09',
        registrationDeadline: '2027-07-01',
        placesLeft: 15,
      };
      const pattern = {
        weekday: 2,
        startTime: '18:00',
        endTime: '19:00',
        firstDate: '2027-02-02',
        weeks: 3,
        registrationDeadline: '2027-02-01',
      };
      const teamPrices = { teamPriceCents: 8000, playerPriceCents: 0, feeShownToPayer: false };
      const read = (query: typeof listedAnyArgs, args: Record<string, string>, value: Value) => {
        plantSavedCopy(query, args, value, START);
        return store.read(query, args)?.value;
      };
      const query = (name: string) =>
        makeFunctionReference<'query', Record<string, unknown>, unknown>(name);

      it.each<[string, string, Record<string, string>, (prices: object) => Value, object]>([
        [
          'the tournament page',
          'tournaments:getPublicPage',
          { orgSlug: 'org', tournamentSlug: 'program' },
          (prices) => ({
            ...program,
            ...dates,
            organization,
            locations: [],
            maximumTeams: 16,
            ...prices,
          }),
          teamPrices,
        ],
        [
          'the list of open tournaments',
          'tournaments:listOpenForOrganization',
          { orgSlug: 'org' },
          (prices) => [{ ...program, ...dates, locationNames: [], ...prices }],
          teamPrices,
        ],
        [
          'the camp page',
          'camps:getPublicPage',
          { orgSlug: 'org', campSlug: 'program' },
          (prices) => ({
            ...program,
            ...ages,
            organization,
            coachNames: [],
            locations: [],
            sessions: [{ sessionId: 'cs1', name: 'Week 1', ...sessionDates, ...prices }],
          }),
          { priceCents: 15000 },
        ],
        [
          'the list of open camp sessions',
          'camps:listOpenForOrganization',
          { orgSlug: 'org' },
          (prices) => [
            {
              ...program,
              ...ages,
              ...sessionDates,
              sessionName: 'Week 1',
              locationNames: [],
              ...prices,
            },
          ],
          { priceCents: 15000, feeShownToPayer: false },
        ],
        [
          'the training page',
          'trainings:getPublicPage',
          { orgSlug: 'org', trainingSlug: 'program' },
          (prices) => ({
            ...program,
            organization,
            coachNames: ['Dana Ruiz'],
            locations: [],
            pattern,
            classes: [],
            ...prices,
          }),
          { seriesPriceCents: 12000, classPriceCents: 2000, feeShownToPayer: false },
        ],
      ])(
        'is used for %s, as is one with prices, but not one with a price of the wrong type',
        (_, name, args, copy, prices) => {
          expect(read(query(name), args, copy({}))).toEqual(copy({}));
          expect(read(query(name), args, copy(prices))).toEqual(copy(prices));
          const wrong = Object.fromEntries(Object.keys(prices).map((key) => [key, '80']));
          expect(read(query(name), args, copy(wrong))).toBeUndefined();
        },
      );
    });

    describe('a copy saved while a program had one coach name', () => {
      const organization = { name: 'Org', slug: 'org' };
      const camp = {
        name: 'Camp',
        slug: 'camp',
        sportName: 'Beach volleyball',
        minimumAge: 9,
        maximumAge: 14,
      };
      const pattern = {
        weekday: 2,
        startTime: '18:00',
        endTime: '19:00',
        firstDate: '2027-02-02',
        weeks: 3,
        registrationDeadline: '2027-02-01',
      };
      const training = { name: 'Clinic', slug: 'clinic', sportName: 'Beach volleyball' };
      const campPage = { ...camp, organization, locations: [], sessions: [] };
      const trainingPage = { ...training, organization, locations: [], pattern, classes: [] };
      const campRow = {
        ...camp,
        locationNames: [],
        lastSessionEndDate: '2027-07-09',
        sessions: [],
      };
      const trainingRow = {
        ...training,
        ...pattern,
        locationNames: [],
        lastClassDate: '2027-02-16',
      };
      const coach = { coachName: 'Dana Ruiz' };
      const coaches = { coachNames: ['Dana Ruiz'] };

      it.each<[string, string, Value, Value]>([
        ['the camp page', 'camps:getPublicPage', campPage, { ...campPage, ...coaches }],
        [
          'the training page',
          'trainings:getPublicPage',
          { ...trainingPage, ...coach },
          { ...trainingPage, ...coaches },
        ],
        ['the camps list', 'camps:listPublic', list([campRow]), list([{ ...campRow, ...coaches }])],
        [
          'the training list',
          'trainings:listPublic',
          list([{ ...trainingRow, ...coach }]),
          list([{ ...trainingRow, ...coaches }]),
        ],
      ])('is not used for %s, and is removed; one with every name is', (_, name, old, current) => {
        const query = makeFunctionReference<'query', Record<string, unknown>, unknown>(name);
        const args = { orgSlug: 'org' };
        plantSavedCopy(query, args, old, START);
        expect(store.read(query, args)).toBeUndefined();
        expect(savedKeys()).toEqual([]);
        plantSavedCopy(query, args, current, START);
        expect(store.read(query, args)?.value).toEqual(current);
      });
    });

    it('uses a list with extra fields inside its rows', () => {
      const leagues = list([{ ...league, logo: 'x' }]);
      const locations = list([{ ...location, lat: 1.5 }]);
      plantSavedCopy(listPublicLeagues, { slug: 'a', page: 1 }, leagues, START);
      plantSavedCopy(listPublicLocations, { slug: 'a', page: 1 }, locations, START);
      expect(store.read(listPublicLeagues, { slug: 'a', page: 1 })?.value).toEqual(leagues);
      expect(store.read(listPublicLocations, { slug: 'a', page: 1 })?.value).toEqual(locations);
    });

    it.each([
      ['another version', { version: VERSION + 1 }],
      ['no version (saved before versions)', { version: undefined }],
      ['a version that is not a number', { version: String(VERSION) }],
    ])('does not use an entry with %s, and removes it', (_, stored) => {
      plantSavedCopy(getPublicPage, { slug: 'a' }, page('A'), START, stored);
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });

    it('does not use an entry saved in the future, and removes it', () => {
      plantSavedCopy(getPublicPage, { slug: 'a' }, page('A'), START + SAVED_COPY_MAX_FUTURE_MS + 1);
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
      expect(savedKeys()).toEqual([]);

      plantSavedCopy(getPublicPage, { slug: 'b' }, page('B'), START + 365 * DAY);
      expect(store.read(getPublicPage, { slug: 'b' })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });

    it('uses an entry saved up to a minute ahead of the clock (a small clock correction)', () => {
      expect(SAVED_COPY_MAX_FUTURE_MS).toBe(60_000);
      plantSavedCopy(getPublicPage, { slug: 'a' }, page('A'), START + SAVED_COPY_MAX_FUTURE_MS);
      expect(store.read(getPublicPage, { slug: 'a' })?.savedAt).toBe(
        START + SAVED_COPY_MAX_FUTURE_MS,
      );
    });

    it('removes an entry whose Convex JSON does not decode', () => {
      plantSavedCopy(getPublicPage, { slug: 'a' }, null, START, {
        v: { ...page('A'), name: { $integer: 'zz' } },
      });
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
      expect(savedKeys()).toEqual([]);
    });
  });

  describe('storage errors', () => {
    it('ignores a throwing setItem, getItem, and removeItem', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      expect(() => {
        store.write(getPublicPage, { slug: 'a' }, page('A'));
      }).not.toThrow();
      expect(() => {
        store.write(getPublicPage, { slug: 'a' }, null);
      }).not.toThrow();
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
    });

    it('ignores a window whose localStorage getter throws (storage blocked)', () => {
      vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      expect(() => {
        store.write(getPublicPage, { slug: 'a' }, page('A'));
      }).not.toThrow();
      expect(store.read(getPublicPage, { slug: 'a' })).toBeUndefined();
    });
  });
});
