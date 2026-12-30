import { TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { RouterLink, type Routes } from '@angular/router';
import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../../core/data/convex';
import { appRouteTitle } from '../../shell/testing/app-route-title';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBadgeSize } from '../../ui/testing/badge';
import { expectBareCards } from '../../ui/testing/card';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { TournamentContext } from './tournament-context';
import { TournamentPage } from './tournament-page';
import {
  expectHomeSidebarInColumn,
  expectNotSavedView,
  setBrowserOnline,
} from './testing/offline-view';
import {
  COASTAL,
  Elsewhere,
  expectPageAndShellSubscriptions,
  forbiddenError,
  openAdmin,
  text,
  PUBLISHABLE_TYPES,
} from './testing/admin-harness';
import { buttonNamed } from './testing/press';
import {
  expectFeeLimitAlert,
  FEE_LIMIT_READERS,
  overFeeLimitRefusal,
} from './testing/over-fee-limit';
import {
  BILLING_PAUSES,
  expectNotActiveAlert,
  notActiveRefusal,
  billReaders,
} from './testing/billing-pauses';

const ROUTES: Routes = [
  {
    path: 'app/organizations/:orgSlug/tournaments/:tournamentSlug',
    title: appRouteTitle('organizations/:orgSlug/tournaments/:tournamentSlug'),
    component: TournamentPage,
  },
  { path: 'app/organizations/:slug', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'organizations/:orgSlug', component: Elsewhere },
];
const BASE = `/app/organizations/${COASTAL.slug}/tournaments`;
const URL = `${BASE}/winter-doubles-classic`;
const GET = 'tournaments:getForManagement';
const LIST_WAITLIST = 'waitlist:listForTournament';
const LIST_TEAMS = 'teams:listForTournamentOrganizer';
const BRACKET_SETUP = 'tournamentGames:getSetup';
const GET_POOLS = 'tournamentGames:getPools';
const GET_POOL_BRACKET = 'tournamentGames:getPoolBracket';
const PUBLISH = 'tournaments:publish';
const LIST_MINE = 'organizations:listMine';
const ARGS = { orgSlug: COASTAL.slug, tournamentSlug: 'winter-doubles-classic' };
const tokens = (value: string) => value.split(' ').sort();
const NO_WAITLIST = { rows: [], waitlistCount: 0 };
const NO_TEAMS = { rows: [], teamCount: 0 };
const team = (i: number, name: string, more: object = {}) => ({
  teamId: `tm_${i}`,
  name,
  captainName: `Captain ${i}`,
  rosterCount: 1,
  pendingInviteCount: 0,
  confirmed: false,
  reasons: [{ kind: 'players', text: 'Needs 1 more player' }],
  ...more,
});
const CONFIRMED = { rosterCount: 2, confirmed: true, reasons: [] };
const FOUR_TEAMS = {
  rows: [
    team(0, 'Dig Dynasty'),
    team(1, 'Net Results'),
    team(2, 'Sand Crabs', CONFIRMED),
    team(3, 'Sunrise Setters', { pendingInviteCount: 1 }),
  ],
  teamCount: 4,
};
const waiting = (i: number, teamName: string) => ({
  waitlistEntryId: `wl_${i}`,
  teamName,
  captainName: `Captain ${i}`,
  captainEmail: `captain${i}@example.com`,
  requestedAt: Date.UTC(2026, 9, 6 + i, 18),
});
const WAITLIST = {
  rows: [waiting(0, 'Late Lobsters'), waiting(1, 'Shore Thing')],
  waitlistCount: 2,
};

const DRAFT = {
  tournamentId: 'tn_winter',
  programId: 'pg_winter',
  organizationId: COASTAL.organizationId,
  role: 'admin',
  status: 'draft',
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 2v2 · Open',
  locations: [
    {
      name: 'Pelican Shoals Sand Courts',
      address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
    },
  ],
  startDate: '2027-01-16',
  endDate: '2027-01-17',
  registrationDeadline: '2027-01-09',
  minimumRosterSize: 2,
  maximumTeams: 16,
  sport: 'beachVolleyball',
  teamCount: 0,
  setsPerGame: 1,
  bracketCreated: false,
  pricesLocked: false,
  pricesAvailable: true,
  priceLimits: { floorCents: 200 },
};
const PUBLISHED = { ...DRAFT, status: 'published' };
const BILL_READERS = billReaders(`/app/organizations/${COASTAL.slug}/payments`);
const AS_ORGANIZER = { ...DRAFT, role: 'assigned' };
const POOLS_TOURNAMENT = { ...PUBLISHED, structure: 'pools', poolGamesCreated: false };
const POOLS_ANSWER = {
  confirmedCount: 0,
  unconfirmedCount: 0,
  pools: [],
  seeds: [],
  unassigned: [],
  gamesCreated: false,
  gamesCurrent: false,
  hasResult: false,
};
const POOL_BRACKET_ANSWER = {
  poolCount: 2,
  smallestPool: 3,
  gamesCreated: true,
  gamesWithoutResult: 3,
  ranked: [],
  bracketSeeds: [],
  bracket: null,
};
const SEEDS_ANSWER = { seeds: [], unconfirmedCount: 0, bracket: null };

