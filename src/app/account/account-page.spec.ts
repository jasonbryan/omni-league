import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { appRoutes } from '../app.routes.app';
import { AuthService } from '../core/auth/auth.service';
import { ChangesInFlight } from '../core/changes-in-flight';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { appRouteTitle } from '../shell/testing/app-route-title';
import { BAR_TITLE_PROVIDER, expectBar } from '../shell/testing/bar-title';
import { PRIMARY_BUTTON } from '../ui/button/button-classes';
import { expectBadge } from '../ui/testing/badge';
import { expectBareCard } from '../ui/testing/card';
import { allRadiusClasses } from '../ui/testing/radius-classes';
import { AccountPage } from './account-page';
import { HomeShape, type HomeShapeKind } from './home-shape';

@Component({ template: 'home' })
class Home {}

const NOW = Date.UTC(2027, 4, 1, 15);

const SAND_SHARKS = {
  teamId: 'k57a2rbq9x1hz3m4c8tn0pwd2s6v1f9e',
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  leagueName: 'Sunday Reverse Coed 4s',
  organizationName: 'Gulf Coast Sport & Social',
  role: 'captain',
  seasonStartDate: '2027-06-06',
  seasonEndDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  minimumRosterSize: 4,
  rosterCount: 3,
};
const PAIR_OF_ACES = {
  teamId: 'k1aces',
  teamName: 'Pair of Aces',
  seasonName: 'Summer 2027',
  leagueName: 'Thursday Night Coed 2s',
  organizationName: 'Gulf Coast Sport & Social',
  role: 'player',
  seasonStartDate: '2027-06-03',
  seasonEndDate: '2027-08-26',
  registrationDeadline: '2027-05-30',
  minimumRosterSize: 2,
  rosterCount: 2,
};
const BAYSIDE = {
  ...PAIR_OF_ACES,
  teamId: 'k1bayside',
  teamName: 'Bayside Strikers',
  role: 'guardian',
};
// A tournament team fills the season fields the previous frontend reads, so `seasonName` repeats the tournament's name.
const SAND_CRABS = {
  teamId: 'k1crabs',
  teamName: 'Sand Crabs',
  tournamentName: 'Gulf Coast Beach Open',
  seasonName: 'Gulf Coast Beach Open',
  leagueName: 'Gulf Coast Sport & Social',
  organizationName: 'Gulf Coast Sport & Social',
  role: 'captain',
  seasonStartDate: '2027-06-12',
  seasonEndDate: '2027-06-13',
  registrationDeadline: '2027-06-05',
  minimumRosterSize: 2,
  rosterCount: 1,
};
const COACHED = { ...PAIR_OF_ACES, teamId: 'k1coached', teamName: 'Coached Crew', role: 'coach' };
const WAITING = {
  freeAgentId: 'k1fa',
  leagueName: 'Coed 7v7 Rec',
  seasonName: 'Summer 2027',
  organizationName: 'Gulf Coast Sport & Social',
  registrationDeadline: '2027-05-19',
  seasonStartDate: '2027-06-06',
  seasonEndDate: '2027-08-29',
};
const ORGANIZATION = {
  name: 'Coastal Bend Rec Club',
  slug: 'coastal-bend-rec-club',
  role: 'admin',
  leagues: [],
};

