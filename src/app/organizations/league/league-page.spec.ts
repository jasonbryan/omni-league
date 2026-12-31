import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { LOAD_SHELL_SHEET } from '../../shell/shell';
import * as shellSheet from '../../shell/shell-sheet';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../admin/button-classes';
import { buttonNamed } from '../admin/testing/press';
import { forbiddenError, ME, openAdmin, text } from '../admin/testing/admin-harness';
import {
  expectHomeSidebarInColumn,
  expectNotSavedView,
  setBrowserOnline,
} from '../admin/testing/offline-view';
import {
  COED,
  COED_AS_ORGANIZER,
  GET_ORGANIZER_CONTEXT,
  GULF,
  LEAGUE_ROUTES,
  LEAGUE_URL,
  LIST_FOR_ORGANIZER,
  SEASONS,
} from './testing/league-harness';
import { LeagueLanding } from './league-landing';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBadgeSize } from '../../ui/testing/badge';
import { expectBareCards, MESSAGE_CARD_LAYOUT } from '../../ui/testing/card';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';

const tokens = (value: string) => value.split(' ').sort();

// The harness seasons are dated, and would become past seasons as real time goes on.
const TODAY = Date.parse('2027-01-02T18:00:00Z');

const SPRING_2026 = {
  ...SEASONS[1],
  seasonId: 'se_spring26',
  name: 'Spring 2026',
  slug: 'spring-2026',
  startDate: '2026-03-04',
  endDate: '2026-05-13',
  registrationDeadline: '2026-02-18',
};
const FALL_2026 = {
  ...SEASONS[1],
  seasonId: 'se_fall26',
  name: 'Fall 2026',
  slug: 'fall-2026',
  startDate: '2026-09-09',
  endDate: '2026-11-11',
  registrationDeadline: '2026-08-26',
};
const OLD_DRAFT = {
  ...SPRING_2026,
  seasonId: 'se_draft25',
  name: 'Fall 2025',
  slug: 'fall-2025',
  startDate: '2025-09-10',
  endDate: '2025-11-12',
  registrationDeadline: '2025-08-27',
  status: 'draft',
};
const WITH_PAST = [...SEASONS, FALL_2026, SPRING_2026, OLD_DRAFT];