describe('TournamentManagement', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(result?: unknown, url = URL, waitlist: unknown = NO_WAITLIST) {
    o = await openAdmin(ROUTES, url);
    page = o.page;
    o.acceptToken();
    await o.flush();
    if (result !== undefined) o.subscription(GET)!.emit(result);
    await o.flush();
    o.subscription(LIST_WAITLIST)?.emit(waitlist);
    await o.flush();
  }

  const main = () => page.querySelector('main')!;
  const publishButton = () =>
    [...main().querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')].find(
      (button) => text(button)?.startsWith('Publish'),
    ) ?? null;
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const dialogButton = (label: string) =>
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith(label),
    )!;
  const buttonLink = (label: string) =>
    [...main().querySelectorAll<HTMLAnchorElement>('a[data-slot="button"]')].find(
      (a) => text(a) === label,
    ) ?? null;
  const notice = () => page.querySelector<HTMLElement>('main [data-slot="alert"][role="status"]');
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const details = () =>
    [...page.querySelectorAll('dl > div')].map((row) => [
      text(row.querySelector('dt')),
      [...row.querySelectorAll('dd')].map(text),
    ]);

  async function pressPublish() {
    publishButton()!.click();
    await o.flush();
  }

  async function confirmAndPublish() {
    dialogButton('Publish tournament').click();
    await o.flush();
    o.convex.calls[0].resolve(null);
    o.subscription(GET)!.emit(PUBLISHED);
    await o.flush();
  }

  describe('the page', () => {
    it('asks tournaments.getForManagement with the route’s slugs once the token is accepted, and no admin count before it answers', async () => {
      o = await openAdmin(ROUTES, URL);
      expect(o.subscription(GET)).toBeUndefined();
      o.acceptToken();
      await o.flush();
      expect(o.subscription(GET)!.args).toEqual(ARGS);
      expect(o.subscription(LIST_WAITLIST)).toBeUndefined();
      const names = o.convex.activeSubscriptions.map((s) => s.name);
      expect(names.filter((name) => name.startsWith('tournaments:'))).toEqual([GET]);
      for (const count of ['leagues:publishedCount', 'memberships:staffCount']) {
        expect(names).not.toContain(count);
      }
    });

    it('an admin gets the admin sidebar, with Tournaments marked, and the admin counts', async () => {
      await open(DRAFT);
      expectPageAndShellSubscriptions(o.convex, [
        [GET, ARGS],
        [LIST_WAITLIST, ARGS],
        [LIST_TEAMS, ARGS],
        [BRACKET_SETUP, ARGS],
        [PUBLISHABLE_TYPES, {}],
      ]);
      const nav = page.querySelector('nav[aria-label="Coastal Bend Rec Club admin"]')!;
      expect(nav).not.toBeNull();
      expect(
        [...nav.querySelectorAll('a[aria-current]')].map((a) => [
          text(a),
          a.getAttribute('aria-current'),
        ]),
      ).toEqual([['Tournaments', 'true']]);
      expect(o.convex.activeSubscriptions.map((s) => s.name)).not.toContain(LIST_MINE);
    });

    it('loading: skeleton shapes and a polite status, in the shell', async () => {
      await open();
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the tournament.');
      expect(main().querySelector('h1')).toBeNull();
      expectSkeletonBoxes(main(), { 'rounded-md': 12 });
    });

    it('a null answer shows the not-found view', async () => {
      await open(null);
      expect(text(main().querySelector('h1'))).toBe('Page not found');
      expect(page.querySelector('app-not-found-view')).not.toBeNull();
    });

    it('a forbidden answer shows the no-access view for the tournament, with no sidebar and no organization data', async () => {
      await open();
      o.subscription(GET)!.fail(forbiddenError());
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('You can’t manage this tournament');
      expect(text(main().querySelector('h1 + p'))).toBe(
        'Only owners, admins, and the managers assigned to it can open it. If you should have access, ask an owner or admin to assign it to you.',
      );
      const link = main().querySelector<HTMLAnchorElement>('a[data-slot="button"]')!;
      expect([text(link), link.getAttribute('href')]).toEqual(['Go to your organizations', '/app']);
      expect(tokens(link.className)).toEqual(tokens(PRIMARY_BUTTON + ' mt-8'));
      expect(page.querySelector('app-admin-sidebar, app-league-sidebar')).toBeNull();
      expect(page.textContent).not.toContain('Winter Doubles Classic');
      expect(TestBed.inject(Title).getTitle()).toBe('No access | Omni League');
      expect(o.convex.activeSubscriptions.map((s) => s.name)).not.toContain(
        'memberships:staffCount',
      );
    });

    it('a failed query shows the server-error view, never the error message, and Try again keeps the page', async () => {
      await open();
      o.subscription(GET)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(page.querySelector('app-server-error-view')).not.toBeNull();
      expect(page.textContent).not.toContain('secret');
      expect(main().querySelector('a')?.getAttribute('href')).toBe(URL);
    });
  });

  describe('an assigned organizer', () => {
    beforeEach(() => open(AS_ORGANIZER));

    it('manages the tournament with Publish, and the breadcrumb leads to Your organizations, which they can open', () => {
      const links = [...main().querySelectorAll('nav[aria-label="Breadcrumb"] a')];
      expect(links.map(text)).toEqual(['Your organizations', 'Winter Doubles Classic']);
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/app', URL]);
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
      expect(text(publishButton())).toBe('Publish');
    });

    it('gets the organizer sidebar, listing their tournaments with this one marked, and none of the admin counts', async () => {
      const nav = page.querySelector('nav[aria-label="Coastal Bend Rec Club tournaments"]')!;
      expect(nav).not.toBeNull();
      expect(page.querySelector('app-admin-sidebar')).toBeNull();
      expect(o.subscription(LIST_MINE)?.args).toEqual({});
      expect(o.convex.activeSubscriptions.map((s) => s.name).sort()).toEqual(
        [
          GET,
          LIST_WAITLIST,
          LIST_TEAMS,
          BRACKET_SETUP,
          LIST_MINE,
          PUBLISHABLE_TYPES,
          'users:me',
          'users:me',
        ].sort(),
      );
      o.subscription(LIST_MINE)!.emit([
        {
          name: COASTAL.name,
          slug: COASTAL.slug,
          role: 'assigned',
          leagues: [],
          tournaments: [
            { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
            { name: 'Winter Doubles Classic', slug: 'winter-doubles-classic' },
          ],
        },
      ]);
      await o.flush();
      expect(
        [...nav.querySelectorAll('ul[aria-label="Your tournaments"] a')].map((a) => [
          text(a),
          a.getAttribute('href'),
          a.getAttribute('aria-current'),
        ]),
      ).toEqual([
        ['Gulf Coast Beach Open', `${BASE}/gulf-coast-beach-open`, null],
        ['Winter Doubles Classic', URL, 'page'],
      ]);
      expect(nav.textContent).not.toContain('Your leagues');
    });

    it('publishes with the same call an admin makes', async () => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      expect(calls()).toEqual([[PUBLISH, { tournamentId: 'tn_winter' }]]);
    });
  });

  describe('a draft', () => {
    beforeEach(() => open(DRAFT));

    it('has the breadcrumb organization, Tournaments, and the tournament as the current page, and one h1', () => {
      const links = [...main().querySelectorAll('nav[aria-label="Breadcrumb"] a')];
      expect(links.map(text)).toEqual([COASTAL.name, 'Tournaments', 'Winter Doubles Classic']);
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        `/app/organizations/${COASTAL.slug}`,
        BASE,
        URL,
      ]);
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, null, 'page']);
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
    });

    it('sets the title', () => {
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Winter Doubles Classic | Coastal Bend Rec Club | Omni League',
      );
    });

    it('shows Draft and the sport as badges, then the division', () => {
      const badges = [...main().querySelectorAll('h1 + div [data-slot="badge"]')];
      expect(badges.map((b) => [b.getAttribute('data-variant'), text(b)])).toEqual([
        ['outline', 'Draft'],
        ['muted', 'Beach volleyball'],
      ]);
      for (const badge of badges) expectBadgeSize(badge, 'default');
      expect(text(main().querySelector('[data-slot="tournament-division"]'))).toBe(
        'Coed · 2v2 · Open',
      );
    });

    it('lists the dates, deadline, team limits, and location with its address in a details card', () => {
      expect(text(page.querySelector('#details-heading'))).toBe('Details');
      expect(details()).toEqual([
        ['Dates', ['Jan 16 – Jan 17, 2027']],
        ['Registration closes', ['Jan 9, 2027']],
        ['Teams', ['Up to 16 teams', 'Teams of at least 2 players']],
        [
          'Location',
          ['Pelican Shoals Sand Courts2150 Pelican Shoals Dr, Corpus Christi, TX 78418'],
        ],
        ['Team price', ['None']],
        ['Player price', ['None']],
      ]);
      expectBareCards(main(), [
        'mt-6 overflow-hidden',
        'overflow-clip',
        'overflow-hidden',
        'overflow-hidden',
        'overflow-hidden',
      ]);
    });

    it('offers Publish as a primary button that opens a dialog, and no public page link', () => {
      const button = publishButton()!;
      expect(text(button)).toBe('Publish');
      expect(button.type).toBe('button');
      expect(button.getAttribute('data-slot')).toBe('button');
      expect(tokens(button.className)).toEqual(tokens(PRIMARY_BUTTON));
      expect(button.querySelector('ng-icon')?.getAttribute('name')).toBe('lucideGlobe');
      expect(buttonLink('View public page')).toBeNull();
    });

    it('offers Copy to a new tournament, an outline link to the Tournaments form with this web address in copyOf', () => {
      const link = buttonLink('Copy to a new tournament')!;
      expect(link.getAttribute('href')).toBe(
        `${BASE}?copyOf=winter-doubles-classic#create-tournament`,
      );
      expect(tokens(link.className)).toEqual(tokens(OUTLINE_BUTTON));
      expect(link.querySelector('ng-icon')?.getAttribute('name')).toBe('lucideCopy');
    });

    it('says it is a draft that only staff see, in a note with no role', () => {
      const alert = main().querySelector('[data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'This tournament is a draft',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Only your staff can see it. Publish it to put its page online.',
      );
    });
  });

  describe('a published tournament', () => {
    beforeEach(() => open(PUBLISHED));

    it('shows Published, no Publish button and no draft note', () => {
      expect(text(main().querySelector('[data-slot="badge"]'))).toBe('Published');
      expect(main().querySelector('[data-slot="badge"]')!.getAttribute('data-variant')).toBe(
        'secondary',
      );
      expect(publishButton()).toBeNull();
      expect(main().querySelector('[data-slot="alert"]')).toBeNull();
    });

    it('links to the public page, an outline button that carries the names for the page’s skeleton', () => {
      const link = buttonLink('View public page')!;
      expect(link.getAttribute('href')).toBe(
        `/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
      );
      expect(tokens(link.className)).toEqual(tokens(OUTLINE_BUTTON));
      const names = o.harness.fixture.debugElement
        .query(By.css('main a[href^="/organizations/"]'))
        .injector.get(RouterLink).state;
      expect(names).toEqual({
        organization: { slug: COASTAL.slug, name: COASTAL.name },
        tournament: { slug: 'winter-doubles-classic', name: 'Winter Doubles Classic' },
      });
    });
  });

  describe('the waitlist', () => {
    const PROMOTE = 'waitlist:promoteForTournament';
    const FULL = { ...PUBLISHED, maximumTeams: 4, teamCount: 4 };
    const ROOM = { ...PUBLISHED, maximumTeams: 6, teamCount: 4 };
    const rows = () => [...page.querySelectorAll<HTMLElement>('#waitlist-list > li')];
    const promoteButton = (team: string) =>
      [...page.querySelectorAll<HTMLButtonElement>('#waitlist button')].find(
        (button) => text(button) === `Promote ${team}`,
      );

    it('asks for the list only once the tournament has answered, and keeps the skeleton until the list answers', async () => {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      await o.flush();
      expect(o.subscription(LIST_WAITLIST)).toBeUndefined();
      o.subscription(GET)!.emit(FULL);
      await o.flush();
      expect(o.subscription(LIST_WAITLIST)!.args).toEqual(ARGS);
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the tournament.');
      expect(page.querySelector('#waitlist')).toBeNull();
      o.subscription(LIST_WAITLIST)!.emit(WAITLIST);
      await o.flush();
      expect(page.querySelector('#waitlist')).not.toBeNull();
    });

    it('empty: says when teams wait here', async () => {
      await open(FULL);
      const panel = page.querySelector('#waitlist');
      expect(text(panel?.querySelector('h2'))).toBe('Waitlist');
      expect(text(panel)).toContain(
        'No teams waiting When the tournament is full, teams that register wait here in the order they joined.',
      );
      expect(page.querySelector('[data-testid="waitlist-count"]')).toBeNull();
    });

    it('populated in a full tournament: the count, the no-room note, and each team oldest first with its position', async () => {
      await open(FULL, URL, WAITLIST);
      expect(text(page.querySelector('[data-testid="waitlist-count"]'))).toBe('2 waiting');
      expect(text(page.querySelector('#waitlist [data-slot="alert"]'))).toBe(
        'The tournament is full Raise the maximum teams to promote a waiting team.',
      );
      expect(page.querySelector('#waitlist-list')?.tagName).toBe('OL');
      expect(rows().map((row) => text(row.querySelector('h3')))).toEqual([
        'Late Lobsters',
        'Shore Thing',
      ]);
      const first = rows()[0];
      expect(text(first)).toContain('Position 1');
      expect(text(first)).toContain('Captain: Captain 0');
      expect(first.querySelector('a')?.getAttribute('href')).toBe('mailto:captain0@example.com');
      expect(text(first)).toContain('Joined Oct 6, 2026');
      expect(tokens(promoteButton('Late Lobsters')!.className)).toEqual(tokens(OUTLINE_BUTTON));
    });

    it('with room while teams wait: says to promote to fill the places', async () => {
      await open(ROOM, URL, WAITLIST);
      expect(text(page.querySelector('#waitlist [data-slot="alert"]'))).toBe(
        'Room for 2 more teams While teams are waiting, new teams still join the waitlist, so promote to fill the places.',
      );
    });

    it('is an h2 section between the teams and the bracket', async () => {
      await open(FULL, URL, WAITLIST);
      const headings = [...main().querySelectorAll('section > div > h2, section > h2')].map(text);
      expect(headings.slice(0, 4)).toEqual(['Details', 'Teams', 'Waitlist', 'Seeds and bracket']);
    });

    it('once the bracket is created: no Promote buttons, and a note that says why', async () => {
      await open({ ...ROOM, bracketCreated: true }, URL, WAITLIST);
      expect(rows().map((row) => text(row.querySelector('h3')))).toEqual([
        'Late Lobsters',
        'Shore Thing',
      ]);
      expect(promoteButton('Late Lobsters')).toBeUndefined();
      expect(page.querySelectorAll('#waitlist button')).toHaveLength(0);
      expect(text(page.querySelector('#waitlist [data-slot="alert"]'))).toBe(
        'The bracket is created Waiting teams cannot be promoted now.',
      );
    });

    it('promote: sends the entry, shows the pending label, then the promoted status, focused', async () => {
      await open(ROOM, URL, WAITLIST);
      promoteButton('Late Lobsters')!.click();
      await o.flush();
      expect(calls()).toEqual([[PROMOTE, { waitlistEntryId: 'wl_0' }]]);
      const pending = [...page.querySelectorAll('#waitlist button')][0];
      expect(text(pending)).toBe('Promoting… Late Lobsters');
      expect(pending?.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(pending);
      o.convex.calls[0].resolve({ teamId: 'tm_late', teamCount: 5, maxTeams: 6 });
      await o.flush();
      const status = page.querySelector<HTMLElement>(
        '#waitlist [role="status"][data-slot="alert"]',
      );
      expect(text(status)).toBe(
        'Late Lobsters is a team now. Captain 0 is its captain and can invite players. The tournament has 5 of 6 teams.',
      );
      expect(document.activeElement).toBe(status);
    });

    it('promote refused for no room: the destructive alert, focused', async () => {
      await open(FULL, URL, WAITLIST);
      promoteButton('Shore Thing')!.click();
      await o.flush();
      o.convex.calls[0].reject(
        new ConvexError({
          code: 'noRoom',
          message: 'The tournament is full. Raise the maximum teams first.',
        }),
      );
      await o.flush();
      const alert = page.querySelector<HTMLElement>('#waitlist [role="alert"]');
      expect(text(alert)).toBe(
        'Shore Thing could not be promoted. The tournament is full. Raise the maximum teams first.',
      );
      expect(alert?.className).toContain('text-destructive');
      expect(document.activeElement).toBe(alert);
    });

    it('promote refused while the organization takes no payments: the alert says so, focused', async () => {
      await open(ROOM, URL, WAITLIST);
      promoteButton('Late Lobsters')!.click();
      await o.flush();
      o.convex.calls[0].reject(
        new ConvexError({
          code: 'payments_unavailable',
          organizationName: 'Coastal Bend Rec Club',
        }),
      );
      await o.flush();
      const alert = page.querySelector<HTMLElement>('#waitlist [role="alert"]');
      expect(text(alert)).toBe(
        "Late Lobsters could not be promoted. Coastal Bend Rec Club isn't taking payments right now, so teams can't be moved into this tournament.",
      );
      expect(document.activeElement).toBe(alert);
    });

    describe.each(BILLING_PAUSES)('while $pause', ({ refusal, expectAlert }) => {
      it.each(BILL_READERS)(
        'promote refused says what ends it to $reader',
        async ({ role, paymentsPath, asksOwner }) => {
          await open({ ...ROOM, role }, URL, WAITLIST);
          promoteButton('Late Lobsters')!.click();
          await o.flush();
          o.convex.calls[0].reject(refusal());
          await o.flush();
          expectAlert(page.querySelector('#waitlist [role="alert"]'), {
            title: 'Late Lobsters could not be promoted.',
            paymentsPath,
            asksOwner,
          });
        },
      );
    });

    it.each(FEE_LIMIT_READERS)(
      'promote refused over the billed fee cap tells $reader what lifts it',
      async ({ role, lift, says, linked }) => {
        await open({ ...ROOM, role }, URL, WAITLIST);
        promoteButton('Late Lobsters')!.click();
        await o.flush();
        o.convex.calls[0].reject(overFeeLimitRefusal(lift));
        await o.flush();
        expectFeeLimitAlert(page.querySelector('#waitlist [role="alert"]'), {
          title: 'Late Lobsters could not be promoted.',
          says,
          paymentsPath: linked ? `/app/organizations/${COASTAL.slug}/payments` : null,
        });
        expect(promoteButton('Late Lobsters')).toBeDefined();
      },
    );

    it('offline: a press shows the offline alert and sends nothing', async () => {
      await open(ROOM, URL, WAITLIST);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      const button = promoteButton('Late Lobsters')!;
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      await o.flush();
      expect(text(page.querySelector('#waitlist [role="alert"]'))).toBe(
        "You're offline. Nothing was sent. Late Lobsters is still waiting. Try again when you’re connected.",
      );
      expect(calls()).toEqual([]);
      vi.restoreAllMocks();
      window.dispatchEvent(new Event('online'));
    });

    it('a failed list shows an alert in its panel and keeps the rest of the page', async () => {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      await o.flush();
      o.subscription(GET)!.emit(FULL);
      await o.flush();
      o.subscription(LIST_WAITLIST)!.fail(new Error('network'));
      await o.flush();
      expect(text(page.querySelector('#waitlist [role="alert"]'))).toContain(
        'The waitlist could not be loaded.',
      );
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
    });
  });

  describe('the teams', () => {
    const section = () => page.querySelector<HTMLElement>('#teams')!;
    const rows = () => [...section().querySelectorAll<HTMLElement>('#teams-list > li')];
    const teamCount = () => section().querySelector('[data-slot="team-count"]');
    const FULL = { ...PUBLISHED, maximumTeams: 4, teamCount: 4 };

    afterEach(() => vi.restoreAllMocks());

    async function answerTeams(answer: unknown) {
      o.subscription(LIST_TEAMS)!.emit(answer);
      await o.flush();
    }

    it('asks only once the tournament has answered, with the route’s slugs, and the page shows while the teams load', async () => {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      await o.flush();
      expect(o.subscription(LIST_TEAMS)).toBeUndefined();
      o.subscription(GET)!.emit({ ...PUBLISHED, teamCount: 4 });
      await o.flush();
      expect(o.subscription(LIST_TEAMS)!.args).toEqual(ARGS);
      o.subscription(LIST_WAITLIST)!.emit(NO_WAITLIST);
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
      expect(text(section().querySelector('[role="status"]'))).toBe('Loading the teams.');
      expect(section().querySelectorAll('[data-slot="teams-skeleton-row"]')).toHaveLength(4);
      expect(page.querySelector('#waitlist')).not.toBeNull();
      expect(buttonNamed(page, 'Edit details')).toBeDefined();
    });

    it('is not asked for a refused caller', async () => {
      await open();
      o.subscription(GET)!.fail(forbiddenError());
      await o.flush();
      expect(o.subscription(LIST_TEAMS)).toBeUndefined();
    });

    it('is not asked for an unknown web address', async () => {
      await open(null);
      expect(o.subscription(LIST_TEAMS)).toBeUndefined();
    });

    it('is a section between Prices and the Waitlist, with the count, and each team a link to its page', async () => {
      await open({ ...PUBLISHED, teamCount: 4 });
      await answerTeams(FOUR_TEAMS);
      const ids = [...main().querySelectorAll('section')].map(
        (el) => el.id || el.getAttribute('aria-labelledby'),
      );
      expect(ids.slice(0, 4)).toEqual(['details-heading', 'prices-heading', 'teams', 'waitlist']);
      expect(text(teamCount())).toBe('4 of 16 teams');
      expect(rows().map((row) => text(row.querySelector('h3 a')))).toEqual([
        'Dig Dynasty',
        'Net Results',
        'Sand Crabs',
        'Sunrise Setters',
      ]);
      expect(rows().map((row) => row.querySelector('h3 a')?.getAttribute('href'))).toEqual([
        '/app/teams/tm_0',
        '/app/teams/tm_1',
        '/app/teams/tm_2',
        '/app/teams/tm_3',
      ]);
      expect(rows().map((row) => text(row.querySelector('[data-slot="roster"]')))).toEqual([
        '1 of 2 players · 1 more needed',
        '1 of 2 players · 1 more needed',
        '2 of 2 players',
        '1 of 2 players · 1 more needed',
      ]);
      expect(rows().map((row) => text(row.querySelector('[data-slot="badge"]')) ?? null)).toEqual([
        'Not confirmed',
        'Not confirmed',
        'Confirmed',
        'Not confirmed',
      ]);
      expect(text(section().querySelector('[data-testid="confirmed-count"]'))).toBe(
        '1 of 4 teams confirmed',
      );
      expect(text(rows()[3].querySelector('[data-slot="invites"]'))).toBe('1 pending invite');
    });

    it('lists a full tournament’s teams while the Waitlist lists the team that waits', async () => {
      await open(FULL, URL, WAITLIST);
      await answerTeams(FOUR_TEAMS);
      expect(text(teamCount())).toBe('4 of 4 teams');
      expect(rows()).toHaveLength(4);
      expect(page.querySelectorAll('#waitlist-list > li')).toHaveLength(2);
    });

    it('says teams appear when captains register them, for a published tournament with none', async () => {
      await open(PUBLISHED);
      await answerTeams(NO_TEAMS);
      expect([...section().querySelectorAll('p')].map(text)).toEqual([
        'No teams yet',
        'Teams appear here when captains register them.',
      ]);
      expect(teamCount()).toBeNull();
    });

    it('says teams can register once a draft is published, for a draft with none', async () => {
      await open(DRAFT);
      await answerTeams(NO_TEAMS);
      expect([...section().querySelectorAll('p')].map(text)).toEqual([
        'No teams yet',
        'Teams can register once the tournament is published.',
      ]);
      expect(teamCount()).toBeNull();
    });

    it('adds a team that registers, and updates a roster, in name order with no reload', async () => {
      await open({ ...PUBLISHED, teamCount: 4 });
      await answerTeams(FOUR_TEAMS);
      await answerTeams({
        rows: [
          FOUR_TEAMS.rows[0],
          FOUR_TEAMS.rows[1],
          team(4, 'Pelican Posse'),
          team(2, 'Sand Crabs', { ...CONFIRMED, rosterCount: 3 }),
          FOUR_TEAMS.rows[3],
        ].sort((a, b) => a.name.localeCompare(b.name)),
        teamCount: 5,
      });
      expect(text(teamCount())).toBe('5 of 16 teams');
      expect(rows().map((row) => text(row.querySelector('h3 a')))).toEqual([
        'Dig Dynasty',
        'Net Results',
        'Pelican Posse',
        'Sand Crabs',
        'Sunrise Setters',
      ]);
      expect(text(rows()[3].querySelector('[data-slot="roster"]'))).toBe('3 players · minimum 2');
      expect(text(rows()[3].querySelector('[data-slot="badge"]'))).toBe('Confirmed');
    });

    it('a failed answer shows its own error with Try again, and the rest of the page stays', async () => {
      await open(PUBLISHED);
      o.subscription(LIST_TEAMS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(section().querySelector('[role="alert"]'))).toContain(
        'The teams could not be loaded.',
      );
      expect(section().textContent).not.toContain('secret');
      expect(section().querySelector('a')?.getAttribute('href')).toBe(URL);
      expect(page.querySelector('app-server-error-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
      expect(page.querySelector('#waitlist')).not.toBeNull();
    });

    it('offline before the first answer shows the line in place of the skeleton, and the page stays', async () => {
      await open({ ...PUBLISHED, teamCount: 4 });
      setBrowserOnline(false);
      await o.flush();
      expect(text(section().querySelector('[data-slot="offline-line"]'))).toBe(
        "The teams show when you're connected.",
      );
      expect(section().querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
    });

    it('keeps the teams of an answer that arrived online when the device goes offline', async () => {
      await open({ ...PUBLISHED, teamCount: 4 });
      await answerTeams(FOUR_TEAMS);
      setBrowserOnline(false);
      await o.flush();
      expect(section().querySelector('[data-slot="offline-line"]')).toBeNull();
      expect(rows()).toHaveLength(4);
    });
  });

  describe('Copy to a new tournament on a published tournament', () => {
    it('is offered too, and goes to the same form', async () => {
      await open(PUBLISHED);
      expect(buttonLink('Copy to a new tournament')!.getAttribute('href')).toBe(
        `${BASE}?copyOf=winter-doubles-classic#create-tournament`,
      );
    });
  });

  describe('who sees Copy to a new tournament', () => {
    it('shows it to an admin', async () => {
      await open(DRAFT);
      expect(buttonLink('Copy to a new tournament')).not.toBeNull();
    });

    it('leaves it out for a manager on a draft', async () => {
      await open(AS_ORGANIZER);
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
      expect(buttonLink('Copy to a new tournament')).toBeNull();
      expect(publishButton()).not.toBeNull();
    });

    it('leaves it out for a manager on a published tournament', async () => {
      await open({ ...AS_ORGANIZER, status: 'published' });
      expect(buttonLink('View public page')).not.toBeNull();
      expect(buttonLink('Copy to a new tournament')).toBeNull();
    });
  });

  describe('the confirmation', () => {
    beforeEach(() => open(DRAFT));

    it('opens an alert dialog titled for the tournament, with focus on Cancel and nothing sent', async () => {
      await pressPublish();
      const box = dialog()!;
      expect(box.getAttribute('aria-modal')).toBe('true');
      expect(text(box.querySelector('h2'))).toBe('Publish Winter Doubles Classic?');
      expect(text(box.querySelector('[data-slot="alert-dialog-description"]'))).toBe(
        'Its page will be public. Tournaments can’t be unpublished yet.',
      );
      const [cancel, publish] = [...box.querySelectorAll('button')];
      expect([text(cancel), text(publish)]).toEqual(['Cancel', 'Publish tournament']);
      expect(tokens(cancel.className)).toEqual(tokens(OUTLINE_BUTTON));
      expect(tokens(publish.className)).toEqual(tokens(PRIMARY_BUTTON));
      expect(document.activeElement).toBe(cancel);
      expect(calls()).toEqual([]);
      expect(page.querySelector('app-tournament-management')?.hasAttribute('inert')).toBe(true);
    });

    it('Cancel closes it, sends nothing, keeps the draft, and returns focus to Publish', async () => {
      await pressPublish();
      dialogButton('Cancel').click();
      await o.flush();
      expect(dialog()).toBeNull();
      expect(calls()).toEqual([]);
      expect(document.activeElement).toBe(publishButton());
      expect(notice()).toBeNull();
      expect(page.querySelector('app-tournament-management')?.hasAttribute('inert')).toBe(false);
    });

    it('Escape closes it the same way', async () => {
      await pressPublish();
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await o.flush();
      expect(dialog()).toBeNull();
      expect(calls()).toEqual([]);
      expect(document.activeElement).toBe(publishButton());
    });
  });

  describe('publishing', () => {
    beforeEach(() => open(DRAFT));

    it('calls tournaments.publish with the id; the button reads Publishing… and Cancel and Escape do nothing meanwhile', async () => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      expect(calls()).toEqual([[PUBLISH, { tournamentId: 'tn_winter' }]]);
      const busy = dialogButton('Publishing');
      expect(text(busy)).toBe('Publishing…');
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      dialogButton('Cancel').click();
      busy.click();
      await o.flush();
      expect(calls()).toHaveLength(1);
      expect(dialog()).not.toBeNull();
    });

    it('closes the dialog, shows Published, and announces it in a status that takes focus, with a link to the page', async () => {
      await pressPublish();
      await confirmAndPublish();
      expect(dialog()).toBeNull();
      expect(publishButton()).toBeNull();
      expect(text(main().querySelector('[data-slot="badge"]'))).toBe('Published');
      const region = notice()!;
      expect(region.getAttribute('role')).toBe('status');
      expect(text(region.querySelector('[data-slot="alert-title"]'))).toBe(
        'Winter Doubles Classic is published.',
      );
      expect(text(region.querySelector('[data-slot="alert-description"]'))).toBe(
        'Its page is public now. View public page',
      );
      expect(region.querySelector('a')!.getAttribute('href')).toBe(
        `/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
      );
      expect(document.activeElement).toBe(region);
      expect(page.querySelector('app-tournament-management')?.hasAttribute('inert')).toBe(false);
    });

    it('a refusal because production keeps tournaments closed says so in the open dialog, with focus on it', async () => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      o.convex.calls[0].reject(new ConvexError({ code: 'program_type_not_open' }));
      await o.flush();
      const alert = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The tournament could not be published.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        "Tournaments can't be published yet. Registration for tournaments opens once online payments for them are ready.",
      );
      expect(document.activeElement).toBe(alert);
      expect(text(main().querySelector('[data-slot="badge"]'))).toBe('Draft');
    });

    it.each([
      [
        'a price',
        {
          field: 'teamPrice',
          code: 'priceBelowMinimum',
          message: 'Use $0 for no team price, or at least $4.50.',
        },
        'Team price: Use $0 for no team price, or at least $4.50. Edit the prices, then publish.',
      ],
      [
        'the payment settings',
        { code: 'fee_settings_unset' },
        "Payment settings aren't ready, so the tournament stays a draft. Try again later.",
      ],
    ])('a refusal over %s names it, not the connection', async (_, data, why) => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      o.convex.calls[0].reject(new ConvexError(data));
      await o.flush();
      const alert = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(why);
      expect(document.activeElement).toBe(alert);
    });

    describe.each(BILLING_PAUSES)('while $pause', ({ refusal, expectAlert }) => {
      it.each(BILL_READERS)(
        'a refusal says what ends it to $reader',
        async ({ role, paymentsPath, asksOwner }) => {
          o.subscription(GET)!.emit({ ...DRAFT, role });
          await o.flush();
          await pressPublish();
          dialogButton('Publish tournament').click();
          await o.flush();
          o.convex.calls[0].reject(refusal());
          await o.flush();
          expectAlert(dialog()!.querySelector('[role="alert"]'), {
            title: 'The tournament could not be published.',
            paymentsPath,
            asksOwner,
          });
        },
      );
    });

    it.each(BILL_READERS)(
      'while the Stripe account takes no payments, a refusal tells $reader what to do',
      async ({ role, paymentsPath, asksOwner }) => {
        o.subscription(GET)!.emit({ ...DRAFT, role });
        await o.flush();
        await pressPublish();
        dialogButton('Publish tournament').click();
        await o.flush();
        o.convex.calls[0].reject(notActiveRefusal(paymentsPath));
        await o.flush();
        expectNotActiveAlert(dialog()!.querySelector('[role="alert"]'), {
          title: 'The tournament could not be published.',
          paymentsPath,
          asksOwner,
        });
      },
    );

    it('a failure shows the destructive alert in the open dialog with focus on it, and the draft stays', async () => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      o.convex.calls[0].reject(new Error('Server Error: secret'));
      await o.flush();
      const alert = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The tournament could not be published.',
      );
      expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
        'Check your connection and try again.',
      );
      expect(document.activeElement).toBe(alert);
      expect(page.textContent + dialog()!.textContent).not.toContain('secret');
      expect(text(main().querySelector('[data-slot="badge"]'))).toBe('Draft');
      dialogButton('Publish tournament').click();
      await o.flush();
      expect(calls()).toHaveLength(2);
    });

    it('a refusal from the adapter at call time shows the offline alert and the tournament stays a draft', async () => {
      await pressPublish();
      dialogButton('Publish tournament').click();
      await o.flush();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(dialog()!.querySelector('[data-slot="alert"]'))).toBe(
        "You're offline. Nothing was sent. The tournament is still a draft. Try again when you're connected.",
      );
    });

    afterEach(() => vi.restoreAllMocks());

    it('offline, the button looks disabled but stays focusable, and a press sends nothing', async () => {
      await pressPublish();
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      const button = dialogButton('Publish tournament');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(false);
      button.click();
      await o.flush();
      expect(calls()).toEqual([]);
      expect(text(dialog()!.querySelector('[data-slot="alert"]'))).toContain(
        "You're offline. Nothing was sent.",
      );
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    async function openOffline() {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      setBrowserOnline(false);
      await o.flush();
    }

    async function reconnectWith(result: unknown) {
      setBrowserOnline(true);
      o.subscription(GET)!.emit(result);
      await o.flush();
      o.subscription(LIST_WAITLIST)!.emit(NO_WAITLIST);
      await o.flush();
    }

    it('shows the signed-in not-saved view with Try again to the tournament, in place of the loading view, once online turns false before the tournament answers', async () => {
      await openOffline();
      expectNotSavedView(page, URL);
    });

    it('shows the Home sidebar in place of the skeleton, and sets the title and the slim bar', async () => {
      await openOffline();
      expectHomeSidebarInColumn(page);
      expectBar(page, 'Not saved on this device');
    });

    it('keeps the loading view and the sidebar skeleton while online is still true', async () => {
      o = await openAdmin(ROUTES, URL);
      page = o.page;
      o.acceptToken();
      await o.flush();
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the tournament.');
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('[data-slot="sidebar-head-skeleton"]')).not.toBeNull();
    });

    it('is replaced by the tournament when the connection returns, with the admin sidebar and the tournament title', async () => {
      await openOffline();
      await reconnectWith(DRAFT);
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
      expectBar(page, 'Winter Doubles Classic', 'Winter Doubles Classic');
      expect(document.title).toBe('Winter Doubles Classic | Coastal Bend Rec Club | Omni League');
    });

    it('moves focus to main when the view held focus and the tournament replaces it', async () => {
      await openOffline();
      main().querySelector<HTMLElement>('h1')!.focus();
      await reconnectWith(DRAFT);
      expect(document.activeElement).toBe(main());
    });

    it('shows the same view and Home sidebar to an assigned organizer, then their own sidebar when the connection returns', async () => {
      await openOffline();
      expectNotSavedView(page, URL);
      expectHomeSidebarInColumn(page);
      await reconnectWith(AS_ORGANIZER);
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('app-admin-sidebar')).toBeNull();
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club tournaments',
      );
    });

    describe('once the tournament has answered and the waitlist has not', () => {
      type Answer = NonNullable<ReturnType<Opened['subscription']>>;

      async function openWaitlistHeld(result: unknown = DRAFT) {
        o = await openAdmin(ROUTES, URL);
        page = o.page;
        o.acceptToken();
        await o.flush();
        o.subscription(GET)!.emit(result);
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
      }

      async function reconnectAndAnswerWaitlist() {
        setBrowserOnline(true);
        o.subscription(LIST_WAITLIST)!.emit(NO_WAITLIST);
        await o.flush();
      }

      it('shows the signed-in not-saved view with Try again to the tournament, in place of the loading view', async () => {
        await openWaitlistHeld();
        expectNotSavedView(page, URL);
        expect(o.subscription(LIST_WAITLIST)).toBeDefined();
      });

      it('shows the Home sidebar in place of the skeleton, and sets the title and the slim bar', async () => {
        await openWaitlistHeld();
        expectHomeSidebarInColumn(page);
        expectBar(page, 'Not saved on this device');
        expect(document.title).toBe('Not saved on this device | Omni League');
      });

      it('shows the same view and Home sidebar to an assigned organizer', async () => {
        await openWaitlistHeld(AS_ORGANIZER);
        expectNotSavedView(page, URL);
        expectHomeSidebarInColumn(page);
      });

      it('keeps the loading view while online is still true', async () => {
        o = await openAdmin(ROUTES, URL);
        page = o.page;
        o.acceptToken();
        await o.flush();
        o.subscription(GET)!.emit(DRAFT);
        await o.flush();
        expect(text(main().querySelector('[role="status"]'))).toBe('Loading the tournament.');
        expect(page.querySelector('app-not-saved-view')).toBeNull();
      });

      it('is replaced by the tournament when the connection returns and the waitlist answers, with its own title, slim bar, and sidebar', async () => {
        await openWaitlistHeld();
        await reconnectAndAnswerWaitlist();
        expect(page.querySelector('app-not-saved-view')).toBeNull();
        expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
        expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
          'Coastal Bend Rec Club admin',
        );
        expectBar(page, 'Winter Doubles Classic', 'Winter Doubles Classic');
        expect(document.title).toBe('Winter Doubles Classic | Coastal Bend Rec Club | Omni League');
      });

      it('moves focus to main when the view held focus and the waitlist answers', async () => {
        await openWaitlistHeld();
        main().querySelector<HTMLElement>('h1')!.focus();
        await reconnectAndAnswerWaitlist();
        expect(document.activeElement).toBe(main());
      });

      it.each([
        [
          'forbidden',
          (answer: Answer) => answer.fail(forbiddenError()),
          'You can’t manage this tournament',
        ],
        ['unknown', (answer: Answer) => answer.emit(null), 'Page not found'],
        [
          'failed',
          (answer: Answer) => answer.fail(new Error('Server Error: secret')),
          'This page is temporarily unavailable',
        ],
      ])(
        'shows the %s view and not the not-saved view when the tournament is refused offline',
        async (_name, answer, heading) => {
          o = await openAdmin(ROUTES, URL);
          page = o.page;
          o.acceptToken();
          await o.flush();
          answer(o.subscription(GET)!);
          await o.flush();
          setBrowserOnline(false);
          await o.flush();
          expect(page.querySelector('app-not-saved-view')).toBeNull();
          expect(text(main().querySelector('h1'))).toBe(heading);
          expect(o.subscription(LIST_WAITLIST)).toBeUndefined();
        },
      );

      it('keeps the page with the Waitlist panel error alert when the list failed and the device then goes offline', async () => {
        o = await openAdmin(ROUTES, URL);
        page = o.page;
        o.acceptToken();
        await o.flush();
        o.subscription(GET)!.emit(DRAFT);
        await o.flush();
        o.subscription(LIST_WAITLIST)!.fail(new Error('network'));
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
        expect(page.querySelector('app-not-saved-view')).toBeNull();
        expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
        expect(text(page.querySelector('#waitlist [role="alert"]'))).toContain(
          'The waitlist could not be loaded.',
        );
      });
    });

    it('keeps the tournament and its sidebar when it loaded online and the device then goes offline', async () => {
      await open(DRAFT);
      setBrowserOnline(false);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
    });

    it('keeps the no-access view when the tournament was refused and the device then goes offline', async () => {
      await open();
      o.subscription(GET)!.fail(forbiddenError());
      await o.flush();
      setBrowserOnline(false);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('You can’t manage this tournament');
    });

    describe('once the page is ready and a panel has not answered', () => {
      const SEEDS_LINE = "The seeds and bracket show when you're connected.";
      const POOLS_LINE = "The pools show when you're connected.";
      const BRACKET_LINE = "The bracket shows when you're connected.";
      const lineIn = (id: string) => text(page.querySelector(`#${id} [data-slot="offline-line"]`));
      const skeletonIn = (id: string) => page.querySelector(`#${id} [data-slot="skeleton"]`);
      const context = () => o.harness.routeDebugElement!.injector.get(TournamentContext);

      async function openReady(result: unknown) {
        await open(result);
        setBrowserOnline(false);
        await o.flush();
      }

      it('shows the Seeds and bracket line for an elimination tournament, and the page keeps its content', async () => {
        await openReady(PUBLISHED);
        expect(lineIn('bracket')).toBe(SEEDS_LINE);
        expect(skeletonIn('bracket')).toBeNull();
        expect(page.querySelector('app-not-saved-view')).toBeNull();
        expect(text(main().querySelector('h1'))).toBe('Winter Doubles Classic');
        expect(page.querySelector('#waitlist')).not.toBeNull();
        expect(buttonNamed(page, 'Edit details')).toBeDefined();
        expect(page.querySelector('#pools')).toBeNull();
        expect(page.querySelector('#pool-bracket')).toBeNull();
      });

      it('shows the same line to an assigned organizer', async () => {
        await openReady({ ...AS_ORGANIZER, status: 'published' });
        expect(lineIn('bracket')).toBe(SEEDS_LINE);
      });

      it('shows the skeletons while online is still true', async () => {
        await open(PUBLISHED);
        expect(lineIn('bracket')).toBeUndefined();
        expect(skeletonIn('bracket')).not.toBeNull();
      });

      it('shows the Pools and Bracket lines for a Pools, then bracket tournament, each following its own query', async () => {
        await openReady(POOLS_TOURNAMENT);
        expect(lineIn('pools')).toBe(POOLS_LINE);
        expect(lineIn('pool-bracket')).toBe(BRACKET_LINE);
        expect(page.querySelector('#bracket')).toBeNull();
      });

      it('shows the Pools line beside the Bracket content when only the pools are unanswered', async () => {
        await open(POOLS_TOURNAMENT);
        o.subscription(GET_POOL_BRACKET)!.emit(POOL_BRACKET_ANSWER);
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
        expect(lineIn('pools')).toBe(POOLS_LINE);
        expect(lineIn('pool-bracket')).toBeUndefined();
        expect(text(page.querySelector('#pool-bracket [data-slot="create-reason"]'))).toBe(
          '3 pool games still need a confirmed result.',
        );
      });

      it('shows the Bracket line beside the Pools content when only the bracket is unanswered', async () => {
        await open(POOLS_TOURNAMENT);
        o.subscription(GET_POOLS)!.emit(POOLS_ANSWER);
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
        expect(lineIn('pool-bracket')).toBe(BRACKET_LINE);
        expect(lineIn('pools')).toBeUndefined();
        expect(page.querySelector('#pools [data-slot="empty"]')).not.toBeNull();
      });

      it('leaves the Bracket view loading, not offline, for a Pools, then bracket tournament', async () => {
        await openReady(POOLS_TOURNAMENT);
        expect(context().pools()).toEqual({ status: 'offline' });
        expect(context().poolBracket()).toEqual({ status: 'offline' });
        expect(context().bracket()).toEqual({ status: 'loading' });
      });

      it('leaves the Pools and Pools bracket views loading, not offline, for an elimination tournament', async () => {
        await openReady(PUBLISHED);
        expect(context().bracket()).toEqual({ status: 'offline' });
        expect(context().pools()).toEqual({ status: 'loading' });
        expect(context().poolBracket()).toEqual({ status: 'loading' });
      });

      it('shows the error alert, not the line, when the query failed', async () => {
        await open(PUBLISHED);
        o.subscription(BRACKET_SETUP)!.fail(new Error('Server Error: secret'));
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
        expect(lineIn('bracket')).toBeUndefined();
        expect(text(page.querySelector('#bracket [role="alert"]'))).toContain(
          'The seeds could not be loaded.',
        );
      });

      it('shows the content of an answer that arrived online', async () => {
        await open(PUBLISHED);
        o.subscription(BRACKET_SETUP)!.emit(SEEDS_ANSWER);
        await o.flush();
        setBrowserOnline(false);
        await o.flush();
        expect(lineIn('bracket')).toBeUndefined();
        expect(page.querySelector('#bracket [data-slot="empty"]')).not.toBeNull();
      });

      it('shows the content when the connection returns and the answers arrive', async () => {
        await openReady(POOLS_TOURNAMENT);
        setBrowserOnline(true);
        o.subscription(GET_POOLS)!.emit(POOLS_ANSWER);
        o.subscription(GET_POOL_BRACKET)!.emit(POOL_BRACKET_ANSWER);
        await o.flush();
        expect(lineIn('pools')).toBeUndefined();
        expect(lineIn('pool-bracket')).toBeUndefined();
        expect(page.querySelector('#pools [data-slot="empty"]')).not.toBeNull();
        expect(page.querySelector('#pool-bracket [data-slot="create-reason"]')).not.toBeNull();
      });
    });
  });

  describe('slim bar', () => {
    it('reads "Tournament" while the query is held, then the tournament name', async () => {
      await open();
      expectBar(page, 'Tournament');
      o.subscription(GET)!.emit(DRAFT);
      await o.flush();
      o.subscription(LIST_WAITLIST)?.emit(NO_WAITLIST);
      await o.flush();
      expectBar(page, 'Winter Doubles Classic');
    });

    it('names the not-found, no-access and server-error views', async () => {
      await open(DRAFT);
      o.subscription(GET)!.emit(null);
      await o.flush();
      expectBar(page, 'Page not found');
      o.subscription(GET)!.fail(forbiddenError());
      await o.flush();
      expectBar(page, 'No access');
      o.subscription(GET)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expectBar(page, 'Temporarily unavailable');
    });
  });
});