describe('AccountPage', () => {
  let auth: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(now = NOW, remembered: HomeShapeKind | null = null) {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now });
    auth = new FakeAuthClient();
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(auth),
        { provide: CONVEX_CLIENT, useValue: convex },
        BAR_TITLE_PROVIDER,
        provideRouter([
          { path: 'app', title: appRouteTitle(''), component: AccountPage },
          { path: '', component: Home },
        ]),
      ],
    });
    auth.emitSession({ id: 's1' });
    if (remembered === null) {
      harness = await RouterTestingHarness.create('/app');
    } else {
      harness = await RouterTestingHarness.create();
      await TestBed.inject(AuthService).isSignedIn();
      TestBed.inject(HomeShape).record(remembered);
      await harness.navigateByUrl('/app');
    }
    page = harness.routeNativeElement!;
  }

  // The camp and training rows answer with none: account-page-programs.spec.ts covers them.
  function accept() {
    TestBed.inject(AuthService).onChange(true);
    TestBed.tick();
    for (const subscription of convex.activeSubscriptions) {
      if (
        subscription.name === 'campRegistrations:listMine' ||
        subscription.name === 'trainingRegistrations:listMine'
      ) {
        subscription.emit([]);
      }
    }
  }

  async function show(
    teams: unknown[] | undefined,
    organizations: unknown[] | undefined = [],
    me: { name: string } | undefined = { name: 'Tasha Greene' },
    freeAgents: unknown[] | undefined = [],
    now = NOW,
  ) {
    await open(now);
    accept();
    for (const subscription of convex.activeSubscriptions) {
      const value =
        subscription.name === 'teams:listMine'
          ? teams
          : subscription.name === 'freeAgents:listMine'
            ? freeAgents
            : subscription.name === 'organizations:listMine'
              ? organizations
              : subscription.name === 'users:me'
                ? me
                : undefined;
      if (value !== undefined) subscription.emit(value);
    }
    await harness.fixture.whenStable();
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim();
  const main = () => page.querySelector('main')!;
  const heading = (level: number, name: string) =>
    [...main().querySelectorAll(`h${level}`)].find((h) => text(h) === name);
  const facts = (card: Element): Record<string, string | undefined> =>
    Object.fromEntries(
      [...card.querySelectorAll('dt')].map((dt) => [text(dt) ?? '', text(dt.nextElementSibling)]),
    );
  const cards = () => [...main().querySelectorAll('section[aria-labelledby="teams-heading"] li')];
  const freeAgentSection = () =>
    main().querySelector('section[aria-labelledby="free-agent-heading"]');
  const freeAgentCards = () => [...(freeAgentSection()?.querySelectorAll('li') ?? [])];
  const barTitle = () => text(page.querySelector('header p'));
  const nextStepRegion = () => main().querySelector('section[aria-labelledby="next-heading"]');

  const ENDS_TODAY = Date.UTC(2027, 7, 29, 15);
  const LAST_HOUR = Date.UTC(2027, 7, 30, 11, 59);
  const NEXT_DATE = Date.UTC(2027, 7, 30, 12);

  afterEach(() => vi.useRealTimers());

  describe('You coach', () => {
    const STAFFED = {
      ...{ name: 'Gulf Coast Sport & Social', slug: 'gulf-coast', role: 'assigned', leagues: [] },
      camps: [
        { name: 'Fall Break Camp', slug: 'fall-break-camp' },
        { name: 'Junior Beach Volleyball Camp', slug: 'junior-camp', coached: true },
      ],
      trainings: [{ name: 'Thursday Drop-in Clinic', slug: 'thursday-clinic', coached: true }],
    };
    const section = () => main().querySelector('section[aria-labelledby="coaching-heading"]');

    it('says a program they coach is archived', async () => {
      const [camp] = STAFFED.camps.slice(1);
      await show([], [{ ...STAFFED, camps: [{ ...camp, archived: true }], trainings: [] }]);
      expect(text(section()!.querySelector('a'))).toBe(
        'Junior Beach Volleyball CampCamp · Gulf Coast Sport & Social · Archived',
      );
    });

    it.each([
      ['with no team', []],
      ['beside their teams', [PAIR_OF_ACES]],
    ])(
      'lists what the reader coaches %s, linked, without what they only manage',
      async (...given) => {
        await show(given[1], [STAFFED]);
        expect(heading(2, 'You coach')).toBeDefined();
        const links = [...section()!.querySelectorAll('a')];
        expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
          [
            'Junior Beach Volleyball CampCamp · Gulf Coast Sport & Social',
            '/app/organizations/gulf-coast/camps/junior-camp',
          ],
          [
            'Thursday Drop-in ClinicTraining · Gulf Coast Sport & Social',
            '/app/organizations/gulf-coast/training/thursday-clinic',
          ],
        ]);
      },
    );

    it('is absent for someone who coaches nothing', async () => {
      await show([PAIR_OF_ACES], [{ ...STAFFED, camps: [STAFFED.camps[0]], trainings: [] }]);
      expect(section()).toBeNull();
    });
  });

  describe('data', () => {
    it('asks users.me, teams.listMine, freeAgents.listMine and organizations.listMine only once Convex has accepted the token', async () => {
      await open();
      TestBed.tick();
      expect(convex.subscriptions).toEqual([]);
      accept();
      const asked = convex.activeSubscriptions.map((s) => s.name);
      expect(asked).toContain('users:me');
      expect(asked.filter((name) => name === 'teams:listMine').length).toBeGreaterThan(0);
      expect(asked.filter((name) => name === 'freeAgents:listMine').length).toBeGreaterThan(0);
      expect(asked.filter((name) => name === 'organizations:listMine').length).toBeGreaterThan(0);
    });
  });

  describe('greeting', () => {
    it.each([
      ['Tasha Greene', 'Hi, Tasha'],
      ['  Devon  Park ', 'Hi, Devon'],
      ['Cher', 'Hi, Cher'],
      ['   ', 'Hi'],
    ])('reads %j as the one h1 %j, with "Next step" an h2', async (name, expected) => {
      await show([SAND_SHARKS], [], { name });
      expect([...page.querySelectorAll('h1')].map(text)).toEqual([expected]);
      expect(text(page.querySelector('main > div > p'))).toBe('Your teams and registrations.');
      expect(nextStepRegion()?.querySelector('h2')?.textContent?.trim()).toBe('Next step');
    });

    it('reads "Hi" until users.me answers', async () => {
      await open();
      accept();
      expect([...page.querySelectorAll('h1')].map(text)).toEqual(['Hi']);
    });

    it('keeps the route title "Home | Omni League"', () => {
      expect(appRoutes.find((route) => route.path === '')?.title).toBe('Home | Omni League');
    });

    it('has no Sign out or signed-in account panel', async () => {
      await show([]);
      expect(page.querySelector('section[aria-label="Signed-in account"]')).toBeNull();
      expect(
        [...page.querySelectorAll('main button')].filter((b) =>
          b.textContent?.includes('Sign out'),
        ),
      ).toEqual([]);
      expect(main().textContent).not.toContain('Signed in as');
    });
  });

  describe('next step', () => {
    it('names the captained team that is short, its league, minimum and deadline, and links to the team page', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES]);
      const region = nextStepRegion()!;
      expect(text(region.querySelector('p.font-semibold'))).toBe('Sand Sharks needs 1 more player');
      expect(text(region.querySelectorAll('p')[1])).toBe(
        'Sunday Reverse Coed 4s needs 4 players per team by May 23, 2027.',
      );
      const link = region.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/app/teams/k57a2rbq9x1hz3m4c8tn0pwd2s6v1f9e#invite');
      expect(text(link)).toBe('Invite players to Sand Sharks');
      expect(text(link.querySelector('.sr-only'))).toBe('to Sand Sharks');
    });

    it('says "players" when more than one is needed', async () => {
      await show([{ ...SAND_SHARKS, rosterCount: 1 }]);
      expect(text(nextStepRegion()?.querySelector('p.font-semibold'))).toBe(
        'Sand Sharks needs 3 more players',
      );
    });

    it('shows one next step, for the sooner deadline', async () => {
      const sooner = {
        ...SAND_SHARKS,
        teamId: 'k2',
        teamName: 'Zebras',
        registrationDeadline: '2027-05-10',
      };
      await show([SAND_SHARKS, sooner]);
      expect(main().querySelectorAll('section[aria-labelledby="next-heading"]')).toHaveLength(1);
      expect(text(nextStepRegion()?.querySelector('p.font-semibold'))).toBe(
        'Zebras needs 1 more player',
      );
    });

    it('shows none when every captained team meets its minimum', async () => {
      await show([{ ...SAND_SHARKS, rosterCount: 4 }, PAIR_OF_ACES]);
      expect(nextStepRegion()).toBeNull();
    });

    it('shows none once registration has closed', async () => {
      await open(Date.UTC(2027, 4, 24, 15));
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.emit([SAND_SHARKS]);
        if (subscription.name === 'freeAgents:listMine') subscription.emit([]);
        if (subscription.name === 'organizations:listMine') subscription.emit([]);
      }
      await harness.fixture.whenStable();
      expect(nextStepRegion()).toBeNull();
      expect(cards()).toHaveLength(1);
    });

    it('draws the Invite players link as a primary button', async () => {
      await show([SAND_SHARKS]);
      const link = nextStepRegion()!.querySelector('a')!;
      expect(link.getAttribute('data-slot')).toBe('button');
      for (const token of PRIMARY_BUTTON.split(' ')) expect(link.classList).toContain(token);
    });
  });

  describe('Your teams', () => {
    it('is an h2 over one card per team, each team name an h3 link', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES]);
      expect(heading(2, 'Your teams')).toBeTruthy();
      expect(
        main()
          .querySelector('section[aria-labelledby="teams-heading"]')
          ?.getAttribute('aria-labelledby'),
      ).toBe('teams-heading');
      expect(cards().map((card) => text(card.querySelector('h3')))).toEqual([
        'Sand Sharks',
        'Pair of Aces',
      ]);
      expect(cards().map((card) => card.querySelector('h3 a')?.getAttribute('href'))).toEqual([
        '/app/teams/k57a2rbq9x1hz3m4c8tn0pwd2s6v1f9e',
        '/app/teams/k1aces',
      ]);
    });

    it('shows league and season, role, season dates, and roster progress as text', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES]);
      const [sharks, aces] = cards();
      expect(text(sharks?.querySelector('h3 + p'))).toBe('Sunday Reverse Coed 4s · Summer 2027');
      expect(text(sharks?.querySelector('[data-slot="badge"]'))).toBe('Captain');
      expect(facts(sharks)).toEqual({ Season: 'Jun 6 – Aug 29', Roster: '3 of 4 needed' });
      expect(text(aces?.querySelector('h3 + p'))).toBe('Thursday Night Coed 2s · Summer 2027');
      expect(text(aces?.querySelector('[data-slot="badge"]'))).toBe('Player');
      expect(facts(aces)).toEqual({ Season: 'Jun 3 – Aug 26', Roster: '2 of 2 needed' });
    });

    it('lists a tournament team with the tournament’s name and dates', async () => {
      await show([SAND_SHARKS, SAND_CRABS]);
      const crabs = cards()[1];
      expect(text(crabs?.querySelector('h3'))).toBe('Sand Crabs');
      expect(text(crabs?.querySelector('h3 + p'))).toBe('Gulf Coast Beach Open');
      expect(text(crabs?.querySelector('[data-slot="badge"]'))).toBe('Captain');
      expect(facts(crabs)).toEqual({ Tournament: 'Jun 12 – Jun 13', Roster: '1 of 2 needed' });
      expect(crabs?.querySelector('h3 a')?.getAttribute('href')).toBe('/app/teams/k1crabs');
    });

    it('names the next step for a tournament team below its minimum, by the tournament', async () => {
      await show([SAND_CRABS]);
      const region = nextStepRegion()!;
      expect(text(region.querySelector('p.font-semibold'))).toBe('Sand Crabs needs 1 more player');
      expect(text(region.querySelectorAll('p')[1])).toBe(
        'Gulf Coast Beach Open needs 2 players per team by Jun 5, 2027.',
      );
      expect(region.querySelector('a')?.getAttribute('href')).toBe('/app/teams/k1crabs#invite');
      expect(cards()).toHaveLength(1);
    });

    it('marks Captain with a crown and the roles as secondary badges; an unknown role has no badge', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES, BAYSIDE, COACHED]);
      const badges = cards().map((card) => card.querySelector('[data-slot="badge"]'));
      expect(badges.map(text)).toEqual(['Captain', 'Player', 'Guardian', undefined]);
      expect(badges[0]?.querySelector('ng-icon')?.getAttribute('name')).toBe('lucideCrown');
      expect(badges[1]?.querySelector('ng-icon')).toBeNull();
      expectBadge(badges[0], 'secondary', 'default');
      expect(text(cards()[3])).not.toContain('coach');
    });

    it('shows both years when a season crosses a year', async () => {
      await show([{ ...SAND_SHARKS, seasonStartDate: '2026-12-06', seasonEndDate: '2027-02-28' }]);
      expect(facts(cards()[0])).toMatchObject({ Season: 'Dec 6, 2026 – Feb 28, 2027' });
    });

    it('says how many players are on a roster over the minimum', async () => {
      await show([{ ...PAIR_OF_ACES, rosterCount: 5 }]);
      expect(facts(cards()[0])).toMatchObject({ Roster: '5 players' });
    });

    it('draws the roster bar for sighted users only, as wide as the roster is complete', async () => {
      await show([SAND_SHARKS, { ...PAIR_OF_ACES, rosterCount: 5 }]);
      const bars = cards().map((card) =>
        card.querySelector<HTMLElement>('[aria-hidden="true"] > div'),
      );
      expect(bars.map((bar) => bar?.style.width)).toEqual(['75%', '100%']);
      expect(cards()[0]?.querySelector('[role="progressbar"]')).toBeNull();
    });

    it('keeps the title link 44px tall on touch screens', async () => {
      await show([SAND_SHARKS]);
      const link = cards()[0].querySelector('h3 a')!;
      expect(link.className).toContain('pointer-coarse:min-h-11');
    });

    it('encodes the team id in the links, so an id cannot change the path', async () => {
      await show([{ ...SAND_SHARKS, teamId: '../x?y' }]);
      expect(cards()[0]?.querySelector('h3 a')?.getAttribute('href')).toBe('/app/teams/..%2Fx%3Fy');
      expect(nextStepRegion()?.querySelector('a')?.getAttribute('href')).toBe(
        '/app/teams/..%2Fx%3Fy#invite',
      );
    });

    it('follows the live query: a new team appears without a reload', async () => {
      await show([PAIR_OF_ACES]);
      expect(cards()).toHaveLength(1);
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') {
          subscription.emit([PAIR_OF_ACES, SAND_SHARKS]);
        }
      }
      await harness.fixture.whenStable();
      expect(cards()).toHaveLength(2);
    });
  });

  describe('organizations', () => {
    it('ends a home with teams and no organization with "Run a league?" and Create an organization', async () => {
      await show([SAND_SHARKS], []);
      const prompt = [...main().querySelectorAll('p')].find((p) =>
        text(p)?.startsWith('Run a league?'),
      );
      expect(text(prompt)).toBe('Run a league? Create an organization');
      expect(prompt?.querySelector('a')?.getAttribute('href')).toBe('/app/organizations/new');
      const last = main().querySelector('main > div')!.lastElementChild;
      expect(last?.tagName).toBe('APP-HOME-RUN-A-LEAGUE');
      expect(last?.contains(prompt!)).toBe(true);
    });

    it('does not show "Run a league?" to a user with an organization, and lists no organization in the body', async () => {
      await show([SAND_SHARKS], [ORGANIZATION]);
      expect(main().textContent).not.toContain('Run a league?');
      expect(main().textContent).not.toContain('Coastal Bend Rec Club');
      expect(main().textContent).not.toContain('Your organizations');
    });
  });

  describe('new user', () => {
    it('shows "You\'re not on a team yet" with Find a program, and "Run a league?" with no organization', async () => {
      await show([], []);
      expect(text(page.querySelector('main > div > p'))).toBe(
        'Your teams and registrations will show here.',
      );
      expect(nextStepRegion()).toBeNull();
      expect(heading(2, 'Your teams')).toBeUndefined();
      expect(heading(2, "You're not on a team yet")).toBeTruthy();
      expect(main().textContent).toContain(
        'Find a league, then register a team or register as a free agent. Got an invite link from a captain? Open it to join their team.',
      );
      const find = [...main().querySelectorAll('a')].find((a) => text(a) === 'Find a program')!;
      expect(find.getAttribute('href')).toBe('/programs');
      expect(heading(2, 'Run a league?')).toBeTruthy();
      const create = [...main().querySelectorAll('a')].find(
        (a) => text(a) === 'Create an organization',
      )!;
      expect(create.getAttribute('href')).toBe('/app/organizations/new');
    });

    it('shows no "Run a league?" to a user with an organization but no team, and lists none in the body', async () => {
      await show([], [ORGANIZATION]);
      expect(heading(2, "You're not on a team yet")).toBeTruthy();
      expect(main().textContent).not.toContain('Run a league?');
      expect(main().textContent).not.toContain('Coastal Bend Rec Club');
    });
  });

  describe('Free agent', () => {
    it('is an h2 over a card naming the league and season, the organization, and a Waiting badge', async () => {
      await show([SAND_SHARKS], [], undefined, [WAITING]);
      expect(heading(2, 'Free agent')).toBeTruthy();
      expect(freeAgentSection()?.getAttribute('aria-labelledby')).toBe('free-agent-heading');
      expect(freeAgentCards()).toHaveLength(1);
      const [card] = freeAgentCards();
      expect(text(card?.querySelector('p'))).toBe('Coed 7v7 Rec · Summer 2027');
      const badge = card?.querySelector('[data-slot="badge"]');
      expect(text(badge)).toBe('Waiting');
      expectBadge(badge, 'muted', 'default');
      expect(badge?.querySelector('ng-icon')?.getAttribute('name')).toBe('lucideClock');
    });

    it('sits under the team cards and above the organization prompt', async () => {
      await show([SAND_SHARKS], [], undefined, [WAITING]);
      const order = [...main().querySelectorAll('main > div > *')].map((element) =>
        element.tagName.toLowerCase(),
      );
      expect(order.indexOf('app-home-free-agents')).toBe(order.indexOf('app-home-team-cards') + 1);
      expect(order.indexOf('app-home-run-a-league')).toBe(
        order.indexOf('app-home-free-agents') + 2,
      );
    });

    it('names the deadline while registration is open', async () => {
      await show([SAND_SHARKS], [], undefined, [WAITING]);
      expect(text(freeAgentCards()[0]?.querySelectorAll('p')[1])).toBe(
        'Gulf Coast Sport & Social. An organizer places you on a team before May 19, 2027.',
      );
    });

    it.each([
      ['on the deadline day', Date.UTC(2027, 4, 19, 15), true],
      ['in the last hour of the deadline day at UTC-12', Date.UTC(2027, 4, 20, 11, 59), true],
      ['once the deadline day has ended at UTC-12', Date.UTC(2027, 4, 20, 12), false],
      ['long after the deadline', Date.UTC(2027, 5, 1), false],
    ])('reads the note %s with the date only while registration is open', async (_, now, open) => {
      await show([SAND_SHARKS], [], undefined, [WAITING], now);
      expect(text(freeAgentCards()[0]?.querySelectorAll('p')[1])).toBe(
        open
          ? 'Gulf Coast Sport & Social. An organizer places you on a team before May 19, 2027.'
          : 'Gulf Coast Sport & Social. An organizer places you on a team.',
      );
    });

    it('treats a season that has started as closed, though its deadline is still ahead', async () => {
      const lateDeadline = { ...WAITING, registrationDeadline: '2027-06-10' };
      await show([SAND_SHARKS], [], undefined, [lateDeadline], Date.UTC(2027, 5, 7));
      expect(text(freeAgentCards()[0]?.querySelectorAll('p')[1])).toBe(
        'Gulf Coast Sport & Social. An organizer places you on a team.',
      );
    });

    it('lists one card for each waiting registration', async () => {
      const second = {
        ...WAITING,
        freeAgentId: 'k2fa',
        leagueName: 'Wednesday Coed Slow-Pitch',
        organizationName: 'Riverbend Softball Association',
      };
      await show([SAND_SHARKS], [], undefined, [WAITING, second]);
      expect(freeAgentCards().map((card) => text(card.querySelector('p')))).toEqual([
        'Coed 7v7 Rec · Summer 2027',
        'Wednesday Coed Slow-Pitch · Summer 2027',
      ]);
    });

    describe('once the season has ended', () => {
      const ENDED = {
        ...WAITING,
        freeAgentId: 'k3fa',
        leagueName: 'Wednesday Coed Slow-Pitch',
        seasonName: 'Spring 2027',
        seasonStartDate: '2027-03-01',
        registrationDeadline: '2027-02-20',
        seasonEndDate: '2027-04-30',
      };

      it.each([
        ['on its end date', ENDS_TODAY],
        ['in the last hour of its end date at UTC-12', LAST_HOUR],
      ])('keeps the card %s, still waiting', async (_, now) => {
        await show([SAND_SHARKS], [], undefined, [WAITING], now);
        const [card] = freeAgentCards();
        expect(text(card?.querySelector('[data-slot="badge"]'))).toBe('Waiting');
        expect(text(card?.querySelectorAll('p')[1])).toBe(
          'Gulf Coast Sport & Social. An organizer places you on a team.',
        );
      });

      it('leaves the card and the Free agent heading out from the day after its end date', async () => {
        await show([SAND_SHARKS], [], undefined, [WAITING], NEXT_DATE);
        expect(freeAgentCards()).toHaveLength(0);
        expect(freeAgentSection()).toBeNull();
        expect(heading(2, 'Free agent')).toBeUndefined();
      });

      it('drops the card without a reload when the date changes while the home is open', async () => {
        await show([SAND_SHARKS], [], undefined, [WAITING], ENDS_TODAY);
        expect(freeAgentCards()).toHaveLength(1);
        vi.advanceTimersByTime(NEXT_DATE - ENDS_TODAY);
        await harness.fixture.whenStable();
        expect(freeAgentSection()).toBeNull();
      });

      it('shows the new-user state to a user with no team whose only registration has ended', async () => {
        await show([], [], undefined, [WAITING], NEXT_DATE);
        expect(heading(2, "You're not on a team yet")).toBeTruthy();
        expect(main().textContent).toContain('Find a program');
        expect(freeAgentSection()).toBeNull();
        expect(text(page.querySelector('main > div > p'))).toBe(
          'Your teams and registrations will show here.',
        );
      });

      it('shows only the current registration to a user with one ended and one current', async () => {
        await show([], [], undefined, [ENDED, WAITING]);
        expect(freeAgentCards().map((card) => text(card.querySelector('p')))).toEqual([
          'Coed 7v7 Rec · Summer 2027',
        ]);
      });
    });

    it('shows no section while there is no waiting registration', async () => {
      await show([SAND_SHARKS]);
      expect(freeAgentSection()).toBeNull();
      expect(heading(2, 'Free agent')).toBeUndefined();
    });

    it('is the home of a user whose only registration is a waiting free agent: no new-user state, no team cards', async () => {
      await show([], [], undefined, [WAITING]);
      expect(heading(2, "You're not on a team yet")).toBeUndefined();
      expect(main().textContent).not.toContain('Find a league, then register');
      expect(text(page.querySelector('main > div > p'))).toBe('Your teams and registrations.');
      expect(heading(2, 'Your teams')).toBeUndefined();
      expect(nextStepRegion()).toBeNull();
      expect(freeAgentCards()).toHaveLength(1);
      expect(
        main().querySelector('section[aria-labelledby="app-notifications-heading"]'),
      ).not.toBeNull();
    });

    it('offers "Run a league?" to a free agent with no organization', async () => {
      await show([], [], undefined, [WAITING]);
      expect(main().textContent).toContain('Run a league?');
    });

    it('follows the live query: a registration made while the home is open takes the new-user state away', async () => {
      await show([], []);
      expect(heading(2, "You're not on a team yet")).toBeTruthy();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'freeAgents:listMine') subscription.emit([WAITING]);
      }
      await harness.fixture.whenStable();
      expect(heading(2, "You're not on a team yet")).toBeUndefined();
      expect(freeAgentCards()).toHaveLength(1);
    });

    it('sets the title at 16px, over the 14px the card sets', async () => {
      await show([SAND_SHARKS], [], undefined, [WAITING]);
      expect(freeAgentCards()[0]?.querySelector('p')?.classList).toContain('text-base');
    });

    it('wraps long names inside the card', async () => {
      await show([SAND_SHARKS], [], undefined, [{ ...WAITING, leagueName: 'L'.repeat(60) }]);
      expect(freeAgentCards()[0]?.querySelector('p')?.className).toContain('wrap-anywhere');
    });
  });

  describe('Notifications', () => {
    it('links to the notifications page from a Notifications panel, named Manage notifications', async () => {
      await show([SAND_SHARKS]);
      const panel = main().querySelector('section[aria-labelledby="app-notifications-heading"]');
      expect(panel?.querySelector('h2')?.textContent?.trim()).toBe('Notifications');
      const link = panel?.querySelector('a');
      expect(link?.getAttribute('href')).toBe('/app/notifications');
      expect(text(link)).toBe('Manage notifications');
    });

    it('draws the panel in a bare helm card with its padding', async () => {
      await show([SAND_SHARKS]);
      expectBareCard(
        main().querySelector('section[aria-labelledby="app-notifications-heading"]'),
        'px-4 py-4 md:px-5 md:py-5',
      );
    });
  });

  describe('slim bar', () => {
    it('reads "Home" while the teams load', async () => {
      await open();
      accept();
      expect(main().querySelector('[role="status"]')).not.toBeNull();
      expect(barTitle()).toBe('Home');
    });

    it('reads "Home" once the home lists teams', async () => {
      await show([SAND_SHARKS]);
      expect(barTitle()).toBe('Home');
    });

    it('reads "Home" for a user with no team yet', async () => {
      await show([]);
      expect(barTitle()).toBe('Home');
    });

    it('is the first part of the tab title', async () => {
      await show([SAND_SHARKS]);
      expectBar(page, 'Home');
    });
  });

  describe('loading', () => {
    it('shows the skeleton and a polite status while the teams load, with no card', async () => {
      await open();
      accept();
      expect(text(main().querySelector('[role="status"]'))).toBe(
        'Loading your teams and registrations.',
      );
      expect(cards()).toHaveLength(0);
      expect(main().querySelector('main > div a, a[data-slot="button"]')).toBeNull();
      const placeholders = main().querySelectorAll('[data-slot="home-skeleton-card"]');
      expect(placeholders).toHaveLength(2);
    });

    describe('shapes', () => {
      const nextStepBlock = () => main().querySelector('[data-slot="home-skeleton-next-step"]');
      const listHeading = () => main().querySelector('[data-slot="home-skeleton-heading"]');
      const listCards = () => main().querySelectorAll('[data-slot="home-skeleton-card"]');
      const newUserCard = () => main().querySelector('[data-slot="home-skeleton-new-user-card"]');

      async function loadingWith(remembered: HomeShapeKind | null) {
        await open(NOW, remembered);
        accept();
        harness.detectChanges();
      }

      it('is the list shape when nothing is remembered: the Your teams heading and two cards, with no next-step block', async () => {
        await loadingWith(null);
        expect(nextStepBlock()).toBeNull();
        expect(listHeading()!.parentElement).toBe(
          main().querySelector('app-home-skeleton > div')!.firstElementChild,
        );
        expect(listCards()).toHaveLength(2);
        expect(newUserCard()).toBeNull();
      });

      it('keeps the shape it was created with when a change settles while it shows, so the page does not move', async () => {
        await loadingWith('nextStep');
        TestBed.inject(ChangesInFlight).begin()();
        expect(TestBed.inject(HomeShape).current()).toBeNull();
        harness.detectChanges();
        expect(nextStepBlock()).not.toBeNull();
      });

      it('is the list shape when the remembered shape is list', async () => {
        await loadingWith('list');
        expect(nextStepBlock()).toBeNull();
        expect(listCards()).toHaveLength(2);
      });

      it('puts the next-step block ahead of the heading and cards when the remembered shape is nextStep', async () => {
        await loadingWith('nextStep');
        const block = nextStepBlock();
        expect(block).not.toBeNull();
        expect(block!.compareDocumentPosition(listHeading()!)).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(listCards()).toHaveLength(2);
      });

      it('is one card, with no heading and no next-step block, when the remembered shape is new', async () => {
        await loadingWith('new');
        expect(newUserCard()).not.toBeNull();
        expect(main().querySelectorAll('[data-slot="home-skeleton-new-user-card"]')).toHaveLength(
          1,
        );
        expect(listHeading()).toBeNull();
        expect(listCards()).toHaveLength(0);
        expect(nextStepBlock()).toBeNull();
      });

      it('reads the new-user subtitle under the new shape, so the card does not move when the line wraps', async () => {
        await loadingWith('new');
        expect(text(main().querySelector('p.text-muted-foreground'))).toBe(
          'Your teams and registrations will show here.',
        );
      });

      it.each(['nextStep', 'list'] as const)(
        'reads the usual subtitle under the %s shape',
        async (shape) => {
          await loadingWith(shape);
          expect(text(main().querySelector('p.text-muted-foreground'))).toBe(
            'Your teams and registrations.',
          );
        },
      );

      it.each(['nextStep', 'list', 'new'] as const)(
        'keeps the status, no link, and one radius class for the %s shape',
        async (remembered) => {
          await loadingWith(remembered);
          expect(text(main().querySelector('[role="status"]'))).toBe(
            'Loading your teams and registrations.',
          );
          expect(main().querySelector('a')).toBeNull();
          const pieces = main().querySelectorAll('[class~="motion-safe:animate-pulse"]');
          expect(pieces.length).toBeGreaterThan(0);
          for (const radii of allRadiusClasses(pieces)) expect(radii).toHaveLength(1);
        },
      );
    });

    it('draws every placeholder with one radius class', async () => {
      await open();
      accept();
      const pieces = main().querySelectorAll('[class~="motion-safe:animate-pulse"]');
      expect(pieces.length).toBeGreaterThan(0);
      for (const radii of allRadiusClasses(pieces)) expect(radii).toHaveLength(1);
    });

    it('keeps the skeleton while the organizations are still loading, so "Run a league?" never arrives late', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.emit([SAND_SHARKS]);
      }
      await harness.fixture.whenStable();
      expect(text(main().querySelector('[role="status"]'))).toBe(
        'Loading your teams and registrations.',
      );
      expect(cards()).toHaveLength(0);
    });

    it('keeps the skeleton while the free agent rows are still loading, so the card never arrives late', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.emit([SAND_SHARKS]);
        if (subscription.name === 'organizations:listMine') subscription.emit([]);
      }
      await harness.fixture.whenStable();
      expect(text(main().querySelector('[role="status"]'))).toBe(
        'Loading your teams and registrations.',
      );
      expect(cards()).toHaveLength(0);
    });

    it('replaces the skeleton with the cards, and the status goes away', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES]);
      expect(main().querySelector('[role="status"]')).toBeNull();
      expect(main().querySelector('[data-slot="home-skeleton-card"]')).toBeNull();
      expect(cards()).toHaveLength(2);
    });
  });

  describe('the shape remembered for the next visit', () => {
    const remembered = () => TestBed.inject(HomeShape).current();

    async function leave() {
      await harness.navigateByUrl('/');
    }

    it('is nextStep when the home left is ready with a next step', async () => {
      await show([SAND_SHARKS, PAIR_OF_ACES]);
      expect(remembered()).toBeNull();
      await leave();
      expect(remembered()).toBe('nextStep');
    });

    it('is list when the home left is ready with no next step', async () => {
      await show([PAIR_OF_ACES]);
      await leave();
      expect(remembered()).toBe('list');
    });

    it('is list for a user whose only registration is a waiting free agent', async () => {
      await show([], [], undefined, [WAITING]);
      await leave();
      expect(remembered()).toBe('list');
    });

    it('is new for a user with no team whose only waiting registration has ended', async () => {
      await show([], [], undefined, [WAITING], NEXT_DATE);
      await leave();
      expect(remembered()).toBe('new');
    });

    it('is new when the home left is the new-user state', async () => {
      await show([]);
      await leave();
      expect(remembered()).toBe('new');
    });

    it('records nothing when the home is left while loading', async () => {
      await open();
      accept();
      await leave();
      expect(remembered()).toBeNull();
    });

    it('records nothing when the home is left while only part of it has loaded', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.emit([SAND_SHARKS]);
      }
      await harness.fixture.whenStable();
      await leave();
      expect(remembered()).toBeNull();
    });

    it('records nothing when the home is left in the failed state', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.fail(new Error('forced failure'));
      }
      await harness.fixture.whenStable();
      expect(page.querySelector('main [role="alert"]')).not.toBeNull();
      await leave();
      expect(remembered()).toBeNull();
    });

    it('records nothing when the user is signed out by the time the home is destroyed', async () => {
      await show([SAND_SHARKS]);
      auth.emitSession(null);
      await harness.fixture.whenStable();
      await leave();
      expect(remembered()).toBeNull();
    });
  });

  describe('offline', () => {
    const SIGNED_IN_BODY =
      "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";

    function setBrowserOnline(online: boolean) {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
      window.dispatchEvent(new Event(online ? 'online' : 'offline'));
      TestBed.tick();
    }

    afterEach(() => vi.restoreAllMocks());

    it.each([
      ['a kept session, whose queries wait on Convex accepting the token', false],
      ['a session Convex accepted, whose queries have not answered', true],
    ])('shows the signed-in not-saved view in main with %s', async (_name, accepted) => {
      await open();
      if (accepted) accept();
      setBrowserOnline(false);
      await harness.fixture.whenStable();

      expect(text(main().querySelector('h1'))).toBe("This page isn't saved on this device");
      expect(text(main().querySelector('p'))).toBe(SIGNED_IN_BODY);
      expect(main().querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      const retry = main().querySelector('a[data-slot="button"]');
      expect(text(retry)).toBe('Try again');
      expect(retry?.getAttribute('href')).toBe('/app');
      expect(
        main().querySelector('app-home-skeleton, [data-slot="home-skeleton-card"]'),
      ).toBeNull();
      expect(main().querySelector('[role="status"], [role="alert"]')).toBeNull();
      expect(main().querySelectorAll('h1')).toHaveLength(1);
    });

    it('sets the tab title and the slim bar to "Not saved on this device"', async () => {
      await open();
      accept();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(document.title).toBe('Not saved on this device | Omni League');
      expect(barTitle()).toBe('Not saved on this device');
    });

    it('keeps the view title over the route title when the page opens offline', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      await open();
      await harness.fixture.whenStable();
      TestBed.tick();
      await harness.fixture.whenStable();
      expect(main().textContent).toContain("This page isn't saved on this device");
      expect(document.title).toBe('Not saved on this device | Omni League');
      expect(barTitle()).toBe('Not saved on this device');
    });

    it('shows the skeleton while online, before online turns false', async () => {
      await open();
      accept();
      expect(main().querySelector('[data-slot="home-skeleton-card"]')).not.toBeNull();
      expect(main().textContent).not.toContain("This page isn't saved on this device");
    });

    it('waits for users.me no longer than the other five: it is not on the list', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name !== 'users:me') subscription.emit([]);
      }
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(main().textContent).not.toContain("This page isn't saved on this device");
      expect(text(main().querySelector('h1'))).toBe('Hi');
    });

    it('shows Home, not the view, when the page loaded online and then goes offline', async () => {
      await show([SAND_SHARKS]);
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(text(main().querySelector('h1'))).toBe('Hi, Tasha');
      expect(cards()).toHaveLength(1);
      expect(main().textContent).not.toContain("This page isn't saved on this device");
      expectBar(page, 'Home');
    });

    it('is replaced by Home when the connection returns, with the title and the bar back', async () => {
      await open();
      accept();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(main().textContent).toContain("This page isn't saved on this device");

      setBrowserOnline(true);
      for (const subscription of convex.activeSubscriptions) {
        const value = subscription.name === 'users:me' ? { name: 'Tasha Greene' } : [];
        subscription.emit(value);
      }
      await harness.fixture.whenStable();

      expect(text(main().querySelector('h1'))).toBe('Hi, Tasha');
      expect(main().textContent).not.toContain("This page isn't saved on this device");
      expect(document.title).toBe('Home | Omni League');
      expect(barTitle()).toBe('Home');
    });

    it('moves focus to main when the view held focus and Home replaces it', async () => {
      await open();
      accept();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      main().querySelector<HTMLElement>('h1')!.focus();

      setBrowserOnline(true);
      for (const subscription of convex.activeSubscriptions) {
        subscription.emit(subscription.name === 'users:me' ? { name: 'Tasha Greene' } : []);
      }
      await harness.fixture.whenStable();
      TestBed.tick();
      await harness.fixture.whenStable();

      expect(document.activeElement).toBe(main());
    });
  });

  describe('error', () => {
    it('keeps "Home" in the slim bar beside the failure alert', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.fail(new Error('Server Error'));
      }
      await harness.fixture.whenStable();
      expect(main().querySelector('[role="alert"]')).not.toBeNull();
      expect(barTitle()).toBe('Home');
    });

    it('shows the same alert when the free agent rows fail, and no team card', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') subscription.emit([SAND_SHARKS]);
        if (subscription.name === 'freeAgents:listMine') {
          subscription.fail(new Error('Server Error'));
        }
      }
      await harness.fixture.whenStable();
      const alert = main().querySelector('[role="alert"]');
      expect(text(alert)).toContain('Your teams and registrations could not be loaded.');
      expect(text(alert?.querySelector('a'))).toBe('Try again');
      expect(cards()).toHaveLength(0);
      expect(freeAgentSection()).toBeNull();
    });

    it('shows an alert with Try again in place of the cards, and keeps Notifications', async () => {
      await open();
      accept();
      for (const subscription of convex.activeSubscriptions) {
        if (subscription.name === 'teams:listMine') {
          subscription.fail(new Error('Server Error'));
        }
      }
      await harness.fixture.whenStable();
      expect(main().querySelector('[role="status"]')).toBeNull();
      const alert = main().querySelector('[role="alert"]');
      expect(text(alert)).toContain('Your teams and registrations could not be loaded.');
      expect(text(alert)).toContain('Check your connection.');
      expect(alert?.textContent).not.toContain('Server Error');
      const retry = alert?.querySelector('a');
      expect(text(retry)).toBe('Try again');
      expect(retry?.getAttribute('href')).toBe('/app');
      expect(cards()).toHaveLength(0);
      expect(
        main().querySelector('section[aria-labelledby="app-notifications-heading"]'),
      ).not.toBeNull();
    });
  });
});
