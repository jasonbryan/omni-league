import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { provideRouter, Router, RouterLink } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONVEX_CLIENT } from '../../core/data/convex';
import {
  FakeConvexClient,
  type FakeSubscription,
} from '../../core/data/convex/testing/fake-convex-client';
import { PAGE_LOAD_WAIT_MS } from '../../public-layout/page-load-wait-ms';
import { PlainTestPage } from '../../shell/testing/test-pages';
import { allRadiusClasses } from '../../ui/testing/radius-classes';
import { slotsOf } from '../../ui/testing/helm-slots';
import { PublicSeasonPage } from './public-season-page';
import {
  NO_STANDINGS,
  NO_TEAMS,
  PLAYED_RESULTS,
  PLAYED_SCHEDULE,
  seasonQueryResults,
  STANDINGS,
  SUMMER_2027,
  TEAM_NAMES,
  teamsPage,
  without,
} from './testing/season-data';
import { expectBadge } from '../../ui/testing/badge';
import { expectBareCard } from '../../ui/testing/card';

const SEASON = 'seasons:getPublicPage';
const TEAMS = 'teams:listPublic';
const SCHEDULE_QUERY = 'leagueGames:listPublic';
const STANDINGS_QUERY = 'leagueStandings:forSeason';
const LEAGUE_PATH = '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s';
const PATH = `${LEAGUE_PATH}/seasons/summer-2027`;

let client: FakeConvexClient;

async function open(url = PATH, state?: Record<string, unknown>): Promise<RouterTestingHarness> {
  client = new FakeConvexClient();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        {
          path: 'organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug',
          component: PublicSeasonPage,
        },
        { path: '**', component: PlainTestPage },
      ]),
      { provide: CONVEX_CLIENT, useValue: client },
    ],
  });
  const harness = await RouterTestingHarness.create(state === undefined ? url : undefined);
  if (state !== undefined) await TestBed.inject(Router).navigateByUrl(url, { state });
  TestBed.tick();
  return harness;
}

function subscription(name: string): FakeSubscription {
  const active = client.activeSubscriptions.filter((s) => s.name === name);
  expect(active, name).toHaveLength(1);
  return active[0];
}

function emit(results: Record<string, unknown> = seasonQueryResults()): void {
  for (const [name, value] of Object.entries(results)) subscription(name).emit(value);
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await harness.fixture.whenStable();
  }
}

const host = (harness: RouterTestingHarness) => harness.fixture.nativeElement as HTMLElement;
const text = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
// The template drops the whitespace between elements, so `textContent` runs a label into its value.
const spaced = (el: Element | null | undefined) =>
  (el?.innerHTML ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const head = () => TestBed.inject(DOCUMENT).head;
const metaContent = (property: string) =>
  head().querySelector(`meta[property="${property}"]`)?.getAttribute('content') ?? null;
const canonical = () => head().querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;

function details(harness: RouterTestingHarness): [string, string[]][] {
  return [...host(harness).querySelectorAll('main dl > div')].map((row) => [
    text(row.querySelector('dt')),
    [...row.querySelectorAll('dd')].map(spaced),
  ]);
}

const card = (harness: RouterTestingHarness) => host(harness).querySelector('#registration');

// 18:00 UTC is 06:00 on that date at UTC-12.
const at = (date: string) => Date.parse(`${date}T18:00:00Z`);
const HOUR = 60 * 60 * 1000;

// Each live result is saved to localStorage; a saved copy from one test must not seed the next one, nor a later spec file (spec files share one global).
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(at('2027-04-01'));
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  for (const el of head().querySelectorAll('meta[property^="og:"], link[rel="canonical"]')) {
    el.remove();
  }
});

