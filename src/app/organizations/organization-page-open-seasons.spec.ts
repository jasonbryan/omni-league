import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../core/auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import {
  FakeConvexClient,
  type FakeSubscription,
} from '../core/data/convex/testing/fake-convex-client';
import { PlainTestPage } from '../shell/testing/test-pages';
import { OrganizationPage } from './organization-page';
import type { PublicOpenSeasonRows, PublicOrganizationPage } from './organization-path';
import { BUTTON_BASE, BUTTON_SIZE_LARGE } from '../ui/button/button-classes';
import { SKELETON_CLASSES } from '../ui/skeleton/hlm-skeleton';
import { expectBadge } from '../ui/testing/badge';
import { expectBareCard } from '../ui/testing/card';
import { radiusClasses } from '../ui/testing/radius-classes';
import { routerLinkState } from '../ui/testing/router-link-state';
import { GULF_COAST, queryResults, sportQueryResults } from './testing/pages';

const OPEN_SEASONS = 'seasons:listOpenForOrganization';
const ORG = '/organizations/gulf-coast-sport-social';
const HOUR = 60 * 60 * 1000;

// 18:00 UTC is 06:00 on that date at UTC-12.
const at = (date: string) => Date.parse(`${date}T18:00:00Z`);

let client: FakeConvexClient;

async function open(url = ORG): Promise<RouterTestingHarness> {
  client = new FakeConvexClient();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'organizations/:orgSlug', component: OrganizationPage },
        { path: 'organizations/:orgSlug/sports/:sport', component: OrganizationPage },
        { path: '**', component: PlainTestPage },
      ]),
      { provide: CONVEX_CLIENT, useValue: client },
      provideFakeAuthClient(new FakeAuthClient()),
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  await settle(harness);
  return harness;
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await harness.fixture.whenStable();
  }
}

function subscription(name: string): FakeSubscription {
  const active = client.activeSubscriptions.filter((s) => s.name === name);
  expect(active, name).toHaveLength(1);
  return active[0];
}

async function emit(
  harness: RouterTestingHarness,
  results: Record<string, unknown>,
): Promise<void> {
  for (const [name, value] of Object.entries(results)) subscription(name).emit(value);
  await settle(harness);
}

const host = (harness: RouterTestingHarness) => harness.fixture.nativeElement as HTMLElement;
const text = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const section = (harness: RouterTestingHarness) =>
  host(harness).querySelector('#registration-open');
const heroLink = (harness: RouterTestingHarness) =>
  host(harness).querySelector<HTMLAnchorElement>('main a[href$="#registration-open"]');
const heroPlaceholder = (harness: RouterTestingHarness) =>
  host(harness).querySelector<HTMLElement>('[data-hero-actions] > span[aria-hidden="true"]');
const heroManage = (harness: RouterTestingHarness) =>
  [...host(harness).querySelectorAll('[data-hero-actions] > a')].filter(
    (link) => text(link) === 'Manage',
  );
const rowStatus = (harness: RouterTestingHarness, n: number) =>
  [...(host(harness).querySelector(`#league-${n} [data-row-status]`)?.children ?? [])].map(text);
const COED_7V7 = {
  name: 'Coed 7v7 Rec',
  slug: 'coed-7v7-rec',
  sportName: 'Soccer',
  divisionLabel: 'Coed · 7v7 · Rec',
  locationNames: ['Bayside Athletic Complex'],
};
const SUNDAY_4S = {
  name: 'Sunday Reverse Coed 4s',
  slug: 'sunday-reverse-coed-4s',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 4v4 · BB',
  locationNames: ['North Beach Sand Courts'],
};

const SUMMER_7V7 = {
  name: 'Summer 2027',
  slug: 'summer-2027',
  startDate: '2027-06-02',
  endDate: '2027-08-25',
  registrationDeadline: '2027-05-19',
};
const SUMMER_4S = {
  name: 'Summer 2027',
  slug: 'summer-2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
};

const FREE = { teamPriceCents: 0, playerPriceCents: 0, feeShownToPayer: false };
const TEAM_PRICED = { ...FREE, teamPriceCents: 40000 };

// The query returns the latest deadline first; the page reorders them.
const OPEN: PublicOpenSeasonRows = [
  { ...SUMMER_4S, minimumRosterSize: 4, ...FREE, league: SUNDAY_4S },
  { ...SUMMER_7V7, minimumRosterSize: 7, ...TEAM_PRICED, league: COED_7V7 },
  {
    name: 'Spring 2027',
    slug: 'spring-2027',
    startDate: '2027-04-04',
    endDate: '2027-05-30',
    registrationDeadline: '2027-03-01',
    minimumRosterSize: 4,
    league: { ...SUNDAY_4S, locationNames: [] },
  },
];