describe('LeaguePage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: TODAY });
  });
  afterEach(() => vi.useRealTimers());

  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(context: unknown, seasons?: unknown[], url = LEAGUE_URL) {
    o = await openAdmin(LEAGUE_ROUTES, url);
    page = o.page;
    o.acceptToken();
    o.subscription(GET_ORGANIZER_CONTEXT)!.emit(context);
    await o.flush();
    if (seasons) o.subscription(LIST_FOR_ORGANIZER)!.emit(seasons);
    await o.flush();
  }

  const rows = () => [...page.querySelectorAll<HTMLElement>('#seasons-list > li')];
  const panel = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const createButton = () => buttonNamed(page.querySelector('main')!, 'Create a season')!;
  const closePanel = async () => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await o.flush();
    await o.flush();
  };

  describe('loading (state 1)', () => {
    it('asks nothing until Convex has accepted the token, and shows the polite status', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      TestBed.tick();
      expect(o.convex.subscriptions).toEqual([]);
      expect(text(o.page.querySelector('main [role="status"]'))).toBe('Loading the league.');
      expect(o.page.querySelector('nav')).toBeNull();
      expect(o.page.querySelector('button[aria-label="Open navigation"]')).not.toBeNull();
    });

    it('draws every placeholder through the skeleton, each with its own radius', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      TestBed.tick();
      expectSkeletonBoxes(o.page.querySelector('app-league-loading')!, { 'rounded-md': 18 });
    });

    it('reserves the breadcrumb’s one-line height, 44px on touch, above the heading bar', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      TestBed.tick();
      const skeleton = o.page.querySelector('app-league-loading')!;
      const crumbRow = skeleton.querySelector<HTMLElement>('[data-slot="crumb-row"]')!;
      expect(tokens(crumbRow.className)).toEqual(
        expect.arrayContaining(['h-5', 'pointer-coarse:h-11']),
      );
      const headingBar = crumbRow.nextElementSibling as HTMLElement;
      expect(tokens(headingBar.className)).toEqual(expect.arrayContaining(['mt-1', 'h-8']));
    });

    it('draws the two panel placeholders as bare helm cards, as the panels they stand for', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      TestBed.tick();
      expectBareCards(o.page.querySelector('app-league-loading')!, [
        'overflow-hidden lg:col-span-2',
        'overflow-hidden',
      ]);
    });

    it('asks leagues.getOrganizerContext with both slugs, and no season data, once the token is accepted', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      o.acceptToken();
      expect(o.convex.activeSubscriptions.map((s) => [s.name, s.args])).toEqual([
        [GET_ORGANIZER_CONTEXT, { orgSlug: GULF.slug, leagueSlug: COED.slug }],
        [ME, {}],
        [ME, {}],
      ]);
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    it('shows the signed-in not-saved view with Try again to the league, in place of the loading view, once online turns false before the context answers', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      setBrowserOnline(false);
      await o.flush();
      expectNotSavedView(page, LEAGUE_URL);
      expect(page.querySelector('app-league-loading')).toBeNull();
    });

    it('shows the Home sidebar in place of the skeleton, and sets the title and the slim bar', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      setBrowserOnline(false);
      await o.flush();
      expectHomeSidebarInColumn(page);
      expectBar(page, 'Not saved on this device');
    });

    it('keeps the loading view and the sidebar skeleton while online is still true', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      expect(page.querySelector('app-league-loading')).not.toBeNull();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('[data-slot="sidebar-head-skeleton"]')).not.toBeNull();
    });

    it('is replaced by the league when the connection returns, with its own sidebar and title', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      setBrowserOnline(false);
      await o.flush();
      setBrowserOnline(true);
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(page.querySelector('main h1'))).toBe(COED.name);
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(`${GULF.name} admin`);
      expect(document.title).toBe(`${COED.name} | ${GULF.name} | Omni League`);
    });

    it('moves focus to main when the view held focus and the league replaces it', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      setBrowserOnline(false);
      await o.flush();
      page.querySelector<HTMLElement>('main h1')!.focus();
      setBrowserOnline(true);
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      expect(document.activeElement).toBe(page.querySelector('main'));
    });

    it('keeps the league and its sidebar when it loaded online and the device then goes offline', async () => {
      await open(COED, SEASONS);
      setBrowserOnline(false);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(page.querySelector('main h1'))).toBe(COED.name);
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(`${GULF.name} admin`);
    });
  });

  describe('an admin (states 2 and 3)', () => {
    it('asks seasons.listForOrganizer with the league id only once the context says ready', async () => {
      await open(COED);
      const key = ([name, args]: [string, unknown]) => `${name} ${JSON.stringify(args)}`;
      const sidebarCounts = [
        'leagues:publishedCount',
        'leagues:draftCount',
        'locations:listForAdmin',
        'memberships:staffCount',
      ].map((name): [string, unknown] => [name, { organizationId: COED.organizationId }]);
      const expected: [string, unknown][] = [
        [GET_ORGANIZER_CONTEXT, { orgSlug: GULF.slug, leagueSlug: COED.slug }],
        [ME, {}],
        [ME, {}],
        [LIST_FOR_ORGANIZER, { leagueId: COED.leagueId }],
        ...sidebarCounts,
      ];
      expect(
        o.convex.activeSubscriptions
          .map((s): [string, unknown] => [s.name, s.args])
          .map(key)
          .sort(),
      ).toEqual(expected.map(key).sort());
    });

    it('has the organization, the h1, the status and sport badges, the locations, and the title', async () => {
      await open(COED, []);
      const main = page.querySelector('main')!;
      expect(text(main.querySelector('nav[aria-label="Breadcrumb"] a'))).toBe(GULF.name);
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main.querySelector('h1'))).toBe('Coed 7v7 Rec');
      expect(
        [...main.querySelectorAll('h1 + div [data-slot="badge"]')].map((b) => [
          b.getAttribute('data-variant'),
          text(b),
        ]),
      ).toEqual([
        ['secondary', 'Published'],
        ['muted', 'Soccer'],
      ]);
      expect(text(main.querySelector('h1 + div + p'))).toBe('Location: Bayside Athletic Complex');
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Coed 7v7 Rec | Gulf Coast Sport & Social | Omni League',
      );
    });

    it('lists the locations of a league held at several', async () => {
      await open({ ...COED, locationNames: ['A Field', 'B Field'] }, []);
      expect(text(page.querySelector('main h1 + div + p'))).toBe('Locations: A Field, B Field');
    });

    it('shows a draft league with the Draft badge', async () => {
      await open({ ...COED, status: 'draft' }, []);
      expect(text(page.querySelector('main h1 + div [data-slot="badge"]'))).toBe('Draft');
    });

    it('uses the admin sidebar with Leagues marked as the section (aria-current="true")', async () => {
      await open(COED, []);
      const nav = page.querySelector('nav')!;
      expect(nav.getAttribute('aria-label')).toBe('Gulf Coast Sport & Social admin');
      const head = nav.querySelector('a')!;
      expect(head.getAttribute('href')).toBe('/app');
      expect(text(head)).toContain('Switch organization');
      const current = nav.querySelector('[aria-current]')!;
      expect(text(current)).toBe('Leagues');
      expect(current.getAttribute('aria-current')).toBe('true');
      expect(page.querySelector('button[aria-label="Open navigation"]')).not.toBeNull();
    });

    it('opens Create a season from a primary button in the header, with focus in Name', async () => {
      await open(COED, []);
      const button = createButton();
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(tokens(button.className)).toEqual(tokens(PRIMARY_BUTTON));
      expect(panel()).toBeNull();
      button.click();
      await o.flush();
      expect(document.querySelector('#create-season form')).not.toBeNull();
      expect(document.activeElement).toBe(document.querySelector('#create-season #name'));
      await closePanel();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });

  describe('cards', () => {
    it('draws the seasons and league details as bare helm cards, with no form on the page', async () => {
      await open(COED, []);
      expectBareCards(page.querySelector('main')!, ['overflow-hidden', 'overflow-hidden']);
      expect(document.querySelector('form')).toBeNull();
    });
  });

  describe('the league details', () => {
    const shown = () =>
      [...page.querySelectorAll('#details dl > div')].map((row) => [
        text(row.querySelector('dt')),
        text(row.querySelector('dd')),
      ]);

    it('shows them as text in a section under the seasons', async () => {
      await open(COED, []);
      const section = page.querySelector<HTMLElement>('#details')!;
      expect(section.tagName).toBe('SECTION');
      expect(text(section.querySelector('h2'))).toBe('League details');
      expect(shown()).toEqual([
        ['Name', 'Coed 7v7 Rec'],
        ['Gender', 'Coed'],
        ['Format', '7v7'],
        ['Level', 'Rec'],
        ['Age group', 'Adult'],
        ['Minimum roster size', '7 players, set by the 7v7 format'],
      ]);
      expect(section.querySelector('input, form')).toBeNull();
    });

    it('names a custom level and a raised minimum', async () => {
      await open(
        {
          ...COED,
          sport: 'beachVolleyball',
          division: {
            ...COED.division,
            level: 'a',
            customLevel: { customLevelId: 'cl_gold', name: 'Gold' },
            minimumRosterSize: 9,
          },
        },
        [],
      );
      expect(shown()).toContainEqual(['Level', 'Gold (A)']);
      expect(shown()).toContainEqual(['Minimum roster size', '9 players, raised for this league']);
    });

    it.each([COED, COED_AS_ORGANIZER])(
      'opens Edit details from an outline button, for $role too',
      async (context) => {
        await open(context, []);
        const button = buttonNamed(page, 'Edit details')!;
        expect(tokens(button.className)).toEqual(tokens(OUTLINE_BUTTON));
        button.click();
        await o.flush();
        expect(document.activeElement).toBe(document.querySelector('#league-name'));
        await closePanel();
        expect(document.activeElement).toBe(button);
      },
    );
  });

  describe('a manager (states 12 and 13)', () => {
    it('gets the same page with the manager’s sidebar: the organization, "Your leagues", and Public page', async () => {
      await open(COED_AS_ORGANIZER, []);
      expect(text(page.querySelector('main h1'))).toBe('Coed 7v7 Rec');
      const nav = page.querySelector('nav')!;
      expect(nav.getAttribute('aria-label')).toBe('Gulf Coast Sport & Social leagues');
      const head = nav.querySelector('a')!;
      expect(head.getAttribute('href')).toBe('/app');
      expect(text(head.querySelector('.truncate'))).toBe(GULF.name);
      expect(text(head.querySelector('span.block.text-xs'))).toBe('Manager');
      const lists = [...nav.querySelectorAll('ul')];
      expect(lists.map((l) => l.getAttribute('aria-label'))).toEqual(['Your leagues', null]);
      expect(
        [...lists[0].querySelectorAll('a')].map((a) => [
          text(a),
          a.getAttribute('href'),
          a.getAttribute('aria-current'),
        ]),
      ).toEqual([['Coed 7v7 Rec', LEAGUE_URL, 'page']]);
      expect(
        [...lists[1].querySelectorAll('a')].map((a) => [text(a), a.getAttribute('href')]),
      ).toEqual([['Public page', `/organizations/${GULF.slug}`]]);
      expect(nav.textContent).not.toContain('Overview');
      expect(nav.textContent).not.toContain('Staff');
    });

    it('asks for the seasons of the league assigned to them', async () => {
      await open(COED_AS_ORGANIZER, []);
      expect(o.subscription(LIST_FOR_ORGANIZER)!.args).toEqual({ leagueId: COED.leagueId });
    });
  });

  describe('the seasons list (states 2 and 3)', () => {
    it('loading: placeholder rows and a polite status, with Create a season already there', async () => {
      await open(COED);
      const panel = page.querySelector('section[aria-labelledby="seasons-heading"]')!;
      expect(text(panel.querySelector('p[role="status"]'))).toBe('Loading the seasons.');
      expect(panel.querySelector('ul')).toBeNull();
      expect(panel.querySelectorAll('[aria-hidden="true"].divide-y > div')).toHaveLength(3);
      expect(createButton()).toBeDefined();
    });

    it('loading: every row placeholder is drawn through the skeleton', async () => {
      await open(COED);
      expectSkeletonBoxes(page.querySelector('section[aria-labelledby="seasons-heading"]')!, {
        'rounded-md': 6,
      });
    });

    it('none yet (state 2): the empty state', async () => {
      await open(COED, []);
      const panel = page.querySelector('section[aria-labelledby="seasons-heading"]')!;
      expect(text(panel.querySelector('h2'))).toBe('Seasons');
      expect(text(panel.querySelector('p.font-medium'))).toBe('No seasons yet');
      expect(text(panel)).toContain(
        'Each run of Coed 7v7 Rec is a season, with its own dates, registration, teams, and schedule. Seasons you create appear here as drafts until you publish them.',
      );
      expect(panel.querySelector('ul')).toBeNull();
    });

    it('none yet: the empty state’s "Create a season" button opens the panel', async () => {
      await open(COED, []);
      const button = buttonNamed(
        page.querySelector('section[aria-labelledby="seasons-heading"]')!,
        'Create a season',
      )!;
      button.click();
      await o.flush();
      expect(document.activeElement).toBe(document.querySelector('#create-season #name'));
      await closePanel();
      expect(document.activeElement).toBe(button);
    });
    it('populated: the list carries no "Create a season" button', async () => {
      await open(COED, SEASONS);
      expect(
        buttonNamed(
          page.querySelector('section[aria-labelledby="seasons-heading"]')!,
          'Create a season',
        ),
      ).toBeUndefined();
    });

    it('populated (state 3): a row per season, in the order given, with status, dates, deadline, and format', async () => {
      await open(COED, SEASONS);
      expect(rows().map((li) => text(li.querySelector('h3')))).toEqual([
        'Fall 2027',
        'Summer 2027',
      ]);
      const badge = (li: HTMLElement) => {
        const element = li.querySelector('[data-slot="badge"]')!;
        return [element.getAttribute('data-variant'), text(element)];
      };
      expect(badge(rows()[0])).toEqual(['outline', 'Draft']);
      expect(badge(rows()[1])).toEqual(['secondary', 'Published']);
      for (const row of rows())
        expectBadgeSize(row.querySelector('[data-slot="badge"]'), 'default');
      expect([...rows()[0].querySelectorAll('p')].map((p) => text(p))).toEqual([
        'Dates: Sep 8 – Nov 10, 2027',
        'Registration deadline Aug 25, 2027',
        '7v7 · at least 9 players',
      ]);
      expect([...rows()[1].querySelectorAll('p')].map((p) => text(p))).toEqual([
        'Dates: Jun 2 – Aug 25, 2027',
        'Registration deadline May 19, 2027',
        '7v7 · at least 7 players',
      ]);
      expect(rows()[0].querySelector('.sr-only')?.textContent).toBe('Dates: ');
    });

    it('has a Publish button on the Draft row only', async () => {
      await open(COED, SEASONS);
      expect([...page.querySelectorAll('#seasons-list button')].map((b) => text(b))).toEqual([
        'Publish Fall 2027',
      ]);
    });

    it('links each season’s name to its season management page', async () => {
      await open(COED, SEASONS);
      const links = [...page.querySelectorAll('#seasons-list h3 a')];
      expect(links.map((a) => [text(a), a.getAttribute('href')])).toEqual([
        ['Fall 2027', `${LEAGUE_URL}/seasons/fall-2027`],
        ['Summer 2027', `${LEAGUE_URL}/seasons/summer-2027`],
      ]);
    });

    it('a failed list shows the destructive alert, never the error message', async () => {
      await open(COED);
      o.subscription(LIST_FOR_ORGANIZER)!.fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = page.querySelector('section[aria-labelledby="seasons-heading"] [role="alert"]');
      expect(text(alert)).toBe(
        'The seasons could not be loaded. Check your connection and try again.',
      );
      expect(page.textContent).not.toContain('secret');
    });

    it('lists a season created elsewhere at once (the list is live)', async () => {
      await open(COED, SEASONS.slice(1));
      o.subscription(LIST_FOR_ORGANIZER)!.emit(SEASONS);
      await o.flush();
      expect(rows()).toHaveLength(2);
    });
  });

  describe('no access (state 14)', () => {
    async function forbidden() {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      o.subscription(GET_ORGANIZER_CONTEXT)!.fail(forbiddenError());
      await o.flush();
    }

    it('shows the heading, the sentence, and the link to /app, with the home sidebar and no season data requested', async () => {
      await forbidden();
      expect(text(page.querySelector('h1'))).toBe('You can’t manage this league');
      expect(text(page.querySelector('main p'))).toBe(
        'Only owners, admins, and the managers assigned to it can open it. If you should have access, ask an owner or admin to assign it to you.',
      );
      const link = page.querySelector<HTMLAnchorElement>('main a')!;
      expect(link.getAttribute('href')).toBe('/app');
      expect(text(link)).toBe('Go to your organizations');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe('Your account');
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(o.convex.activeSubscriptions.map((s) => s.name)).toEqual([
        GET_ORGANIZER_CONTEXT,
        ME,
        ME,
        'organizations:listMine',
        'teams:listMine',
      ]);
      expect(page.textContent).not.toContain('Coed 7v7 Rec');
    });

    it('draws the message in a bare helm card', async () => {
      await forbidden();
      expectBareCards(page.querySelector('app-program-no-access')!, [MESSAGE_CARD_LAYOUT]);
    });

    it('sets the page title', async () => {
      await forbidden();
      expect(TestBed.inject(Title).getTitle()).toBe('No access | Omni League');
    });
  });

  describe('an unknown league (state 15)', () => {
    it('shows the not-found view, with the home sidebar and no season data requested', async () => {
      o = await openAdmin(LEAGUE_ROUTES, `/app/organizations/${GULF.slug}/leagues/does-not-exist`);
      page = o.page;
      o.acceptToken();
      expect(o.subscription(GET_ORGANIZER_CONTEXT)!.args).toEqual({
        orgSlug: GULF.slug,
        leagueSlug: 'does-not-exist',
      });
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(null);
      await o.flush();
      expect(text(page.querySelector('h1'))).toBe('Page not found');
      expect(text(page.querySelector('main a'))).toBe('Go to the home page');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe('Your account');
      expect(o.convex.activeSubscriptions.map((s) => s.name)).toEqual([
        GET_ORGANIZER_CONTEXT,
        ME,
        ME,
        'organizations:listMine',
        'teams:listMine',
      ]);
    });
  });

  describe('any other failure of the context query', () => {
    it('shows the temporarily-unavailable view, never the error message', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      o.acceptToken();
      o.subscription(GET_ORGANIZER_CONTEXT)!.fail(new Error('Server Error: secret detail'));
      await o.flush();
      expect(text(page.querySelector('h1'))).toBe('This page is temporarily unavailable');
      expect(page.textContent).not.toContain('secret detail');
      expect(page.querySelector('#create-season')).toBeNull();
    });
  });

  describe('landing at the section a fragment names', () => {
    const scrolled = vi.fn();
    beforeEach(() => {
      scrolled.mockClear();
      Element.prototype.scrollIntoView = scrolled;
    });
    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    const FIELDS = { details: '#league-name', 'create-season': '#name' } as const;
    const url = (fragment: string) => `${LEAGUE_URL}#${fragment}`;
    const field = (fragment: keyof typeof FIELDS) =>
      document.querySelector<HTMLElement>(FIELDS[fragment])!;

    async function openPending(target: string) {
      o = await openAdmin(LEAGUE_ROUTES, target);
      page = o.page;
      o.acceptToken();
      await o.flush();
    }
    const league = async (context: unknown = COED) => {
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(context);
      await o.flush();
    };
    const choices = {
      'a focusin on another control': () => {
        const button = document.createElement('button');
        document.body.append(button);
        button.focus();
        button.remove();
      },
      'a press on a link that takes no focus': () => {
        const link = document.createElement('a');
        link.href = '/elsewhere';
        link.addEventListener('click', (event) => event.preventDefault());
        document.body.append(link);
        link.click();
        link.remove();
      },
      'a press outside <main>': () =>
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
      'the wheel': () => document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true })),
      'a touch scroll': () =>
        document.body.dispatchEvent(new Event('touchmove', { bubbles: true })),
      'Page Down': () =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
        ),
    };

    it.each(Object.keys(FIELDS) as (keyof typeof FIELDS)[])(
      'opens the panel of #%s once the league loads, with focus in its first field',
      async (fragment) => {
        await openPending(url(fragment));
        expect(document.activeElement).toBe(document.body);
        expect(panel()).toBeNull();
        await league();
        await o.flush();
        expect(document.activeElement).toBe(field(fragment));
      },
    );

    it.each(Object.keys(FIELDS) as (keyof typeof FIELDS)[])(
      'lands the same way for a manager on #%s, and never on the Seasons heading',
      async (fragment) => {
        await open(COED_AS_ORGANIZER, SEASONS, url(fragment));
        expect(document.activeElement).toBe(field(fragment));
        expect(page.querySelector('#seasons-heading')).not.toBe(document.activeElement);
        expect(rows().some((row) => row.contains(document.activeElement))).toBe(false);
      },
    );

    it('lands once: a later update of the league or the list leaves the panel closed', async () => {
      await open(COED, SEASONS, url('details'));
      expect(document.activeElement).toBe(field('details'));
      await closePanel();
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit({ ...COED, name: 'Renamed' });
      o.subscription(LIST_FOR_ORGANIZER)!.emit([...SEASONS]);
      await o.flush();
      expect(panel()).toBeNull();
    });

    it('lands again on the next arrival at the page', async () => {
      await open(COED, SEASONS, url('details'));
      await o.harness.navigateByUrl('/app');
      await o.harness.navigateByUrl(url('create-season'));
      page = o.harness.routeNativeElement!;
      await league();
      await o.flush();
      expect(document.activeElement).toBe(field('create-season'));
    });

    it('lands again when only the league changes and the user comes back to the fragment', async () => {
      const OTHER = { ...COED, leagueId: 'lg_other', slug: 'other-league', name: 'Other' };
      await open(COED, SEASONS, url('details'));
      const first = page;
      expect(document.activeElement).toBe(field('details'));
      await o.harness.navigateByUrl(`/app/organizations/${GULF.slug}/leagues/${OTHER.slug}`);
      expect(o.harness.routeNativeElement).toBe(first);
      document.body.focus();
      await o.flush();
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(OTHER);
      await o.flush();
      expect(document.activeElement).not.toBe(field('details'));
      await o.harness.navigateByUrl(url('details'));
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      expect(document.activeElement).toBe(field('details'));
    });

    it('lands after a press on text inside <main> with focus on <body>, which is not a later choice', async () => {
      await openPending(url('details'));
      expect(document.activeElement).toBe(document.body);
      const text = document.querySelector('#main [role="status"]')!;
      text.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      text.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await league();
      await o.flush();
      expect(document.activeElement).toBe(field('details'));
    });

    it('lands after <main> takes focus on an in-app navigation, which is not a later choice', async () => {
      o = await openAdmin(LEAGUE_ROUTES, '/app');
      page = o.page;
      o.acceptToken();
      await o.harness.navigateByUrl(url('details'));
      page = o.harness.routeNativeElement!;
      const main = document.getElementById('main')!;
      main.focus();
      expect(document.activeElement).toBe(main);
      await league();
      await o.flush();
      expect(document.activeElement).toBe(field('details'));
    });

    for (const [name, choose] of Object.entries(choices)) {
      it.each(Object.keys(FIELDS) as (keyof typeof FIELDS)[])(
        `${name} before the league loads cancels the landing on #%s`,
        async (fragment) => {
          await openPending(url(fragment));
          choose();
          const focused = document.activeElement;
          await league();
          await o.flush();
          expect(document.activeElement).toBe(focused);
          expect(panel()).toBeNull();
          expect(scrolled).not.toHaveBeenCalled();
        },
      );
      it(`${name} before the list arrives cancels the landing on #season-…`, async () => {
        await open(COED, undefined, url('season-summer-2027'));
        choose();
        const focused = document.activeElement;
        o.subscription(LIST_FOR_ORGANIZER)!.emit(SEASONS);
        await o.flush();
        expect(document.activeElement).toBe(focused);
        expect(scrolled).not.toHaveBeenCalled();
      });
    }

    it.each(['nothing', 'season', 'seasons-list'])(
      'leaves the page as it is for a fragment it does not know, #%s',
      async (fragment) => {
        await open(COED, SEASONS, url(fragment));
        expect(document.activeElement).toBe(document.body);
        expect(scrolled).not.toHaveBeenCalled();
      },
    );

    it('shows the no-access view as before, with a fragment', async () => {
      await openPending(url('details'));
      o.subscription(GET_ORGANIZER_CONTEXT)!.fail(forbiddenError());
      await o.flush();
      expect(page.querySelector('app-program-no-access')).not.toBeNull();
      expect(document.activeElement).toBe(document.body);
    });
  });

  describe('finding a season by its address', () => {
    const scrolled = vi.fn();
    beforeEach(() => {
      scrolled.mockClear();
      Element.prototype.scrollIntoView = scrolled;
    });
    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    const FRAGMENT_URL = `${LEAGUE_URL}#season-summer-2027`;
    const seasonsHeading = () => page.querySelector<HTMLElement>('#seasons-heading')!;
    const title = (n: number) => rows()[n].querySelector<HTMLElement>('h3')!;

    it('gives each row an id from its slug and a title that takes focus', async () => {
      await open(COED, SEASONS);
      expect(rows().map((row) => row.id)).toEqual(['season-fall-2027', 'season-summer-2027']);
      expect(title(0).getAttribute('tabindex')).toBe('-1');
      expect(seasonsHeading().getAttribute('tabindex')).toBe('-1');
    });

    it('focuses the row title once the list arrives', async () => {
      await open(COED, undefined, FRAGMENT_URL);
      expect(document.activeElement).not.toBe(seasonsHeading());
      o.subscription(LIST_FOR_ORGANIZER)!.emit(SEASONS);
      await o.flush();
      expect(document.activeElement).toBe(title(1));
    });

    it('focuses the Seasons heading for a slug no row has', async () => {
      await open(COED, SEASONS, `${LEAGUE_URL}#season-nope`);
      expect(document.activeElement).toBe(seasonsHeading());
    });

    it('focuses the Seasons heading when the list fails', async () => {
      await open(COED, undefined, FRAGMENT_URL);
      o.subscription(LIST_FOR_ORGANIZER)!.fail(new Error('Server Error'));
      await o.flush();
      expect(document.activeElement).toBe(seasonsHeading());
    });

    it('lands once: a later update of the list leaves focus where the user put it', async () => {
      await open(COED, SEASONS, FRAGMENT_URL);
      expect(document.activeElement).toBe(title(1));
      createButton().focus();
      o.subscription(LIST_FOR_ORGANIZER)!.emit([
        ...SEASONS,
        { ...SEASONS[0], seasonId: 'se_x', slug: 'x-2028', name: 'X 2028' },
      ]);
      await o.flush();
      expect(document.activeElement).toBe(createButton());
    });

    describe('the Show it in Seasons link', () => {
      async function createdIn(context: unknown, seasons?: unknown[]) {
        await open(context, seasons);
        createButton().click();
        await o.flush();
        for (const [id, value] of [
          ['name', 'Summer 2027'],
          ['start-date', '2027-06-02'],
          ['end-date', '2027-08-25'],
          ['registration-deadline', '2027-05-19'],
        ]) {
          const input = document.querySelector<HTMLInputElement>(`#${id}`)!;
          input.value = value;
          input.dispatchEvent(new Event('input'));
          await o.harness.fixture.whenStable();
        }
        document.querySelector<HTMLButtonElement>('#create-season button[type="submit"]')!.click();
        await o.flush();
        o.convex.calls[0].resolve({ seasonId: 'se_summer27' });
        await o.flush();
        await o.flush();
      }
      const link = () => page.querySelector<HTMLAnchorElement>('[data-created-action]')!;
      const DRAFT = { ...COED, status: 'draft' };

      it('moves focus to the new row’s title', async () => {
        await createdIn(DRAFT, SEASONS);
        const scrolled = vi.fn();
        title(1).scrollIntoView = scrolled;
        link().click();
        await o.flush();
        expect(scrolled).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(title(1));
      });

      const pressWhileLoading = async () => {
        await createdIn(DRAFT);
        seasonsHeading().scrollIntoView = vi.fn();
        link().click();
        await o.flush();
        expect(document.activeElement).toBe(seasonsHeading());
      };
      const arrive = async (seasons: unknown[] = SEASONS) => {
        o.subscription(LIST_FOR_ORGANIZER)!.emit(seasons);
        await o.flush();
      };

      it('moves focus to the Seasons heading while the list is loading, and to the new row when the rows arrive', async () => {
        await pressWhileLoading();
        await arrive();
        expect(document.activeElement).toBe(title(1));
        expect(scrolled).toHaveBeenCalledTimes(1);
      });

      const choices = {
        'focusing a button': () => buttonNamed(page, 'Edit details')!.focus(),
        'pressing a control': () => page.querySelector<HTMLButtonElement>('button')!.click(),
        Tab: () =>
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })),
      };
      for (const [name, choose] of Object.entries(choices)) {
        it(`${name} before the rows arrive leaves focus where the user put it`, async () => {
          // The lazy import settles mid-test in a warm worker but not a cold one, so the press resolves it at once.
          TestBed.overrideProvider(LOAD_SHELL_SHEET, {
            useValue: () => Promise.resolve(shellSheet),
          });
          await pressWhileLoading();
          choose();
          await o.flush();
          const focused = document.activeElement;
          if (name === 'pressing a control') {
            expect(focused).toBe(document.querySelector('button[aria-label="Close navigation"]'));
          }
          scrolled.mockClear();
          await arrive();
          expect(document.activeElement).toBe(focused);
          expect(scrolled).not.toHaveBeenCalled();
        });
      }

      const scrolls = {
        'the wheel': () => new WheelEvent('wheel', { bubbles: true }),
        'a touch scroll': () => new Event('touchmove', { bubbles: true }),
        'Page Down': () => new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
      };
      for (const [name, scroll] of Object.entries(scrolls)) {
        it(`${name} before the rows arrive moves neither scroll nor focus`, async () => {
          await pressWhileLoading();
          document.body.dispatchEvent(scroll());
          scrolled.mockClear();
          await arrive();
          expect(document.activeElement).toBe(seasonsHeading());
          expect(scrolled).not.toHaveBeenCalled();
        });
      }

      it('keeps focus on the Seasons heading when the rows arrive without the slug', async () => {
        await pressWhileLoading();
        await arrive([SEASONS[0]]);
        expect(document.activeElement).toBe(seasonsHeading());
      });

      it('does not move focus for a later update of the list once it has landed', async () => {
        await pressWhileLoading();
        await arrive();
        createButton().focus();
        await arrive([
          ...SEASONS,
          { ...SEASONS[0], seasonId: 'se_x', slug: 'x-2028', name: 'X 2028' },
        ]);
        expect(document.activeElement).toBe(createButton());
      });

      it('does not move focus for a later update of the list after it was cancelled', async () => {
        await pressWhileLoading();
        createButton().focus();
        await arrive();
        await arrive([
          ...SEASONS,
          { ...SEASONS[0], seasonId: 'se_x', slug: 'x-2028', name: 'X 2028' },
        ]);
        expect(document.activeElement).toBe(createButton());
      });

      it('lands on the pressed season, not an earlier target', async () => {
        await createdIn(DRAFT);
        o.harness.routeDebugElement!.injector.get(LeagueLanding).land({
          kind: 'season',
          slug: 'fall-2027',
        });
        seasonsHeading().scrollIntoView = vi.fn();
        link().click();
        await o.flush();
        await arrive();
        expect(document.activeElement).toBe(title(1));
        expect(scrolled).toHaveBeenCalledTimes(1);
      });

      it('never lands the pressed slug on another league after an in-app navigation', async () => {
        const OTHER = { ...COED, leagueId: 'lg_other', slug: 'other-league', name: 'Other' };
        await pressWhileLoading();
        await o.harness.navigateByUrl(`/app/organizations/${GULF.slug}/leagues/${OTHER.slug}`);
        document.body.focus();
        o.subscription(GET_ORGANIZER_CONTEXT)!.emit(OTHER);
        await o.flush();
        scrolled.mockClear();
        await arrive();
        expect(rows().some((row) => row.contains(document.activeElement))).toBe(false);
        expect(scrolled).not.toHaveBeenCalled();
      });

      it('moves focus to the Seasons heading when the list failed', async () => {
        await createdIn(DRAFT);
        o.subscription(LIST_FOR_ORGANIZER)!.fail(new Error('Server Error'));
        await o.flush();
        seasonsHeading().scrollIntoView = vi.fn();
        link().click();
        await o.flush();
        expect(document.activeElement).toBe(seasonsHeading());
      });
    });
  });

  describe('slim bar', () => {
    it('reads "League" while the query is held, then the league name', async () => {
      o = await openAdmin(LEAGUE_ROUTES, LEAGUE_URL);
      page = o.page;
      expectBar(page, 'League');
      o.acceptToken();
      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(COED);
      await o.flush();
      expectBar(page, 'Coed 7v7 Rec');
    });

    it('names the no-access, not-found and server-error views', async () => {
      await open(COED);
      o.subscription(GET_ORGANIZER_CONTEXT)!.fail(forbiddenError());
      await o.flush();
      expectBar(page, 'No access');

      o.subscription(GET_ORGANIZER_CONTEXT)!.emit(null);
      await o.flush();
      expectBar(page, 'Page not found');

      o.subscription(GET_ORGANIZER_CONTEXT)!.fail(new Error('Server Error: secret detail'));
      await o.flush();
      expectBar(page, 'Temporarily unavailable');
    });

    it('keeps the league name through a navigation to the same path with a new fragment and query string', async () => {
      await open(COED, []);
      const router = TestBed.inject(Router);
      await router.navigateByUrl(`${LEAGUE_URL}?season=2#create-season`);
      await o.flush();
      expectBar(page, 'Coed 7v7 Rec');
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Coed 7v7 Rec | Gulf Coast Sport & Social | Omni League',
      );
    });

    it('is hidden from 1024px', async () => {
      await open(COED, []);
      expect(page.querySelector('header')?.classList).toContain('lg:hidden');
    });
  });

  describe('past seasons', () => {
    const current = () => page.querySelector('section[aria-labelledby="seasons-heading"]')!;
    const past = () => page.querySelector('section[aria-labelledby="past-seasons-heading"]');
    const titles = (section: Element | null) =>
      [...(section?.querySelectorAll('li h3') ?? [])].map((h3) => text(h3));
    const headings = () =>
      [...page.querySelectorAll('h2')]
        .map((h2) => text(h2))
        .filter((name) => name?.includes('easons'));

    it('lists them under their own heading, newest first, after the current seasons and any old draft', async () => {
      await open(COED, WITH_PAST);

      expect(headings()).toEqual(['Seasons', 'Past seasons']);
      expect(titles(current())).toEqual(['Fall 2027', 'Summer 2027', 'Fall 2025']);
      expect(titles(past())).toEqual(['Fall 2026', 'Spring 2026']);
    });

    it('keeps a past season’s link and status, with no Publish button', async () => {
      await open(COED, WITH_PAST);
      const row = past()!.querySelector('li')!;

      expect(row.id).toBe('season-fall-2026');
      expect(row.querySelector('a')!.getAttribute('href')).toBe(`${LEAGUE_URL}/seasons/fall-2026`);
      expect(text(row.querySelector('[data-slot="badge"]'))).toBe('Published');
      expect(past()!.querySelector('button')).toBeNull();
    });

    it('focuses a past season that the address names', async () => {
      Element.prototype.scrollIntoView = vi.fn();
      try {
        await open(COED, WITH_PAST, `${LEAGUE_URL}#season-spring-2026`);
        expect(document.activeElement).toBe(past()!.querySelector('#season-spring-2026 h3'));
      } finally {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      }
    });

    it('moves a season to Past seasons when the day turns on an open page', async () => {
      // Summer 2027 ends Aug 25, so Sep 1 is its seventh full day after it.
      vi.useRealTimers();
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout'],
        now: Date.parse('2027-09-02T11:59:00Z'),
        shouldAdvanceTime: true,
      });
      await open(COED, [SEASONS[1]]);
      expect(titles(current())).toEqual(['Summer 2027']);
      expect(past()).toBeNull();

      await vi.advanceTimersByTimeAsync(60_000);
      await o.flush();

      expect(titles(current())).toEqual([]);
      expect(titles(past())).toEqual(['Summer 2027']);
    });

    it('shows no Past seasons heading when no season is past', async () => {
      await open(COED, SEASONS);

      expect(headings()).toEqual(['Seasons']);
      expect(past()).toBeNull();
    });

    it('says there is no current season when all are past, and still offers to create one', async () => {
      await open(COED, [FALL_2026, SPRING_2026]);

      expect(text(current().querySelector('p.font-medium'))).toBe('No current season');
      expect(current().querySelector('ul')).toBeNull();
      expect(titles(past())).toEqual(['Fall 2026', 'Spring 2026']);
      const button = buttonNamed(current(), 'Create a season')!;
      button.click();
      await o.flush();
      expect(document.activeElement).toBe(document.querySelector('#create-season #name'));
    });

    it('offers no new season to an archived league whose seasons are all past', async () => {
      await open({ ...COED, status: 'archived' }, [FALL_2026]);

      expect(text(current().querySelector('p.font-medium'))).toBe('No current season');
      expect(buttonNamed(current() as HTMLElement, 'Create a season')).toBeUndefined();
      expect(titles(past())).toEqual(['Fall 2026']);
    });
  });
});