describe('PublicSeasonPage queries', () => {
  it("asks for the season, its schedule, and its standings with the route's slugs only, and its teams' page 1", async () => {
    await open(`${PATH}?ott=SECRET&utm_source=x#details`);
    expect(
      client.activeSubscriptions
        .map(({ name, args }) => ({ name, args }))
        .sort((a, b) => (a.name < b.name ? -1 : 1)),
    ).toEqual([
      {
        name: SCHEDULE_QUERY,
        args: {
          orgSlug: 'gulf-coast-sport-social',
          leagueSlug: 'sunday-reverse-coed-4s',
          seasonSlug: 'summer-2027',
        },
      },
      {
        name: STANDINGS_QUERY,
        args: {
          orgSlug: 'gulf-coast-sport-social',
          leagueSlug: 'sunday-reverse-coed-4s',
          seasonSlug: 'summer-2027',
        },
      },
      {
        name: SEASON,
        args: {
          orgSlug: 'gulf-coast-sport-social',
          leagueSlug: 'sunday-reverse-coed-4s',
          seasonSlug: 'summer-2027',
        },
      },
      {
        name: TEAMS,
        args: {
          orgSlug: 'gulf-coast-sport-social',
          leagueSlug: 'sunday-reverse-coed-4s',
          seasonSlug: 'summer-2027',
          page: 1,
        },
      },
    ]);
  });

  it('shows the skeleton with its status and no heading until the result has arrived', async () => {
    const harness = await open();
    await settle(harness);
    expect(host(harness).querySelector('main h1')).toBeNull();
    expect(host(harness).querySelector('main nav')).toBeNull();
    const skeleton = host(harness).querySelector('[data-testid="season-skeleton"]');
    expect(text(skeleton?.querySelector('[role="status"]'))).toBe('Loading the season.');
    expect(skeleton?.querySelector('[role="status"]')?.classList).toContain('sr-only');
    expect(skeleton?.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
    emit();
    await settle(harness);
    expect(text(host(harness).querySelector('main h1'))).toBe(
      'Sunday Reverse Coed 4s · Summer 2027',
    );
    expect(host(harness).querySelector('[data-testid="season-skeleton"]')).toBeNull();
  });

  it('draws both skeleton badges rounded-full and each fact icon rounded-lg', async () => {
    const harness = await open();
    await settle(harness);
    const skeleton = host(harness).querySelector('[data-testid="season-skeleton"]')!;
    const badges = skeleton.querySelectorAll('span.h-5\\.5');
    expect(allRadiusClasses(badges)).toEqual([['rounded-full'], ['rounded-full']]);
    const icons = skeleton.querySelectorAll(
      '[data-testid="season-skeleton-details"] .flex.gap-4 > span',
    );
    expect(icons.length).toBeGreaterThan(0);
    expect(allRadiusClasses(icons)).toEqual(Array.from(icons, () => ['rounded-lg']));
  });
});

describe('PublicSeasonPage skeleton names', () => {
  const NAMES = {
    organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
    league: {
      slug: 'sunday-reverse-coed-4s',
      name: 'Sunday Reverse Coed 4s',
      sportName: 'Beach volleyball',
    },
    season: { slug: 'summer-2027', name: 'Summer 2027' },
  };
  const SKELETON = '[data-testid="season-skeleton"]';
  const CRUMBS = '[data-testid="skeleton-breadcrumb"]';
  const HEADING = '[data-testid="season-skeleton-heading"]';
  const FALL_2027 = {
    name: 'Fall 2027',
    slug: 'fall-2027',
    startDate: '2027-09-12',
    registrationDeadline: '2027-09-05',
  };
  const FALL_PATH = `${LEAGUE_PATH}/seasons/fall-2027`;
  const FALL_NAMES = {
    ...NAMES,
    season: {
      slug: 'fall-2027',
      name: 'Fall 2027',
      registration: { deadline: '2027-09-05', startDate: '2027-09-12', isFull: false },
    },
  };
  const OPEN_STATE = {
    ...NAMES,
    season: {
      ...NAMES.season,
      registration: { deadline: '2027-05-23', startDate: '2027-06-06', isFull: false },
    },
  };
  const FULL_STATE = {
    ...OPEN_STATE,
    season: {
      ...OPEN_STATE.season,
      registration: { ...OPEN_STATE.season.registration, isFull: true },
    },
  };
  const CARD_BARS = '[data-testid="season-skeleton-card"] [data-slot="skeleton"]';
  const cardTexts = (skeleton: Element) =>
    [...skeleton.querySelectorAll(CARD_BARS)].map((bar) => text(bar));

  async function loading(state?: Record<string, unknown>): Promise<HTMLElement> {
    const harness = await open(PATH, state);
    await settle(harness);
    return host(harness).querySelector<HTMLElement>(SKELETON)!;
  }

  const crumbTexts = (skeleton: Element) =>
    [...skeleton.querySelectorAll(`${CRUMBS} li > span`)].map(text);

  it('shows the names the navigation carried, in place of the bars, while the data is on its way', async () => {
    const skeleton = await loading(NAMES);

    expect(crumbTexts(skeleton)).toEqual([
      'Gulf Coast Sport & Social',
      'Sunday Reverse Coed 4s',
      'Summer 2027',
    ]);
    expect(text(skeleton.querySelector(HEADING))).toBe('Sunday Reverse Coed 4s · Summer 2027');
    expect(skeleton.querySelector('[data-testid="skeleton-breadcrumb-row"]')).toBeNull();
    expect(text(skeleton.querySelector('[role="status"]'))).toBe('Loading the season.');
  });

  it.each([
    ['another season’s slug', { ...NAMES, season: { ...NAMES.season, slug: 'fall-2027' } }],
    ['another league’s slug', { ...NAMES, league: { ...NAMES.league, slug: 'saturday-coed-6s' } }],
    [
      'another organization’s slug',
      { ...NAMES, organization: { ...NAMES.organization, slug: 'lakeshore-sand-league' } },
    ],
    ['a season name that is not text', { ...NAMES, season: { ...NAMES.season, name: 4 } }],
    ['no season', { organization: NAMES.organization, league: NAMES.league }],
    ['the team page’s state', { registered: true }],
  ])('shows the bars for %s', async (_, state) => {
    const skeleton = await loading(state);

    expect(skeleton.querySelector(CRUMBS)).toBeNull();
    expect(text(skeleton.querySelector(HEADING))).toBe('');
    expect(skeleton.querySelectorAll('[data-testid="skeleton-breadcrumb-row"]')).toHaveLength(2);
  });

  it('draws the open card’s title and note as bars when the link’s state says the season is open', async () => {
    const skeleton = await loading(OPEN_STATE);

    expect(cardTexts(skeleton)).toEqual([
      'Registration open · closes May 23, 2027',
      '',
      '',
      expect.stringContaining('Captains register a team'),
    ]);
  });

  it('draws the full card when the link’s state says the season is full', async () => {
    const skeleton = await loading(FULL_STATE);

    expect(cardTexts(skeleton)[0]).toBe('This season is full');
  });

  it('draws the closed bars when the link said open and the page’s clock is past the deadline', async () => {
    vi.setSystemTime(at('2027-05-30'));
    const skeleton = await loading(OPEN_STATE);

    expect(cardTexts(skeleton)).toEqual(['', '', '', '']);
  });

  it('draws the closed bars when the link’s state holds a bad registration', async () => {
    const bad = {
      ...OPEN_STATE,
      season: { ...OPEN_STATE.season, registration: { deadline: 'May 1', startDate: 7 } },
    };
    const skeleton = await loading(bad);

    expect(cardTexts(skeleton)).toEqual(['', '', '', '']);
    expect(crumbTexts(skeleton)).toHaveLength(3);
  });

  it('shows the bars when the navigation carried no state', async () => {
    const skeleton = await loading();

    expect(skeleton.querySelector(CRUMBS)).toBeNull();
    expect(skeleton.querySelectorAll('[data-testid="skeleton-breadcrumb-row"]')).toHaveLength(2);
  });

  it('sets its breadcrumb and heading with the classes of the loaded ones, so both take the same height', async () => {
    const harness = await open(PATH, NAMES);
    await settle(harness);
    const skeleton = host(harness).querySelector<HTMLElement>(SKELETON)!;
    const placeholders = {
      list: skeleton.querySelector(CRUMBS)?.className,
      heading: skeleton.querySelector(HEADING)?.className,
      crumbs: [...skeleton.querySelectorAll(`${CRUMBS} li > span`)].map((span) => span.className),
    };

    emit();
    await settle(harness);
    const loaded = {
      list: host(harness).querySelector('nav[aria-label="Breadcrumb"] ol')?.className,
      heading: host(harness).querySelector('main h1')?.className,
      crumbs: [...host(harness).querySelectorAll('nav[aria-label="Breadcrumb"] li > a')].map(
        (link) => link.className,
      ),
    };

    const classSet = (className: string | undefined) => new Set(className?.split(/\s+/));
    expect(classSet(loaded.list)).toEqual(classSet(placeholders.list));
    expect(placeholders.heading).toBe(loaded.heading);
    expect(placeholders.crumbs).toHaveLength(3);
    for (const [i, className] of placeholders.crumbs.entries()) {
      for (const name of classSet(className)) expect(classSet(loaded.crumbs[i])).toContain(name);
    }
  });

  describe('when the page is reused for another season', () => {
    async function followedToFall(): Promise<{
      harness: RouterTestingHarness;
      skeleton: () => HTMLElement | null;
    }> {
      vi.setSystemTime(at('2027-07-01'));
      const harness = await open(PATH, NAMES);
      emit(
        seasonQueryResults({
          season: {
            ...SUMMER_2027,
            league: { ...SUMMER_2027.league, upcomingSeasons: [FALL_2027] },
          },
        }),
      );
      await settle(harness);
      expect(text(host(harness).querySelector('main h1'))).toBe(
        'Sunday Reverse Coed 4s · Summer 2027',
      );
      const next = card(harness)?.querySelector<HTMLAnchorElement>('a');
      expect(next?.getAttribute('href')).toBe(FALL_PATH);
      next?.click();
      await settle(harness);
      return {
        harness,
        skeleton: () => host(harness).querySelector<HTMLElement>(SKELETON),
      };
    }

    it('shows the next season’s names, not the first season’s, from the link’s state', async () => {
      const { skeleton } = await followedToFall();

      expect(crumbTexts(skeleton()!)).toEqual([
        'Gulf Coast Sport & Social',
        'Sunday Reverse Coed 4s',
        'Fall 2027',
      ]);
      expect(text(skeleton()?.querySelector(HEADING))).toBe('Sunday Reverse Coed 4s · Fall 2027');
    });

    it('keeps the next season’s names after its navigation has ended and before its query answers', async () => {
      const { harness, skeleton } = await followedToFall();
      expect(TestBed.inject(Router).currentNavigation()).toBeNull();

      TestBed.tick();
      await harness.fixture.whenStable();

      expect(text(skeleton()?.querySelector(HEADING))).toBe('Sunday Reverse Coed 4s · Fall 2027');
      expect(skeleton()?.querySelector('[data-testid="skeleton-breadcrumb-row"]')).toBeNull();
    });

    it('shows the bars when the next season is reached with no state, since the first season’s names do not match', async () => {
      const harness = await open(PATH, NAMES);
      emit();
      await settle(harness);

      await TestBed.inject(Router).navigateByUrl(FALL_PATH);
      await settle(harness);

      const skeleton = host(harness).querySelector<HTMLElement>(SKELETON);
      expect(skeleton?.querySelector(CRUMBS)).toBeNull();
      expect(skeleton?.querySelectorAll('[data-testid="skeleton-breadcrumb-row"]')).toHaveLength(2);
    });

    it('gives the link to a full next season the full flag in its state', async () => {
      vi.setSystemTime(at('2027-07-01'));
      const harness = await open();
      emit(
        seasonQueryResults({
          season: {
            ...SUMMER_2027,
            league: { ...SUMMER_2027.league, upcomingSeasons: [{ ...FALL_2027, isFull: true }] },
          },
        }),
      );
      await settle(harness);
      const link = harness.fixture.debugElement.query(
        By.css(`#registration a[href="${FALL_PATH}"]`),
      );

      expect(link.injector.get(RouterLink).state).toMatchObject({
        season: { slug: 'fall-2027', registration: { isFull: true } },
      });
    });

    it('gives the link to the next season the three names and the next season as navigation state', async () => {
      vi.setSystemTime(at('2027-07-01'));
      const harness = await open();
      emit(
        seasonQueryResults({
          season: {
            ...SUMMER_2027,
            league: { ...SUMMER_2027.league, upcomingSeasons: [FALL_2027] },
          },
        }),
      );
      await settle(harness);
      const link = harness.fixture.debugElement.query(
        By.css(`#registration a[href="${FALL_PATH}"]`),
      );

      expect(link.injector.get(RouterLink).state).toEqual(FALL_NAMES);
    });
  });
});

describe('PublicSeasonPage populated', () => {
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    harness = await open();
    emit();
    await settle(harness);
  });

  it('renders the breadcrumb organization, league, season, and the season as the only h1', () => {
    const main = host(harness).querySelector('main');
    const crumbs = [...(main?.querySelectorAll('nav[aria-label="Breadcrumb"] li') ?? [])];
    const links = crumbs.filter((li) => li.querySelector('a')).map((li) => li.querySelector('a'));
    expect(links.map(text)).toEqual([
      'Gulf Coast Sport & Social',
      'Sunday Reverse Coed 4s',
      'Summer 2027',
    ]);
    expect(links.map((a) => a?.getAttribute('href'))).toEqual([
      '/organizations/gulf-coast-sport-social',
      LEAGUE_PATH,
      PATH,
    ]);
    expect(links.map((a) => a?.getAttribute('aria-current'))).toEqual([null, null, 'page']);
    expect(crumbs.filter((li) => li.getAttribute('aria-hidden') === 'true')).toHaveLength(2);
    expect(main?.querySelectorAll('h1')).toHaveLength(1);
    expect(text(main?.querySelector('h1'))).toBe('Sunday Reverse Coed 4s · Summer 2027');
  });

  it('renders helm breadcrumb, ending with the season as a link to the current page', () => {
    const nav = host(harness).querySelector('main nav[aria-label="Breadcrumb"]');
    expect(slotsOf(nav)).toEqual([
      'breadcrumb',
      'breadcrumb-list',
      'breadcrumb-item',
      'breadcrumb-link',
      'breadcrumb-separator',
      'breadcrumb-item',
      'breadcrumb-link',
      'breadcrumb-separator',
      'breadcrumb-item',
      'breadcrumb-page',
    ]);
  });

  it('gives the league breadcrumb the organization, league, and sport names as navigation state, for the league page’s skeleton', () => {
    const link = harness.fixture.debugElement.query(
      By.css(`nav[aria-label="Breadcrumb"] a[href="${LEAGUE_PATH}"]`),
    );

    expect(link.injector.get(RouterLink).state).toEqual({
      organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
      league: {
        slug: 'sunday-reverse-coed-4s',
        name: 'Sunday Reverse Coed 4s',
        sportName: 'Beach volleyball',
      },
    });
  });

  it('shows the sport badge above the h1, which names the league and the season together', () => {
    const h1 = host(harness).querySelector('main h1');
    const badge = h1?.previousElementSibling?.querySelector('[data-slot="badge"]');
    expect(text(badge)).toBe('Beach volleyball');
    expectBadge(badge, 'secondary', 'fit');
    expect(text(h1)).toBe('Sunday Reverse Coed 4s · Summer 2027');
  });

  it('puts the registration card after the h1 and before the season details', () => {
    const main = host(harness).querySelector('main')!;
    const h1 = main.querySelector('h1')!;
    const registration = main.querySelector('#registration')!;
    const details = main.querySelector('section[aria-labelledby="details-heading"]')!;
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(h1.compareDocumentPosition(registration) & follows).toBeTruthy();
    expect(registration.compareDocumentPosition(details) & follows).toBeTruthy();
  });

  it('draws the registration card as a bare helm card that sticks from lg', () => {
    const cards = host(harness).querySelectorAll('#registration [data-slot="card"]');
    expect(cards).toHaveLength(1);
    expectBareCard(cards[0], 'min-h-66 sm:min-h-58 p-5 md:p-6 lg:sticky lg:top-24 lg:min-h-0');
  });

  it('lists the dates, division, deadline, price, and location with its address in a labelled details list', () => {
    const panel = host(harness).querySelector('main section[aria-labelledby="details-heading"]');
    expect(text(panel?.querySelector('h2'))).toBe('Season details');
    expect(details(harness)).toEqual([
      ['Dates', ['Jun 6 – Aug 29, 2027']],
      ['Division', ['Coed · 4v4 · Rec', 'From the league · teams need at least 4 players']],
      ['Registration closes', ['May 23, 2027']],
      ['Price', ['Team $400.00']],
      ['Location', ['North Beach Sand Courts 3500 Sandcourt Ln, Corpus Christi, TX 78402']],
    ]);
    expect(text(host(harness).querySelector('main dl'))).not.toMatch(/weeks|Sundays/);
  });

  it('marks up each date with its stored value', () => {
    const times = [...host(harness).querySelectorAll('main dl time')];
    expect(times.map((time) => [text(time), time.getAttribute('datetime')])).toEqual([
      ['Jun 6', '2027-06-06'],
      ['Aug 29, 2027', '2027-08-29'],
      ['May 23, 2027', '2027-05-23'],
    ]);
  });

  it('shows an open card with the deadline, both register links, and the line about teams and free agents', () => {
    const open = card(harness);
    expect(text(open?.querySelector('h2'))).toBe('Registration');
    expect(spaced(open)).toContain('Registration open');
    expect(spaced(open)).toContain('Registration open · closes May 23, 2027');
    expect(spaced(open)).toContain(
      'Captains register a team, then invite their players. Without a team? Register as a free agent, and an organizer places you on one.',
    );
    const links = [...(open?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
      [
        'Register a team',
        '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/team',
      ],
      [
        'Register as a free agent',
        '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/free-agent',
      ],
    ]);
  });

  it('explains how registration works in three numbered steps', () => {
    const section = host(harness).querySelector('section[aria-labelledby="how-heading"]');
    expect(text(section?.querySelector('h2'))).toBe('How registration works');
    expect([...(section?.querySelectorAll('li') ?? [])].map(spaced)).toEqual([
      '1 Register Register a team as its captain, or register on your own as a free agent.',
      '2 Build your roster Captains share an invite link. Teams need at least 4 players before registration closes.',
      '3 Play Games start Jun 6, 2027 at North Beach Sand Courts.',
    ]);
  });

  it('reads both prices, with the platform fee when the payer pays it', async () => {
    const season = { ...SUMMER_2027, playerPriceCents: 6000, feeShownToPayer: true };
    emit(seasonQueryResults({ season }));
    await settle(harness);
    expect(details(harness)).toContainEqual([
      'Price',
      ['Team $400.00 · Player $60.00 plus a platform fee'],
    ]);
  });

  it('reads Free for a season with no price', async () => {
    emit(seasonQueryResults({ season: { ...SUMMER_2027, teamPriceCents: 0 } }));
    await settle(harness);
    expect(details(harness)).toContainEqual(['Price', ['Free']]);
  });

  it('shows no price from a copy saved before seasons had one', async () => {
    const season = without(
      without(without(SUMMER_2027, 'teamPriceCents'), 'playerPriceCents'),
      'feeShownToPayer',
    );
    emit(seasonQueryResults({ season }));
    await settle(harness);
    expect(details(harness).map(([term]) => term)).toEqual([
      'Dates',
      'Division',
      'Registration closes',
      'Location',
    ]);
    expect(text(host(harness).querySelector('main'))).not.toMatch(/\$|price|fee|free(?! agent)/i);
  });

  it('sets the title and the Open Graph tags from the results, with the season’s path as canonical', () => {
    expect(TestBed.inject(Title).getTitle()).toBe(
      'Sunday Reverse Coed 4s · Summer 2027 | Gulf Coast Sport & Social | Omni League',
    );
    expect(metaContent('og:title')).toBe(
      'Sunday Reverse Coed 4s · Summer 2027 | Gulf Coast Sport & Social | Omni League',
    );
    expect(metaContent('og:type')).toBe('website');
    expect(metaContent('og:description')).toBe(
      'Jun 6 – Aug 29, 2027. 4v4, teams need at least 4 players.',
    );
    expect(metaContent('og:url')).toBe(`${window.location.origin}${PATH}`);
    expect(canonical()).toBe(`${window.location.origin}${PATH}`);
  });

  it('renders in the public layout: top bar and footer, no organization sidebar and no menu button', () => {
    const root = host(harness);
    expect(root.querySelector('app-public-layout')).not.toBeNull();
    expect(root.querySelector('app-shell')).toBeNull();
    expect(root.querySelectorAll('header')).toHaveLength(1);
    expect(root.querySelectorAll('footer')).toHaveLength(1);
    const names = [...root.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label'));
    expect(names).toContain('Footer');
    expect(names).not.toContain('Gulf Coast Sport & Social');
    expect(root.querySelector('button[aria-label="Open navigation"]')).toBeNull();
  });

  it('writes several locations as "Locations", in the league’s order, each with its address', async () => {
    emit(
      seasonQueryResults({
        season: {
          ...SUMMER_2027,
          league: {
            ...SUMMER_2027.league,
            locations: [
              { name: 'Bayside Athletic Complex', address: '1 Bay Road, Corpus Christi, TX 78412' },
              { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln' },
            ],
          },
        },
      }),
    );
    await settle(harness);
    expect(details(harness)[4]).toEqual([
      'Locations',
      [
        'Bayside Athletic Complex 1 Bay Road, Corpus Christi, TX 78412',
        'North Beach Sand Courts 3500 Sandcourt Ln',
      ],
    ]);
  });

  it('shows the names alone for a saved copy made before addresses were stored', async () => {
    const league = without(SUMMER_2027.league, 'locations');
    emit(seasonQueryResults({ season: { ...SUMMER_2027, league } }));
    await settle(harness);
    expect(details(harness)[4]).toEqual(['Location', ['North Beach Sand Courts']]);
  });

  it('leaves out the location row when the league has no location name', async () => {
    emit(
      seasonQueryResults({
        season: {
          ...SUMMER_2027,
          league: { ...SUMMER_2027.league, locationNames: [], locations: [] },
        },
      }),
    );
    await settle(harness);
    expect(details(harness).map(([term]) => term)).toEqual([
      'Dates',
      'Division',
      'Registration closes',
      'Price',
    ]);
    expect(text(host(harness).querySelector('section[aria-labelledby="how-heading"]'))).toContain(
      'Games start Jun 6, 2027.',
    );
  });

  it('shows the format and the team size for a league with no division yet', async () => {
    const league = without(SUMMER_2027.league, 'divisionLabel');
    emit(seasonQueryResults({ season: { ...SUMMER_2027, league } }));
    await settle(harness);
    expect(details(harness)[1]).toEqual(['Division', ['4v4', 'Teams need at least 4 players']]);
  });

  it('writes one date for a season of one day and both years across two', async () => {
    emit(
      seasonQueryResults({
        season: { ...SUMMER_2027, startDate: '2027-09-08', endDate: '2027-09-08' },
      }),
    );
    await settle(harness);
    expect(details(harness)[0]).toEqual(['Dates', ['Sep 8, 2027']]);
    expect(host(harness).querySelectorAll('main dl > div:first-child time')).toHaveLength(1);
    emit(
      seasonQueryResults({
        season: { ...SUMMER_2027, startDate: '2027-12-01', endDate: '2028-02-20' },
      }),
    );
    await settle(harness);
    expect(details(harness)[0]).toEqual(['Dates', ['Dec 1, 2027 – Feb 20, 2028']]);
  });

  it('updates in place when the season’s dates and roster size change on the server', async () => {
    const h1 = host(harness).querySelector('main h1');
    emit(
      seasonQueryResults({
        season: {
          ...SUMMER_2027,
          startDate: '2027-06-13',
          endDate: '2027-09-05',
          minimumRosterSize: 6,
        },
      }),
    );
    await settle(harness);
    expect(details(harness)[0]).toEqual(['Dates', ['Jun 13 – Sep 5, 2027']]);
    expect(details(harness)[1][1][1]).toBe('From the league · teams need at least 6 players');
    expect(metaContent('og:description')).toBe(
      'Jun 13 – Sep 5, 2027. 4v4, teams need at least 6 players.',
    );
    expect(host(harness).querySelector('main h1')).toBe(h1);
  });
});

describe('PublicSeasonPage registration card', () => {
  const FALL_2027 = {
    name: 'Fall 2027',
    slug: 'fall-2027',
    startDate: '2027-09-12',
    registrationDeadline: '2027-09-05',
  };
  const withUpcoming = (upcoming: (typeof FALL_2027)[]) =>
    seasonQueryResults({
      season: {
        ...SUMMER_2027,
        league: {
          ...SUMMER_2027.league,
          upcomingSeasons: [...(SUMMER_2027.league.upcomingSeasons ?? []), ...upcoming],
        },
      },
    });

  it.each([
    ['2027-05-01', 'Registration open', 'secondary'],
    ['2027-05-30', 'Registration closed', 'muted'],
    ['2027-07-01', 'In progress', 'muted'],
    ['2027-09-15', 'Ended', 'muted'],
  ] as const)('on %s the badge beside the heading reads %s', async (date, label, variant) => {
    vi.setSystemTime(at(date));
    const harness = await open();
    emit();
    await settle(harness);
    const row = host(harness).querySelector('main h1')?.previousElementSibling;
    expect([...(row?.children ?? [])].map(text)).toEqual(['Beach volleyball', label]);
    expect(text(row?.querySelector('[data-testid="season-phase"]'))).toBe(label);
    expectBadge(row?.querySelector('[data-testid="season-phase"]'), variant, 'fit');
  });

  it('shows no phase badge for a saved copy made before the deadline was stored', async () => {
    const harness = await open();
    emit(seasonQueryResults({ season: without(SUMMER_2027, 'registrationDeadline') }));
    await settle(harness);
    expect(host(harness).querySelector('[data-testid="season-phase"]')).toBeNull();
  });

  it('shows the closed card with a link to the league’s open season', async () => {
    vi.setSystemTime(at('2027-07-01'));
    const harness = await open();
    emit(withUpcoming([FALL_2027]));
    await settle(harness);
    const closed = card(harness);
    expect(spaced(closed)).toContain('Registration closed');
    expect(spaced(closed)).toContain('Registration closed on May 23, 2027');
    expect(spaced(closed)).toContain(
      'This season is underway. Registration is open for Fall 2027.',
    );
    const link = closed?.querySelector('a');
    expect(text(link)).toBe('See Fall 2027');
    expect(link?.getAttribute('href')).toBe(`${LEAGUE_PATH}/seasons/fall-2027`);
    expect(host(harness).querySelector('section[aria-labelledby="how-heading"]')).toBeNull();
    expect(spaced(closed)).not.toContain('Captains register a team');
  });

  it('shows the full card with Join the waitlist and the free-agent link, and a Full badge, while registration is open', async () => {
    vi.setSystemTime(at('2027-05-01'));
    const harness = await open();
    emit(seasonQueryResults({ season: { ...SUMMER_2027, isFull: true, maxTeams: 2 } }));
    await settle(harness);
    const full = card(harness);
    expect(spaced(full)).toContain('This season is full');
    expect(spaced(full)).toContain(
      'Join the waitlist and an organizer offers you a place if one opens. Registration closes May 23, 2027.',
    );
    const links = [...(full?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
      [
        'Join the waitlist',
        '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/team',
      ],
      [
        'Register as a free agent',
        '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/free-agent',
      ],
    ]);
    const phase = host(harness).querySelector('[data-testid="season-phase"]');
    expect(text(phase)).toBe('Full');
    expectBadge(phase, 'outline', 'fit');
  });

  it('shows the closed card, not the full one, once a full season’s registration closes', async () => {
    vi.setSystemTime(at('2027-05-30'));
    const harness = await open();
    emit(seasonQueryResults({ season: { ...SUMMER_2027, isFull: true, maxTeams: 2 } }));
    await settle(harness);
    expect(spaced(card(harness))).toContain('Registration closed on May 23, 2027');
    expect(spaced(card(harness))).not.toContain('This season is full');
  });

  it('shows the closed card with no link when the league has no other open season', async () => {
    vi.setSystemTime(at('2027-07-01'));
    const harness = await open();
    emit();
    await settle(harness);
    expect(spaced(card(harness))).toContain('Registration closed');
    expect(card(harness)?.querySelector('a')).toBeNull();
    expect(spaced(card(harness))).not.toContain('Registration is open for');
    expect(spaced(card(harness))).not.toContain('Register a team');
  });

  it('shows the open card, then the closed card once the deadline passes, with no new result', async () => {
    vi.setSystemTime(at('2027-05-23'));
    const harness = await open();
    emit(withUpcoming([FALL_2027]));
    await settle(harness);
    expect(spaced(card(harness))).toContain('Registration open');
    expect(host(harness).querySelector('section[aria-labelledby="how-heading"]')).not.toBeNull();

    // From 06:00 on the deadline at UTC-12 to the next change of date, 12:00 UTC the next day.
    vi.advanceTimersByTime(18 * HOUR);
    await settle(harness);

    expect(spaced(card(harness))).toContain('Registration closed');
    expect(spaced(card(harness))).toContain('Registration is open for Fall 2027.');
    expect(host(harness).querySelector('section[aria-labelledby="how-heading"]')).toBeNull();
  });

  it('shows no card and no deadline for a saved copy made before the deadline was stored', async () => {
    const saved = without(SUMMER_2027, 'registrationDeadline');
    const harness = await open();
    emit(seasonQueryResults({ season: saved }));
    await settle(harness);
    expect(card(harness)).toBeNull();
    expect(details(harness).map(([term]) => term)).toEqual([
      'Dates',
      'Division',
      'Price',
      'Location',
    ]);
  });
});

describe('PublicSeasonPage not found and failures', () => {
  it.each([
    ['a null season (a draft, or an unknown organization, league, or season)', { season: null }],
  ])('shows the not-found view in the public layout for %s', async (_label, options) => {
    const harness = await open();
    emit(seasonQueryResults(options));
    await settle(harness);
    expect(host(harness).querySelector('app-not-found-view')).not.toBeNull();
    expect(text(host(harness).querySelector('main h1'))).toBe('Page not found');
    expect(host(harness).querySelector('main nav')).toBeNull();
    expect(head().querySelector('link[rel="canonical"], meta[property^="og:"]')).toBeNull();
  });

  it.each([SEASON, TEAMS])('shows the server-error view when %s fails', async (failing) => {
    const harness = await open(`${PATH}?x=1`);
    for (const [name, value] of Object.entries(seasonQueryResults())) {
      if (name === failing) subscription(name).fail(new Error('connect ECONNREFUSED internal-db'));
      else subscription(name).emit(value);
    }
    await settle(harness);
    expect(host(harness).querySelector('app-server-error-view')).not.toBeNull();
    expect(host(harness).querySelector('main a')?.getAttribute('href')).toBe(PATH);
    expect(host(harness).textContent).not.toContain('internal-db');
    expect(host(harness).querySelector('main nav')).toBeNull();
  });
});

const panel = (harness: RouterTestingHarness) => host(harness).querySelector('main section#teams');
const teamNames = (harness: RouterTestingHarness) =>
  [...(panel(harness)?.querySelectorAll(':scope > ul > li > span') ?? [])].map(text);

describe('PublicSeasonPage teams', () => {
  it.each([
    ['?page=2', 2],
    ['?page=0', 1],
    ['?page=abc', 1],
    ['?page=2&page=3', 1],
  ])('%s asks for teams page %s', async (query, page) => {
    await open(`${PATH}${query}`);
    expect(subscription(TEAMS).args).toEqual({
      orgSlug: 'gulf-coast-sport-social',
      leagueSlug: 'sunday-reverse-coed-4s',
      seasonSlug: 'summer-2027',
      page,
    });
  });

  it('keeps the loading view until both the season and its teams arrive, then shows the panel', async () => {
    const harness = await open();
    subscription(SEASON).emit(SUMMER_2027);
    await settle(harness);
    expect(host(harness).querySelector('main h1')).toBeNull();
    expect(host(harness).querySelector('app-public-season-skeleton')).not.toBeNull();
    subscription(TEAMS).emit(teamsPage(1));
    await settle(harness);
    expect(text(host(harness).querySelector('main h1'))).toBe(
      'Sunday Reverse Coed 4s · Summer 2027',
    );
    expect(teamNames(harness)).toEqual(TEAM_NAMES.slice(0, 5));
  });

  it('draws the teams panel as a bare helm card on its section', async () => {
    const harness = await open();
    emit(seasonQueryResults({ teams: teamsPage(1, TEAM_NAMES.slice(0, 2)) }));
    await settle(harness);
    expectBareCard(panel(harness), 'scroll-mt-20 overflow-hidden');
  });

  it('falls back to the error view when the teams never answer', async () => {
    const harness = await open();
    subscription(SEASON).emit(SUMMER_2027);
    vi.advanceTimersByTime(PAGE_LOAD_WAIT_MS);
    await settle(harness);
    expect(host(harness).querySelector('app-server-error-view')).not.toBeNull();
    expect(host(harness).querySelector('main h1')?.textContent).not.toContain('Summer 2027');
  });

  it('updates the names and the total in place when a team registers', async () => {
    const harness = await open();
    emit(seasonQueryResults({ teams: teamsPage(1, TEAM_NAMES.slice(0, 2)) }));
    await settle(harness);
    const shown = panel(harness);
    expect(text(shown?.querySelector(':scope > p'))).toBe('2 teams');

    subscription(TEAMS).emit(teamsPage(1, ['Aardvarks', ...TEAM_NAMES.slice(0, 2)]));
    await settle(harness);
    expect(panel(harness)).toBe(shown);
    expect(teamNames(harness)).toEqual(['Aardvarks', ...TEAM_NAMES.slice(0, 2)]);
    expect(text(panel(harness)?.querySelector(':scope > p'))).toBe('3 teams');

    subscription(TEAMS).emit(teamsPage(1, ['Aardvarks', ...TEAM_NAMES]));
    await settle(harness);
    expect(text(panel(harness)?.querySelector('nav p'))).toBe('1–5 of 8 teams');
  });

  it('shows the empty state before any team registers, then the first team in place', async () => {
    const harness = await open();
    emit(seasonQueryResults({ teams: NO_TEAMS }));
    await settle(harness);
    expect(spaced(panel(harness))).toBe('Teams No teams yet Teams appear here once they register.');
    subscription(TEAMS).emit(teamsPage(1, ['Block Party']));
    await settle(harness);
    expect(teamNames(harness)).toEqual(['Block Party']);
    expect(text(panel(harness)?.querySelector(':scope > p'))).toBe('1 team');
  });

  it('Next keeps page 1 shown and busy until page 2 arrives, then focuses the Teams heading and sets the canonical', async () => {
    const harness = await open();
    emit();
    await settle(harness);
    const next = [...(panel(harness)?.querySelectorAll('nav a') ?? [])].find((a) =>
      text(a).startsWith('Next'),
    ) as HTMLAnchorElement;
    next.click();
    await settle(harness);
    expect(teamNames(harness)).toEqual(TEAM_NAMES.slice(0, 5));
    expect(panel(harness)?.querySelector('ul')?.getAttribute('aria-busy')).toBe('true');

    const page2 = client.activeSubscriptions.filter((s) => s.name === TEAMS).at(-1)!;
    expect(page2.args).toMatchObject({ page: 2 });
    page2.emit(teamsPage(2));
    await settle(harness);
    expect(teamNames(harness)).toEqual(TEAM_NAMES.slice(5));
    expect(panel(harness)?.querySelector('ul')?.getAttribute('aria-busy')).toBeNull();
    expect(TestBed.inject(DOCUMENT).activeElement?.id).toBe('teams-heading');
    expect(canonical()).toMatch(/\/seasons\/summer-2027\?page=2$/);
  });
});

describe('PublicSeasonPage schedule', () => {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  let scrolled: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    // jsdom has no scrollIntoView.
    scrolled = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scrolled;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  const section = (harness: RouterTestingHarness) =>
    host(harness).querySelector<HTMLElement>('main section#schedule')!;
  const footerHidden = (harness: RouterTestingHarness) =>
    host(harness).querySelector('[data-page-loading]') !== null;

  async function openWithoutSchedule(url = PATH): Promise<RouterTestingHarness> {
    const harness = await open(url);
    for (const name of [SEASON, TEAMS, STANDINGS_QUERY]) {
      subscription(name).emit(seasonQueryResults()[name]);
    }
    await settle(harness);
    return harness;
  }

  async function answerSchedule(harness: RouterTestingHarness, games: unknown): Promise<void> {
    subscription(SCHEDULE_QUERY).emit(games);
    await settle(harness);
  }

  it('lists the published games by date, each with its time, teams, and location, after the teams', async () => {
    const harness = await open();
    emit();
    await settle(harness);
    const days = [...section(harness).querySelectorAll('h3')].map((heading) => ({
      day: text(heading),
      date: heading.querySelector('time')?.getAttribute('datetime'),
      games: [...heading.nextElementSibling!.querySelectorAll('li')].map((game) => [
        text(game.querySelector('time')),
        ...[...game.querySelectorAll('p')].map(text),
      ]),
    }));
    expect(days).toEqual([
      {
        day: 'Sun, Jun 6, 2027',
        date: '2027-06-06',
        games: [
          ['6:00 PM', 'Dig Deep v Net Gains', 'North Beach Sand Courts'],
          ['7:00 PM', 'Block Party v Spike Lee', 'North Beach Sand Courts'],
        ],
      },
      {
        day: 'Sun, Jun 13, 2027',
        date: '2027-06-13',
        games: [['6:00 PM', 'Spike Lee v Dig Deep', 'North Beach Sand Courts']],
      },
    ]);
    const teams = host(harness).querySelector('main section#teams')!;
    expect(
      teams.compareDocumentPosition(section(harness)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows each result in words under the teams, and nothing for a game without one', async () => {
    const harness = await open();
    emit(seasonQueryResults({ schedule: PLAYED_SCHEDULE }));
    await settle(harness);
    const results = [...section(harness).querySelectorAll('li')].map((game) => {
      const result = game.querySelector('[data-slot="game-result"]');
      return result && text(result);
    });
    expect(results).toEqual(PLAYED_RESULTS);
    expect(text(section(harness))).not.toContain('21–0');
  });

  it('says a schedule with no game has not been published yet', async () => {
    const harness = await open();
    emit(seasonQueryResults({ schedule: [] }));
    await settle(harness);
    expect(text(section(harness))).toContain("The schedule hasn't been published yet.");
  });

  it('shows the page with a skeleton in the section, and no footer, until the schedule answers', async () => {
    const harness = await openWithoutSchedule();
    expect(text(host(harness).querySelector('main h1'))).toBe(
      'Sunday Reverse Coed 4s · Summer 2027',
    );
    expect(section(harness).querySelector('[data-testid="schedule-skeleton"]')).not.toBeNull();
    const status = section(harness).querySelector('[role="status"]');
    expect(text(status)).toBe('Loading the schedule.');
    expect(status?.classList).toContain('sr-only');
    expect(footerHidden(harness)).toBe(true);

    await answerSchedule(harness, []);
    expect(section(harness).querySelector('[data-testid="schedule-skeleton"]')).toBeNull();
    expect(footerHidden(harness)).toBe(false);
  });

  it.each([
    [
      'its query fails',
      () => {
        subscription(SCHEDULE_QUERY).fail(new Error('Server Error'));
      },
    ],
    [
      'it does not answer in time',
      () => {
        vi.advanceTimersByTime(PAGE_LOAD_WAIT_MS);
      },
    ],
  ])('keeps the page and says the schedule did not load when %s', async (_label, fail) => {
    const harness = await openWithoutSchedule();
    fail();
    await settle(harness);
    const alert = section(harness).querySelector('[role="alert"]')!;
    expect(text(alert)).toContain("Couldn't load the schedule.");
    expect(text(alert.querySelector('a'))).toBe('Try again');
    expect(alert.querySelector('a')?.getAttribute('href')).toBe(PATH);
    expect(host(harness).querySelector('main section#teams')).not.toBeNull();
    expect(footerHidden(harness)).toBe(false);

    alert.querySelector('a')!.focus();
    await answerSchedule(harness, []);
    expect(text(section(harness))).toContain("The schedule hasn't been published yet.");
    expect(document.activeElement).toBe(section(harness));
  });

  it('opened at #schedule, scrolls to the section and focuses it once the schedule answers, and not again', async () => {
    const harness = await openWithoutSchedule(`${PATH}#schedule`);
    expect(scrolled).not.toHaveBeenCalled();
    await answerSchedule(harness, []);
    expect(scrolled.mock.contexts).toEqual([section(harness)]);
    expect(document.activeElement).toBe(section(harness));

    scrolled.mockClear();
    await answerSchedule(harness, seasonQueryResults()[SCHEDULE_QUERY]);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('opened at #schedule, lands on the section when the schedule fails', async () => {
    const harness = await openWithoutSchedule(`${PATH}#schedule`);
    subscription(SCHEDULE_QUERY).fail(new Error('Server Error'));
    await settle(harness);
    expect(document.activeElement).toBe(section(harness));
  });

  it('opened with no fragment, leaves the scroll and focus alone', async () => {
    const harness = await openWithoutSchedule();
    await answerSchedule(harness, []);
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe('PublicSeasonPage standings', () => {
  const section = (harness: RouterTestingHarness) =>
    host(harness).querySelector<HTMLElement>('main section#standings');
  const footerHidden = (harness: RouterTestingHarness) =>
    host(harness).querySelector('[data-page-loading]') !== null;

  async function openWithoutStandings(): Promise<RouterTestingHarness> {
    const harness = await open();
    for (const name of [SEASON, TEAMS, SCHEDULE_QUERY]) {
      subscription(name).emit(seasonQueryResults()[name]);
    }
    await settle(harness);
    return harness;
  }

  async function answer(harness: RouterTestingHarness, standings: unknown): Promise<void> {
    subscription(STANDINGS_QUERY).emit(standings);
    await settle(harness);
  }

  async function openWith(standings: unknown): Promise<RouterTestingHarness> {
    const harness = await openWithoutStandings();
    await answer(harness, standings);
    return harness;
  }

  it('shows the table, captioned Standings, after the schedule', async () => {
    const harness = await openWith(STANDINGS);
    expect(text(section(harness)!.querySelector('h2'))).toBe('Standings');
    expect(text(section(harness)!.querySelector('caption'))).toBe('Standings');
    expect(
      [...section(harness)!.querySelectorAll('tbody tr')].map((row) =>
        [...row.children].map(text).join(' '),
      ),
    ).toEqual([
      '1 Dig Deep 1 1 0 100% +4',
      '2 Block Party 0 0 0 0% 0',
      '2 Spike Lee 0 0 0 0% 0',
      '4 Net Gains 1 0 1 0% -4',
    ]);
    expect(text(section(harness))).toContain(
      'P played, W won, L lost, Win % win percentage, +/- point differential.',
    );
    expect(text(section(harness))).toContain(
      'Teams still level share a place and are listed by name.',
    );
    const schedule = host(harness).querySelector('main section#schedule')!;
    expect(
      schedule.compareDocumentPosition(section(harness)!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('says when standings appear while no game has a result', async () => {
    const harness = await openWith({ ...STANDINGS, hasResult: false });
    expect(text(section(harness))).toContain('Standings appear after the first result.');
    expect(section(harness)!.querySelector('table')).toBeNull();
  });

  it.each([
    ['there is no published game', NO_STANDINGS],
    ['the query answers null', null],
  ])('shows no section when %s', async (_label, standings) => {
    const harness = await openWith(standings);
    expect(section(harness)).toBeNull();
    expect(text(host(harness).querySelector('main'))).not.toContain('Standings');
  });

  it('shows a skeleton of the table, and no footer, until the standings answer', async () => {
    const harness = await openWithoutStandings();
    expect(section(harness)!.querySelector('[data-testid="standings-skeleton"]')).not.toBeNull();
    const status = section(harness)!.querySelector('[role="status"]');
    expect(text(status)).toBe('Loading the standings.');
    expect(status?.classList).toContain('sr-only');
    expect(footerHidden(harness)).toBe(true);

    await answer(harness, STANDINGS);
    expect(section(harness)!.querySelector('[data-testid="standings-skeleton"]')).toBeNull();
    expect(footerHidden(harness)).toBe(false);
  });

  it.each([
    [
      'its query fails',
      () => {
        subscription(STANDINGS_QUERY).fail(new Error('Server Error'));
      },
    ],
    [
      'it does not answer in time',
      () => {
        vi.advanceTimersByTime(PAGE_LOAD_WAIT_MS);
      },
    ],
  ])('keeps the page and says the standings did not load when %s', async (_label, fail) => {
    const harness = await openWithoutStandings();
    fail();
    await settle(harness);
    const alert = section(harness)!.querySelector('[role="alert"]')!;
    expect(text(alert)).toContain("Couldn't load the standings.");
    expect(text(alert.querySelector('a'))).toBe('Try again');
    expect(alert.querySelector('a')?.getAttribute('href')).toBe(PATH);
    expect(host(harness).querySelector('main section#teams')).not.toBeNull();
    expect(host(harness).querySelector('main section#schedule')).not.toBeNull();
    expect(footerHidden(harness)).toBe(false);

    alert.querySelector('a')!.focus();
    await answer(harness, STANDINGS);
    expect(document.activeElement).toBe(section(harness));
  });
});