function withSeasons(open: PublicOpenSeasonRows): PublicOrganizationPage {
  const leagues = structuredClone(GULF_COAST.leagues);
  leagues[0].seasons = [SUMMER_7V7];
  leagues[2].seasons = [
    SUMMER_4S,
    {
      name: 'Fall 2026',
      slug: 'fall-2026',
      startDate: '2026-09-01',
      endDate: '2026-12-01',
      registrationDeadline: '2026-08-15',
    },
  ];
  leagues[3].seasons = [
    {
      name: 'Spring 2027',
      slug: 'spring-2027',
      startDate: '2027-03-01',
      endDate: '2027-05-30',
      registrationDeadline: '2027-02-15',
    },
  ];
  leagues[4].seasons = [
    {
      name: 'Summer 2027',
      slug: 'summer-2027',
      startDate: '2027-06-02',
      endDate: '2027-08-25',
      registrationDeadline: '2027-03-20',
    },
  ];
  return { ...GULF_COAST, leagues, openSeasons: open };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(at('2027-04-01'));
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the Registration open section', () => {
  describe('with open seasons', () => {
    let harness: RouterTestingHarness;
    beforeEach(async () => {
      harness = await open();
      await emit(harness, queryResults(withSeasons(OPEN.slice(0, 2))));
    });

    it('sits above Leagues, with its heading and the line about teams and free agents', () => {
      const sections = [...host(harness).querySelectorAll('main section')].map((el) => el.id);
      expect(sections.slice(0, 3)).toEqual(['registration-open', 'leagues', 'locations']);
      expect(text(section(harness)?.querySelector('h2'))).toBe('Registration open');
      expect(text(section(harness)?.querySelector('h2')?.nextElementSibling)).toBe(
        'Register a team, or register as a free agent and an organizer places you on one.',
      );
    });

    it('shows one card per open season, the soonest deadline first', () => {
      const cards = [...(section(harness)?.querySelectorAll(':scope > ul > li') ?? [])];
      expect(cards.map((card) => text(card.querySelector('h3')))).toEqual([
        'Coed 7v7 Rec',
        'Sunday Reverse Coed 4s',
      ]);
    });

    it('draws each card as a bare helm card on its list item', () => {
      const cards = [...(section(harness)?.querySelectorAll(':scope > ul > li') ?? [])];
      expect(cards).toHaveLength(2);
      for (const card of cards) expectBareCard(card, 'flex flex-col p-5');
    });

    it('shows the sport, league, season, dates, division and team size, price, locations, and deadline', () => {
      const card = section(harness)?.querySelector(':scope > ul > li');
      expect(text(card?.querySelector('[data-slot="badge"]'))).toBe('Soccer');
      expect(text(card?.querySelector('h3'))).toBe('Coed 7v7 Rec');
      expect(text(card?.querySelector('h3 + p'))).toBe('Summer 2027');
      expect([...(card?.querySelectorAll('ul li') ?? [])].map(text)).toEqual([
        'Jun 2 – Aug 25, 2027',
        'Coed · 7v7 · Rec, teams of at least 7',
        'Team $400.00',
        'Bayside Athletic Complex',
      ]);
      expect(text(card?.querySelector('p.text-sm.text-muted-foreground:not(h3 + p)'))).toBe(
        'Closes May 19',
      );
    });

    it('links the title to the season page and a Register button to its registration card, named for the league and season', () => {
      const card = section(harness)?.querySelector(':scope > ul > li');
      const href =
        '/organizations/gulf-coast-sport-social/leagues/coed-7v7-rec/seasons/summer-2027';
      const links = [...(card?.querySelectorAll('a') ?? [])];
      expect(links.map((a) => a.getAttribute('href'))).toEqual([href, `${href}#registration`]);
      expect(text(links[1])).toBe('Register for Coed 7v7 Rec, Summer 2027');
      expect(links[1].getAttribute('data-slot')).toBe('button');
    });

    describe('the links to a season page', () => {
      const SEVEN_V_SEVEN_NAMES = {
        organization: { slug: 'gulf-coast-sport-social', name: 'Gulf Coast Sport & Social' },
        league: { slug: 'coed-7v7-rec', name: 'Coed 7v7 Rec', sportName: 'Soccer' },
        season: {
          slug: 'summer-2027',
          name: 'Summer 2027',
          registration: { deadline: '2027-05-19', startDate: '2027-06-02', isFull: false },
        },
      };
      const stateOf = (anchor: Element | null | undefined) =>
        routerLinkState(harness.fixture, anchor);

      it('gives the open season card’s title the organization, league, and season names as navigation state', () => {
        const title = section(harness)?.querySelector(':scope > ul > li h3 a');

        expect(stateOf(title)).toEqual(SEVEN_V_SEVEN_NAMES);
      });

      it('gives the open season card’s Register button the same names', () => {
        const register = section(harness)?.querySelector(':scope > ul > li a[data-slot="button"]');

        expect(stateOf(register)).toEqual(SEVEN_V_SEVEN_NAMES);
      });

      it('gives the league row’s Register link the names of its open season', () => {
        const register = host(harness).querySelector('#league-1 a[href$="#registration"]');

        expect(stateOf(register)).toEqual(SEVEN_V_SEVEN_NAMES);
      });
    });

    it('leaves out a season whose deadline has passed', () => {
      expect(text(section(harness))).not.toContain('Spring 2027');
    });

    it('puts Register for a season in the hero, jumping to the section', () => {
      const link = heroLink(harness);
      expect(text(link)).toBe('Register for a season');
      expect(link?.getAttribute('href')).toBe(`${ORG}#registration-open`);
      expect(link?.closest('main > :first-child')).not.toBeNull();
      expect(link?.className).toContain('h-11');
    });
  });

  describe('the price line of a card', () => {
    const lines = (card: Element | undefined) =>
      [...(card?.querySelectorAll('ul li') ?? [])].map(text);
    const cards = (harness: RouterTestingHarness) => [
      ...(section(harness)?.querySelectorAll(':scope > ul > li') ?? []),
    ];

    async function openCards(page: PublicOrganizationPage): Promise<Element[]> {
      const harness = await open();
      await emit(harness, queryResults(page));
      return cards(harness);
    }

    it('reads both prices, with the platform fee when the payer pays it', async () => {
      const both = { ...OPEN[1], playerPriceCents: 6000, feeShownToPayer: true };
      const [card] = await openCards(withSeasons([both]));
      expect(lines(card)[2]).toBe('Team $400.00 · Player $60.00 plus a platform fee');
    });

    it('reads Free for a season with no price', async () => {
      const [card] = await openCards(withSeasons([OPEN[0]]));
      expect(lines(card)[2]).toBe('Free');
    });

    it('stays on a full season, whose waitlist is open', async () => {
      const [card] = await openCards(withSeasons([{ ...OPEN[1], isFull: true }]));
      expect(text(card)).toContain('Waitlist open');
      expect(lines(card)[2]).toBe('Team $400.00');
    });

    it('is left out for a copy saved before seasons had prices, beside one that has it', async () => {
      const saved = { ...SUMMER_4S, minimumRosterSize: 4, league: SUNDAY_4S };
      const [priced, old] = await openCards(withSeasons([saved, OPEN[1]]));
      expect(lines(priced)).toContain('Team $400.00');
      expect(lines(old)).toEqual([
        'Jun 6 – Aug 29, 2027',
        'Coed · 4v4 · BB, teams of at least 4',
        'North Beach Sand Courts',
      ]);
    });

    it('is on a season’s and a tournament’s card, not on a camp session’s', async () => {
      const [season, tournament, camp] = await openCards({
        ...withSeasons([OPEN[1]]),
        openTournaments: [
          {
            name: 'Gulf Coast Beach Open',
            slug: 'gulf-coast-beach-open',
            sportName: 'Beach volleyball',
            divisionLabel: 'Coed · 2v2 · Open',
            locationNames: ['North Beach Sand Courts'],
            startDate: '2027-06-12',
            endDate: '2027-06-13',
            registrationDeadline: '2027-06-05',
            minimumRosterSize: 2,
            teamPriceCents: 8000,
            playerPriceCents: 4000,
          },
        ],
        openCamps: [
          {
            name: 'Junior Beach Camp',
            slug: 'junior-beach-camp',
            sportName: 'Beach volleyball',
            minimumAge: 9,
            maximumAge: 14,
            locationNames: ['North Beach Sand Courts'],
            sessionName: 'Week 1',
            startDate: '2027-07-05',
            endDate: '2027-07-09',
            registrationDeadline: '2027-07-01',
            placesLeft: 15,
          },
        ],
      });
      expect(lines(season)).toContain('Team $400.00');
      expect(lines(tournament)).toEqual([
        'Jun 12 – Jun 13, 2027',
        'Coed · 2v2 · Open, teams of at least 2',
        'Team $80.00 · Player $40.00',
        'North Beach Sand Courts',
      ]);
      expect(lines(camp)).toEqual([
        'Jul 5 – Jul 9, 2027',
        'Ages 9 to 14, 15 places left',
        'North Beach Sand Courts',
      ]);
    });
  });

  describe("each league row's next season", () => {
    it('reads Registration open, Registration closed, In progress, or No upcoming season', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(OPEN.slice(0, 2))));
      expect(rowStatus(harness, 1)).toEqual([
        'Registration open',
        'Summer 2027 · closes May 19',
        'Register for Coed 7v7 Rec, Summer 2027',
      ]);
      expect(rowStatus(harness, 2)).toEqual(['No upcoming season']);
      expect(rowStatus(harness, 3)).toEqual([
        'Registration open',
        'Summer 2027 · closes May 23',
        'Register for Sunday Reverse Coed 4s, Summer 2027',
      ]);
      expect(rowStatus(harness, 4)).toEqual(['In progress', 'Spring 2027']);
      expect(rowStatus(harness, 5)).toEqual(['Registration closed', 'Summer 2027']);
    });

    it('marks the badge apart from the line of text', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(OPEN.slice(0, 2))));
      const badges = [...host(harness).querySelectorAll('#leagues [data-slot="badge"]')];
      expect(badges.map(text)).toEqual([
        'Registration open',
        'Registration open',
        'In progress',
        'Registration closed',
      ]);
      expectBadge(badges[0], 'secondary', 'fit');
      expectBadge(badges[1], 'secondary', 'fit');
      expectBadge(badges[2], 'muted', 'fit');
      expectBadge(badges[3], 'muted', 'fit');
    });

    it('leads with the season open for registration when another is in progress, and links to its registration card', async () => {
      const page = withSeasons([]);
      page.leagues[2].seasons = [
        {
          name: 'Spring 2027',
          slug: 'spring-2027',
          startDate: '2027-03-01',
          endDate: '2027-05-30',
          registrationDeadline: '2027-02-15',
        },
        SUMMER_4S,
      ];
      const harness = await open();
      await emit(harness, queryResults(page));
      expect(rowStatus(harness, 3).slice(0, 2)).toEqual([
        'Registration open',
        'Summer 2027 · closes May 23',
      ]);
      const register = host(harness).querySelector<HTMLAnchorElement>(
        '#league-3 a[href$="#registration"]',
      );
      expect(register?.getAttribute('href')).toBe(
        '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027#registration',
      );
      expect(text(register)).toBe('Register for Sunday Reverse Coed 4s, Summer 2027');
      expect(register?.className).toContain('pointer-coarse:min-h-11');
    });

    it('shows the open season that starts first when two share a deadline', async () => {
      const page = withSeasons([]);
      page.leagues[2].seasons = [
        { ...SUMMER_4S, name: 'Later', slug: 'a-later', startDate: '2027-07-01' },
        { ...SUMMER_4S, name: 'Earlier', slug: 'b-earlier', startDate: '2027-06-06' },
      ];
      const harness = await open();
      await emit(harness, queryResults(page));
      expect(rowStatus(harness, 3)[1]).toBe('Earlier · closes May 23');
      expect(
        host(harness).querySelector('#league-3 a[href$="#registration"]')?.getAttribute('href'),
      ).toContain('/seasons/b-earlier#');
    });

    it('has no Register link on a row whose season is not open', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons([])));
      expect(host(harness).querySelector('#league-4 a[href$="#registration"]')).toBeNull();
      expect(host(harness).querySelector('#league-5 a[href$="#registration"]')).toBeNull();
    });

    it('says nothing for a league row with no seasons field (a copy saved earlier)', async () => {
      const page = withSeasons([]);
      delete page.leagues[0].seasons;
      const harness = await open();
      await emit(harness, queryResults(page));
      expect(text(host(harness).querySelector('#league-1'))).not.toContain('No upcoming season');
      expect(host(harness).querySelector('#league-1 [data-slot="badge"]')).toBeNull();
    });
  });

  describe('with a full season whose registration is open', () => {
    const FULL_7V7 = { ...SUMMER_7V7, isFull: true };
    const FULL_7V7_CARD = { ...FULL_7V7, minimumRosterSize: 7, league: COED_7V7 };
    const FALL_7V7 = {
      name: 'Fall 2027',
      slug: 'fall-2027',
      startDate: '2027-09-08',
      endDate: '2027-11-17',
      registrationDeadline: '2027-08-25',
      isFull: false,
    };
    const FALL_7V7_CARD = { ...FALL_7V7, minimumRosterSize: 7, league: COED_7V7 };
    const SEASON_PATH = '/organizations/gulf-coast-sport-social/leagues/coed-7v7-rec/seasons';
    const cards = (harness: RouterTestingHarness) => [
      ...(section(harness)?.querySelectorAll(':scope > ul > li') ?? []),
    ];
    const closingLine = (card: Element) =>
      text(card.querySelector('p.text-sm.text-muted-foreground:not(h3 + p)'));

    function fullPage(open: PublicOpenSeasonRows, rowSeasons = [FULL_7V7]) {
      const page = withSeasons(open);
      page.leagues[0].seasons = rowSeasons;
      return page;
    }

    it('reads Full and the waitlist in the league row, with the outline badge, and keeps the Register link to its registration card', async () => {
      const harness = await open();
      await emit(harness, queryResults(fullPage([FULL_7V7_CARD])));
      expect(rowStatus(harness, 1)).toEqual([
        'Full',
        'Summer 2027 · waitlist open',
        'Register for Coed 7v7 Rec, Summer 2027',
      ]);
      const badge = host(harness).querySelector('#league-1 [data-slot="badge"]');
      expectBadge(badge, 'outline', 'fit');
      expect(
        host(harness).querySelector('#league-1 a[href$="#registration"]')?.getAttribute('href'),
      ).toBe(`${SEASON_PATH}/summer-2027#registration`);
    });

    it('gives the league row’s Register link and the card’s links the full flag of the full season', async () => {
      const harness = await open();
      await emit(harness, queryResults(fullPage([FULL_7V7_CARD])));
      const flag = (anchor: Element | null | undefined) =>
        (
          routerLinkState(harness.fixture, anchor) as {
            season: { registration: { isFull: boolean } };
          }
        ).season.registration.isFull;

      expect(flag(host(harness).querySelector('#league-1 a[href$="#registration"]'))).toBe(true);
      expect(flag(cards(harness)[0].querySelector('h3 a'))).toBe(true);
    });

    it('leads the row with the full season that closes first over a later open season with room, and lists both cards, soonest deadline first', async () => {
      const harness = await open();
      await emit(
        harness,
        queryResults(fullPage([FALL_7V7_CARD, FULL_7V7_CARD], [FALL_7V7, FULL_7V7])),
      );
      expect(rowStatus(harness, 1)).toEqual([
        'Full',
        'Summer 2027 · waitlist open',
        'Register for Coed 7v7 Rec, Summer 2027',
      ]);
      expect(cards(harness).map((card) => text(card.querySelector('h3 + p')))).toEqual([
        'Summer 2027',
        'Fall 2027',
      ]);
    });

    it('marks the full card Full after the sport and says the waitlist is open before the deadline; the card with room keeps Closes', async () => {
      const harness = await open();
      await emit(harness, queryResults(fullPage([FALL_7V7_CARD, FULL_7V7_CARD])));
      const [full, room] = cards(harness);
      const badges = (card: Element) => [...card.querySelectorAll('[data-slot="badge"]')];
      expect(badges(full).map(text)).toEqual(['Soccer', 'Full']);
      expectBadge(badges(full)[0], 'secondary', 'fit');
      expectBadge(badges(full)[1], 'outline', 'fit');
      expect(badges(full)[0].parentElement).toBe(badges(full)[1].parentElement);
      expect(closingLine(full)).toBe('Waitlist open · closes May 19');
      expect(
        text(full.querySelector('p.text-sm.text-muted-foreground:not(h3 + p) > .font-medium')),
      ).toBe('May 19');
      expect(badges(room).map(text)).toEqual(['Soccer']);
      expect(closingLine(room)).toBe('Closes Aug 25');
      for (const [card, slug] of [
        [full, 'summer-2027'],
        [room, 'fall-2027'],
      ] as const) {
        const register = card.querySelector('a[data-slot="button"]');
        expect(register?.getAttribute('href')).toBe(`${SEASON_PATH}/${slug}#registration`);
      }
    });

    it('still lists the card and the hero Register link when the only open season is full', async () => {
      const page = fullPage([FULL_7V7_CARD]);
      page.leagues[2].seasons = [];
      const harness = await open();
      await emit(harness, queryResults(page));
      expect(cards(harness).map((card) => text(card.querySelector('h3')))).toEqual([
        'Coed 7v7 Rec',
      ]);
      expect(text(heroLink(harness))).toBe('Register for a season');
      expect(heroLink(harness)?.getAttribute('href')).toBe(`${ORG}#registration-open`);
    });

    it('shows the phase and no card once the full season closes', async () => {
      vi.setSystemTime(at('2027-05-25'));
      const harness = await open();
      await emit(harness, queryResults(fullPage([FULL_7V7_CARD])));
      expect(rowStatus(harness, 1)).toEqual(['Registration closed', 'Summer 2027']);
      expect(text(section(harness))).not.toContain('Coed 7v7 Rec');
      expect(text(host(harness).querySelector('#leagues'))).not.toContain('Full');
    });

    it('reads Full in the row of a sport view, with its Register link', async () => {
      const harness = await open(`${ORG}/sports/soccer`);
      await emit(harness, sportQueryResults(fullPage([FULL_7V7_CARD]), 'soccer'));
      expect(rowStatus(harness, 1)).toEqual([
        'Full',
        'Summer 2027 · waitlist open',
        'Register for Coed 7v7 Rec, Summer 2027',
      ]);
      expect(
        text(cards(harness)[0]?.querySelector('[data-slot="badge"] + [data-slot="badge"]')),
      ).toBe('Full');
    });
  });

  describe('with no open season', () => {
    it('says so, keeps the heading, and has no Register button in the hero', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons([])));
      expect(text(section(harness)?.querySelector('h2'))).toBe('Registration open');
      expect(text(section(harness)?.querySelector('h2')?.nextElementSibling)).toBe(
        'No season is open for registration right now. Each league below shows its next season once it is published.',
      );
      expect(section(harness)?.querySelector('ul')).toBeNull();
      expect(heroLink(harness)).toBeNull();
    });

    it('names the sport on a sport view', async () => {
      const harness = await open(`${ORG}/sports/softball`);
      await emit(harness, sportQueryResults(withSeasons([]), 'softball'));
      expect(text(section(harness)?.querySelector('h2')?.nextElementSibling)).toBe(
        'No softball season is open for registration right now. Each league below shows its next season once it is published.',
      );
      expect(heroLink(harness)).toBeNull();
    });
  });

  describe('on a sport view', () => {
    it('asks for the sport, shows only its open seasons, and jumps within the sport view', async () => {
      const harness = await open(`${ORG}/sports/soccer`);
      expect(client.activeSubscriptions.find((s) => s.name === OPEN_SEASONS)?.args).toEqual({
        orgSlug: 'gulf-coast-sport-social',
        sport: 'soccer',
      });
      await emit(harness, sportQueryResults(withSeasons(OPEN.slice(0, 2)), 'soccer'));
      expect(
        [...(section(harness)?.querySelectorAll(':scope > ul > li h3') ?? [])].map(text),
      ).toEqual(['Coed 7v7 Rec']);
      expect(heroLink(harness)?.getAttribute('href')).toBe(
        `${ORG}/sports/soccer#registration-open`,
      );
    });
  });

  describe('as the clock moves', () => {
    it('drops a card and closes the row once its deadline passes, with no new result', async () => {
      vi.setSystemTime(at('2027-05-19'));
      const harness = await open();
      await emit(harness, queryResults(withSeasons(OPEN.slice(0, 2))));
      expect(
        [...(section(harness)?.querySelectorAll(':scope > ul > li h3') ?? [])].map(text),
      ).toEqual(['Coed 7v7 Rec', 'Sunday Reverse Coed 4s']);
      expect(rowStatus(harness, 1)[0]).toBe('Registration open');

      // From 06:00 on the date at UTC-12 to the next change of date, 12:00 UTC the next day.
      vi.advanceTimersByTime(18 * HOUR);
      await settle(harness);

      expect(
        [...(section(harness)?.querySelectorAll(':scope > ul > li h3') ?? [])].map(text),
      ).toEqual(['Sunday Reverse Coed 4s']);
      expect(rowStatus(harness, 1)).toEqual(['Registration closed', 'Summer 2027']);
      expect(rowStatus(harness, 3).slice(0, 2)).toEqual([
        'Registration open',
        'Summer 2027 · closes May 23',
      ]);
    });

    it('shows the empty text and removes the hero button when the last open season closes', async () => {
      vi.setSystemTime(at('2027-05-23'));
      const harness = await open();
      await emit(harness, queryResults(withSeasons(OPEN.slice(0, 2))));
      expect(heroLink(harness)).not.toBeNull();
      vi.advanceTimersByTime(18 * HOUR);
      await settle(harness);
      expect(section(harness)?.querySelector('ul')).toBeNull();
      expect(text(section(harness)?.querySelector('h2')?.nextElementSibling)).toContain(
        'No season is open',
      );
      expect(heroLink(harness)).toBeNull();
    });
  });

  describe('while it loads', () => {
    it('shows a skeleton and its status in place of the cards, with a placeholder for the button', async () => {
      const harness = await open();
      const results = queryResults(withSeasons(OPEN.slice(0, 2)));
      for (const name of Object.keys(results).filter((key) => key !== OPEN_SEASONS)) {
        subscription(name).emit(results[name]);
      }
      await settle(harness);
      expect(text(section(harness)?.querySelector('[role="status"]'))).toBe(
        'Loading the open seasons.',
      );
      expect(section(harness)?.querySelectorAll('li')).toHaveLength(0);
      expect(heroLink(harness)).toBeNull();
      const placeholder = heroPlaceholder(harness);
      expect(placeholder?.getAttribute('data-slot')).toBe('skeleton');
      expect(placeholder?.classList).toContain('bg-muted');
      expect(radiusClasses(placeholder)).toEqual(['rounded-lg']);
      expect(text(host(harness).querySelector('#leagues h2'))).toBe('Leagues');
      subscription(OPEN_SEASONS).emit(results[OPEN_SEASONS]);
      await settle(harness);
      expect(section(harness)?.querySelector('[role="status"]')).toBeNull();
      expect(section(harness)?.querySelectorAll(':scope > ul > li')).toHaveLength(2);
    });
  });

  describe('the hero placeholder for the Register button while the open seasons load', () => {
    const REGISTER_LABEL = 'Register for a season';

    async function loading(): Promise<RouterTestingHarness> {
      const harness = await open();
      const results = queryResults(withSeasons(OPEN));
      for (const name of Object.keys(results).filter((key) => key !== OPEN_SEASONS)) {
        subscription(name).emit(results[name]);
      }
      await settle(harness);
      return harness;
    }

    it('takes the classes of the large Register button with no colour, so its box has the button width', async () => {
      const placeholder = heroPlaceholder(await loading());
      expect([...(placeholder?.classList ?? [])].sort()).toEqual(
        [
          ...new Set([
            ...BUTTON_BASE.split(' '),
            ...BUTTON_SIZE_LARGE.split(' '),
            ...SKELETON_CLASSES.split(' '),
          ]),
        ].sort(),
      );
      for (const colour of ['bg-primary', 'text-primary-foreground', 'rounded-md']) {
        expect(placeholder?.classList, colour).not.toContain(colour);
      }
    });

    it('holds the label and the icon box of the button invisibly', async () => {
      const placeholder = heroPlaceholder(await loading());
      expect(text(placeholder)).toBe(REGISTER_LABEL);
      const label = [...(placeholder?.children ?? [])].find(
        (child) => text(child) === REGISTER_LABEL,
      );
      expect(label?.classList).toContain('invisible');
      const icon = placeholder?.querySelector('ng-icon[data-icon="inline-end"]');
      expect(icon?.classList).toContain('invisible');
    });

    async function loadingSoftballAfterAllSports(): Promise<RouterTestingHarness> {
      const harness = await open();
      await emit(harness, queryResults(withSeasons([])));
      await harness.navigateByUrl(`${ORG}/sports/softball`);
      await settle(harness);
      const results = sportQueryResults(withSeasons([]), 'softball');
      for (const name of Object.keys(results).filter((key) => key !== OPEN_SEASONS)) {
        subscription(name).emit(results[name]);
      }
      await settle(harness);
      return harness;
    }

    async function signInAsAdmin(harness: RouterTestingHarness): Promise<void> {
      TestBed.inject(AuthService).onChange(true);
      await settle(harness);
      subscription('organizations:viewerIsOrgAdmin').emit(true);
      await settle(harness);
    }

    it('shows no placeholder when the open seasons expected are none', async () => {
      const harness = await loadingSoftballAfterAllSports();
      expect(section(harness)?.querySelector('app-open-seasons-skeleton')).not.toBeNull();
      expect(heroPlaceholder(harness)).toBeNull();
      expect(host(harness).querySelector('[data-hero-actions]')).not.toBeNull();
    });

    it('keeps Manage for an org admin beside the placeholder', async () => {
      const harness = await loading();
      await signInAsAdmin(harness);
      expect(heroManage(harness)).toHaveLength(1);
      expect(heroPlaceholder(harness)).not.toBeNull();
    });

    it('keeps Manage for an org admin when no placeholder shows', async () => {
      const harness = await loadingSoftballAfterAllSports();
      await signInAsAdmin(harness);
      expect(heroManage(harness)).toHaveLength(1);
      expect(heroPlaceholder(harness)).toBeNull();
    });
  });

  describe('the skeleton while the open seasons of a new view load', () => {
    const season = (n: number, league: typeof COED_7V7) => ({
      name: `Season ${n}`,
      slug: `season-${n}`,
      startDate: '2027-07-01',
      endDate: '2027-09-01',
      registrationDeadline: `2027-05-0${n}`,
      minimumRosterSize: 7,
      league,
    });
    const SOCCER = [1, 2, 3].map((n) => season(n, COED_7V7));
    const ALL_SPORTS = [...SOCCER, season(4, SUNDAY_4S)];
    const NO_SOFTBALL: PublicOpenSeasonRows = [];

    const skeleton = (harness: RouterTestingHarness) =>
      section(harness)?.querySelector('app-open-seasons-skeleton') ?? null;
    const skeletonCards = (harness: RouterTestingHarness) =>
      skeleton(harness)?.querySelectorAll('.rounded-xl').length;

    async function visit(
      harness: RouterTestingHarness,
      url: string,
      open: PublicOpenSeasonRows | undefined,
    ): Promise<void> {
      // The copy saved when the view was shown would fill the section at once.
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('cvx-saved:seasons:listOpenForOrganization')) {
          localStorage.removeItem(key);
        }
      }
      await harness.navigateByUrl(url);
      await settle(harness);
      const segment = /\/sports\/([^/?]+)/.exec(url)?.[1];
      const page = withSeasons(open ?? []);
      const results = segment ? sportQueryResults(page, segment) : queryResults(page);
      for (const name of Object.keys(results).filter((key) => key !== OPEN_SEASONS)) {
        subscription(name).emit(results[name]);
      }
      if (open) subscription(OPEN_SEASONS).emit(open);
      await settle(harness);
    }

    it('shows two cards on the first view of an organization', async () => {
      const harness = await open();
      const results = queryResults(withSeasons(ALL_SPORTS));
      for (const name of Object.keys(results).filter((key) => key !== OPEN_SEASONS)) {
        subscription(name).emit(results[name]);
      }
      await settle(harness);
      expect(skeletonCards(harness)).toBe(2);
    });

    it('shows the no-open line with no card for a sport with no open season', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/softball`, undefined);
      expect(skeletonCards(harness)).toBe(0);
      expect(text(skeleton(harness))).toBe(
        'No softball season is open for registration right now. Each league below shows its next season once it is published.',
      );
      expect(skeleton(harness)?.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
      expect(text(section(harness)?.querySelector('[role="status"]'))).toBe(
        'Loading the open seasons.',
      );
    });

    it('shows the cards of the sport in All sports on the way to that sport', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/soccer`, undefined);
      expect(skeletonCards(harness)).toBe(3);
    });

    it('reads the All sports count, not the zero of the sport between', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/softball`, NO_SOFTBALL);
      await visit(harness, `${ORG}/sports/soccer`, undefined);
      expect(skeletonCards(harness)).toBe(3);
    });

    it('shows the All sports count again on the way back to All sports', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/soccer`, SOCCER);
      await visit(harness, ORG, undefined);
      expect(skeletonCards(harness)).toBe(4);
    });

    it('shows the count of the view it came from when a filter is chosen', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/soccer`, SOCCER);
      await visit(harness, `${ORG}/sports/soccer?gender=coed`, undefined);
      expect(skeletonCards(harness)).toBe(3);
    });

    it('takes a filter outside the sport scope for the view without it', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/soccer`, SOCCER);
      await visit(harness, `${ORG}/sports/softball`, NO_SOFTBALL);
      // With several sports a format means nothing on All sports, so the page drops it.
      await visit(harness, `${ORG}?format=4v4`, undefined);
      expect(skeletonCards(harness)).toBe(4);
    });

    it('records nothing for a view whose seasons are still loading', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/softball`, undefined);
      // Only rule 3 answers this view, so a Softball view recorded as empty would give 0.
      await visit(harness, `${ORG}/sports/soccer?gender=coed`, undefined);
      expect(skeletonCards(harness)).toBe(ALL_SPORTS.length);
    });

    it('leaves the cards in place once the seasons arrive', async () => {
      const harness = await open();
      await emit(harness, queryResults(withSeasons(ALL_SPORTS)));
      await visit(harness, `${ORG}/sports/soccer`, undefined);
      subscription(OPEN_SEASONS).emit(SOCCER);
      await settle(harness);
      expect(skeleton(harness)).toBeNull();
      expect(section(harness)?.querySelectorAll(':scope > ul > li')).toHaveLength(3);
    });
  });

  describe('an organization with no league', () => {
    it('has no Registration open section and no hero button', async () => {
      const empty = { ...GULF_COAST, leagueCount: 0, leagues: [], sports: [], sportCount: 0 };
      const harness = await open();
      await emit(harness, queryResults(empty));
      expect(section(harness)).toBeNull();
      expect(heroLink(harness)).toBeNull();
    });
  });
});
