import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { ConvexError } from 'convex/values';
import { CAMP_SESSION_MESSAGES } from '../../../../convex/lib/campSessionInput';
import { ConvexOfflineError } from '../../core/data/convex';
import { expectBar } from '../../shell/testing/bar-title';
import { expectBadgeSize } from '../../ui/testing/badge';
import { expectBareCards } from '../../ui/testing/card';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { PRIMARY_BUTTON } from './button-classes';
import {
  COASTAL,
  expectPageAndShellSubscriptions,
  forbiddenError,
  openAdmin,
  text,
  PUBLISHABLE_TYPES,
} from './testing/admin-harness';
import {
  expectHomeSidebarInColumn,
  expectNotSavedView,
  setBrowserOnline,
} from './testing/offline-view';
import {
  ADD_SESSION,
  AS_ORGANIZER,
  CAMP,
  CAMPS_BASE,
  CAMP_ARGS,
  CAMP_ROUTES,
  CAMP_URL,
  COACHES_ARGS,
  LIST_COACHES,
  GET_CAMP,
  LIST_MINE,
  LIST_SESSIONS,
  REMOVE_SESSION,
  SESSIONS,
  SESSIONS_ARGS,
  session,
} from './testing/camp-harness';
import { buttonNamed } from './testing/press';
import { expectQuestion, goAhead, question } from './testing/question';

const tokens = (value: string) => value.split(' ').sort();

describe('CampManagement', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(result?: unknown, sessions?: unknown[], url = CAMP_URL) {
    o = await openAdmin(CAMP_ROUTES, url);
    page = o.page;
    o.acceptToken();
    await o.flush();
    if (result !== undefined) o.subscription(GET_CAMP)!.emit(result);
    await o.flush();
    if (sessions) o.subscription(LIST_SESSIONS)!.emit(sessions);
    await o.flush();
  }

  const main = () => page.querySelector('main')!;
  const sessionsCard = () => page.querySelector<HTMLElement>('#sessions')!;
  const items = () => [...page.querySelectorAll<HTMLElement>('#sessions-list > li')];
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);
  const status = () => page.querySelector<HTMLElement>('[data-slot="session-status"]')!;
  const addButton = () => buttonNamed(page, 'Add a session')!;
  const addPanel = () => document.querySelector('#add-session');
  const addForm = () => document.querySelector<HTMLFormElement>('#add-session form');
  async function openAdd() {
    addButton().click();
    await o.flush();
    return addForm()!;
  }
  const deleteButton = (name: string) =>
    [
      ...items()
        .find((li) => text(li.querySelector('h3')) === name)!
        .querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => text(button)?.startsWith('Delet'))!;
  const undoButton = () =>
    [...status().querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === 'Undo')!;
  const details = () =>
    [...page.querySelectorAll('#details dl > div')].map((row) => [
      text(row.querySelector('dt')),
      [...row.querySelectorAll('dd')].map(text),
    ]);

  describe('the page', () => {
    it('asks camps.getForManagement with the route’s slugs once the token is accepted, and the sessions only once the camp has answered, with its id', async () => {
      o = await openAdmin(CAMP_ROUTES, CAMP_URL);
      expect(o.subscription(GET_CAMP)).toBeUndefined();
      o.acceptToken();
      await o.flush();
      expect(o.subscription(GET_CAMP)!.args).toEqual(CAMP_ARGS);
      expect(o.subscription(LIST_SESSIONS)).toBeUndefined();
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      expect(o.subscription(LIST_SESSIONS)!.args).toEqual(SESSIONS_ARGS);
    });

    it('an admin gets the admin sidebar, with Camps marked, and the admin counts', async () => {
      await open(CAMP, []);
      expectPageAndShellSubscriptions(o.convex, [
        [GET_CAMP, CAMP_ARGS],
        [LIST_SESSIONS, SESSIONS_ARGS],
        [LIST_COACHES, COACHES_ARGS],
        [PUBLISHABLE_TYPES, {}],
      ]);
      const nav = page.querySelector('nav[aria-label="Coastal Bend Rec Club admin"]')!;
      expect(
        [...nav.querySelectorAll('a[aria-current]')].map((a) => [
          text(a),
          a.getAttribute('aria-current'),
        ]),
      ).toEqual([['Camps', 'true']]);
      expect(o.convex.activeSubscriptions.map((s) => s.name)).not.toContain(LIST_MINE);
    });

    it('loading: skeleton shapes and a polite status, in the shell', async () => {
      await open();
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the camp.');
      expect(main().querySelector('h1')).toBeNull();
      expectSkeletonBoxes(main(), { 'rounded-md': 8 });
    });

    it('a null answer shows the not-found view', async () => {
      await open(null);
      expect(text(main().querySelector('h1'))).toBe('Page not found');
      expect(page.querySelector('app-not-found-view')).not.toBeNull();
      expect(o.subscription(LIST_SESSIONS)).toBeUndefined();
    });

    it('a forbidden answer shows the no-access view for the camp, with no sidebar and no camp data, and asks for no sessions', async () => {
      await open();
      o.subscription(GET_CAMP)!.fail(forbiddenError());
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('You can’t manage this camp');
      expect(text(main().querySelector('h1 + p'))).toBe(
        'Only owners, admins, and the managers and coaches assigned to it can open it. If you should have access, ask an owner or admin to assign it to you.',
      );
      const link = main().querySelector<HTMLAnchorElement>('a[data-slot="button"]')!;
      expect([text(link), link.getAttribute('href')]).toEqual(['Go to your organizations', '/app']);
      expect(tokens(link.className)).toEqual(tokens(PRIMARY_BUTTON + ' mt-8'));
      expect(page.querySelector('app-admin-sidebar, app-league-sidebar')).toBeNull();
      expect(page.textContent).not.toContain('Junior Beach Volleyball Camp');
      expect(TestBed.inject(Title).getTitle()).toBe('No access | Omni League');
      expect(o.subscription(LIST_SESSIONS)).toBeUndefined();
    });

    it('a failed query shows the server-error view, never the error message, and Try again keeps the page', async () => {
      await open();
      o.subscription(GET_CAMP)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(page.querySelector('app-server-error-view')).not.toBeNull();
      expect(page.textContent).not.toContain('secret');
      expect(main().querySelector('a')?.getAttribute('href')).toBe(CAMP_URL);
    });
  });

  describe('an assigned organizer', () => {
    beforeEach(() => open(AS_ORGANIZER, []));

    it('manages the camp, and the breadcrumb leads to Your organizations, which they can open', () => {
      const links = [...main().querySelectorAll('nav[aria-label="Breadcrumb"] a')];
      expect(links.map(text)).toEqual(['Your organizations', 'Junior Beach Volleyball Camp']);
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/app', CAMP_URL]);
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
      expect(addButton()).toBeDefined();
    });

    it('gets the organizer sidebar, listing their camps as links with this one marked, and none of the admin counts', async () => {
      const nav = page.querySelector('nav[aria-label="Coastal Bend Rec Club camps"]')!;
      expect(nav).not.toBeNull();
      expect(page.querySelector('app-admin-sidebar')).toBeNull();
      expect(o.subscription(LIST_MINE)?.args).toEqual({});
      o.subscription(LIST_MINE)!.emit([
        {
          name: COASTAL.name,
          slug: COASTAL.slug,
          role: 'assigned',
          leagues: [],
          camps: [
            { name: 'Fall Break Camp', slug: 'fall-break-camp' },
            { name: 'Junior Beach Volleyball Camp', slug: 'junior-beach-volleyball-camp' },
          ],
        },
      ]);
      await o.flush();
      expect(
        [...nav.querySelectorAll('ul[aria-label="Your camps"] a')].map((a) => [
          text(a),
          a.getAttribute('href'),
          a.getAttribute('aria-current'),
        ]),
      ).toEqual([
        ['Fall Break Camp', `${CAMPS_BASE}/fall-break-camp`, null],
        ['Junior Beach Volleyball Camp', CAMP_URL, 'page'],
      ]);
      expect(nav.textContent).not.toContain('Your leagues');
    });

    it('adds a session with the same call an admin makes', async () => {
      const add = await openAdd();
      const set = (id: string, value: string) => {
        const input = add.querySelector<HTMLInputElement>(`#${id}`)!;
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set('name', 'Week 1');
      set('start-date', '2027-07-05');
      set('end-date', '2027-07-09');
      set('places', '20');
      set('registration-deadline', '2027-07-01');
      await o.harness.fixture.whenStable();
      add.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await o.flush();
      expect(calls()).toEqual([
        [
          ADD_SESSION,
          {
            campId: 'cp_junior',
            name: 'Week 1',
            startDate: '2027-07-05',
            endDate: '2027-07-09',
            places: 20,
            registrationDeadline: '2027-07-01',
          },
        ],
      ]);
    });
  });

  describe('the camp', () => {
    beforeEach(() => open(CAMP, []));

    it('has the breadcrumb organization, Camps, and the camp as the current page, and one h1', () => {
      const links = [...main().querySelectorAll('nav[aria-label="Breadcrumb"] a')];
      expect(links.map(text)).toEqual([COASTAL.name, 'Camps', 'Junior Beach Volleyball Camp']);
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        `/app/organizations/${COASTAL.slug}`,
        CAMPS_BASE,
        CAMP_URL,
      ]);
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, null, 'page']);
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(text(main().querySelector('h1'))).toBe('Junior Beach Volleyball Camp');
    });

    it('sets the title', () => {
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Junior Beach Volleyball Camp | Coastal Bend Rec Club | Omni League',
      );
    });

    it('shows Draft and the sport as badges, and Published for a published camp', async () => {
      const badges = () => [...main().querySelectorAll('h1 + div [data-slot="badge"]')];
      expect(badges().map((b) => [b.getAttribute('data-variant'), text(b)])).toEqual([
        ['outline', 'Draft'],
        ['muted', 'Beach volleyball'],
      ]);
      for (const badge of badges()) expectBadgeSize(badge, 'default');
      o.subscription(GET_CAMP)!.emit({ ...CAMP, status: 'published' });
      await o.flush();
      expect(badges().map((b) => [b.getAttribute('data-variant'), text(b)])).toEqual([
        ['secondary', 'Published'],
        ['muted', 'Beach volleyball'],
      ]);
    });

    it('lists the age range and the location with its address in a details card', () => {
      expect(text(page.querySelector('#details-heading'))).toBe('Details');
      expect(details()).toEqual([
        ['Age range', ['Ages 9 to 14']],
        [
          'Location',
          ['Pelican Shoals Sand Courts2150 Pelican Shoals Dr, Corpus Christi, TX 78418'],
        ],
      ]);
    });

    it('draws the details, the sessions, and the coaches as bare helm cards, with no form on the page', () => {
      expectBareCards(main(), [
        'mt-6 overflow-hidden',
        'mt-4 overflow-hidden md:mt-6',
        'overflow-hidden',
      ]);
      expect(main().querySelector('form')).toBeNull();
    });
  });

  describe('the sessions', () => {
    it('loading: a skeleton and a polite status inside the card, with the details there and no form', async () => {
      await open(CAMP);
      expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
        'Loading the sessions.',
      );
      expect(sessionsCard().querySelector('#sessions-list')).toBeNull();
      expect(page.querySelector('#details')).not.toBeNull();
      expect(addPanel()).toBeNull();
    });

    it('shows each session’s price, and Free for one with none', async () => {
      await open(CAMP, [session({ priceCents: 15000 }), session({ campSessionId: 'cs_week2' })]);
      expect(
        [...sessionsCard().querySelectorAll('[data-slot="session-price"]')].map((line) =>
          text(line),
        ),
      ).toEqual(['$150.00', 'Free']);
    });

    it('offers Add a session as the section header’s primary button, which opens the form in the panel', async () => {
      await open(CAMP, SESSIONS);
      expect(tokens(addButton().className)).toEqual(tokens(PRIMARY_BUTTON));
      expect(addButton().getAttribute('aria-haspopup')).toBe('dialog');
      expect(addForm()).toBeNull();
      await openAdd();
      expect(text(addPanel()!.querySelector('h2'))).toBe('Add a session');
      expect(document.activeElement).toBe(document.querySelector('#add-session #name'));
    });

    it('closes the form when the page moves to another camp', async () => {
      await open(CAMP, []);
      await openAdd();
      await o.harness.navigateByUrl(`${CAMPS_BASE}/fall-break-camp`);
      await o.flush();
      o.subscription(GET_CAMP)!.emit({
        ...CAMP,
        campId: 'cp_fall',
        name: 'Fall Break Camp',
        slug: 'fall-break-camp',
      });
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('Fall Break Camp');
      expect(addPanel()).toBeNull();
    });

    describe('loading placeholders', () => {
      const placeholderRows = () =>
        [...sessionsCard().querySelectorAll('[data-slot="session-placeholder"]')].length;
      const emptyPlaceholders = () =>
        sessionsCard().querySelectorAll('[data-slot="sessions-empty-placeholder"]').length;

      for (const sessionCount of [1, 3]) {
        it(`shows one placeholder row per session the camp counts: ${sessionCount}`, async () => {
          await open({ ...CAMP, sessionCount });
          expect(placeholderRows()).toBe(sessionCount);
          expect(emptyPlaceholders()).toBe(0);
          expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
            'Loading the sessions.',
          );
        });
      }

      it('shows one placeholder block, and no rows, for a camp that counts no session', async () => {
        await open({ ...CAMP, sessionCount: 0 });
        expect(placeholderRows()).toBe(0);
        expect(emptyPlaceholders()).toBe(1);
        expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
          'Loading the sessions.',
        );
      });

      it('hides the placeholders from assistive technology and draws them as skeletons', async () => {
        await open({ ...CAMP, sessionCount: 2 });
        const skeletons = [
          ...sessionsCard().querySelectorAll<HTMLElement>('[data-slot="skeleton"]'),
        ];
        expect(skeletons.length).toBeGreaterThan(0);
        for (const skeleton of skeletons) {
          expect(skeleton.closest('[aria-hidden="true"]')).not.toBeNull();
        }
      });

      it('gives way to the rows when the sessions answer', async () => {
        await open(CAMP, SESSIONS);
        expect(placeholderRows()).toBe(0);
        expect(items()).toHaveLength(3);
      });
    });

    it('empty: says what will appear and has a button that opens the form, with focus on Name', async () => {
      await open(CAMP, []);
      expect(text(sessionsCard())).toContain('No sessions yet');
      const add = [...sessionsCard().querySelectorAll('button')].filter(
        (button) => text(button) === 'Add a session',
      )[1];
      expect(add.getAttribute('data-slot')).toBe('button');
      add.click();
      await o.flush();
      expect(document.activeElement).toBe(document.querySelector('#add-session #name'));
    });

    it('a failed list shows the destructive alert, never the error message, and the rest of the page stays', async () => {
      await open(CAMP);
      o.subscription(LIST_SESSIONS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = sessionsCard().querySelector('[role="alert"][data-slot="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The sessions could not be loaded.',
      );
      expect(page.textContent).not.toContain('secret');
      expect(addButton()).toBeDefined();
    });

    it('populated: a row per session in the order given, with its dates, times, places, and deadline', async () => {
      await open(CAMP, SESSIONS);
      expect(items().map((li) => text(li.querySelector('h3')))).toEqual([
        'Week 1',
        'Week 2',
        'Week 3',
      ]);
      const slot = (li: HTMLElement, name: string) =>
        text(li.querySelector(`[data-slot="session-${name}"]`)) ?? null;
      expect(
        items().map((li) => [
          slot(li, 'dates'),
          slot(li, 'times'),
          slot(li, 'places'),
          slot(li, 'deadline'),
        ]),
      ).toEqual([
        ['Jul 5 – Jul 9, 2027', '9 AM to 12 PM', '20 places', 'Registration closes Jul 1, 2027'],
        ['Jul 12 – Jul 16, 2027', '9 AM to 12 PM', '1 place', 'Registration closes Jul 8, 2027'],
        ['Jul 19, 2027', null, '20 places', 'Registration closes Jul 19, 2027'],
      ]);
    });

    it('follows the live list: a session added elsewhere appears at once', async () => {
      await open(CAMP, [SESSIONS[0]]);
      expect(items()).toHaveLength(1);
      o.subscription(LIST_SESSIONS)!.emit(SESSIONS);
      await o.flush();
      expect(items()).toHaveLength(3);
    });

    it('offers Delete on a session with no registrations, and only the count on one with some', async () => {
      await open(CAMP, SESSIONS);
      expect(
        items().map((li) => [
          text(li.querySelector('[data-slot="session-registered"]')),
          [...li.querySelectorAll('button')]
            .map((button) => text(button))
            .filter((label) => label?.startsWith('Delete')),
        ]),
      ).toEqual([
        ['0 of 20 registered', ['Delete Week 1']],
        ['1 of 1 registered', []],
        ['0 of 20 registered', ['Delete Week 3']],
      ]);
      expect(deleteButton('Week 1').type).toBe('button');
      expect(deleteButton('Week 1').getAttribute('data-slot')).toBe('button');
    });

    describe('Delete and Undo', () => {
      async function pressDelete(name = 'Week 1') {
        deleteButton(name).click();
        await o.flush();
      }

      async function remove(name = 'Week 1') {
        await pressDelete(name);
        await goAhead(o);
      }

      async function removed() {
        await remove();
        o.convex.calls[0].resolve(null);
        o.subscription(LIST_SESSIONS)!.emit(SESSIONS.slice(1));
        await o.flush();
      }

      beforeEach(() => open(CAMP, SESSIONS));

      it('asks first, and a dismissed question deletes nothing', async () => {
        await expectQuestion(o, pressDelete, () => deleteButton('Week 1'), {
          heading: 'Delete Week 1?',
          body: 'The session goes off the camp. You can undo this right after.',
          action: 'Delete session',
        });
      });

      it('dismissed after someone else deleted the session, focus goes to the heading', async () => {
        await pressDelete();
        o.subscription(LIST_SESSIONS)!.emit(SESSIONS.slice(1));
        await o.flush();
        question()!.querySelector('button')!.click();
        await o.flush();
        expect(document.activeElement).toBe(page.querySelector('#sessions-heading'));
      });

      it('deletes once confirmed, the button saying so while it is in flight', async () => {
        await remove();
        expect(calls()).toEqual([[REMOVE_SESSION, { campSessionId: 'cs_week1' }]]);
        expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        expect(text(deleteButton('Week 1'))).toBe('Deleting Week 1…');
        expect(deleteButton('Week 1').getAttribute('aria-disabled')).toBe('true');
        deleteButton('Week 1').click();
        await o.flush();
        expect(o.convex.calls).toHaveLength(1);
      });

      it('says "<name> deleted." with Undo, and moves focus to the status because the button that had it is gone', async () => {
        await removed();
        expect(text(status())).toBe('Week 1 deleted.Undo');
        expect(status().querySelector('[tabindex="-1"]')).toBe(document.activeElement);
        expect(items().map((li) => text(li.querySelector('h3')))).toEqual(['Week 2', 'Week 3']);
      });

      it('Undo adds the session back with the values it had, and says it was restored', async () => {
        await removed();
        undoButton().click();
        await o.flush();
        expect(calls().at(-1)).toEqual([
          ADD_SESSION,
          {
            campId: 'cp_junior',
            name: 'Week 1',
            startDate: '2027-07-05',
            endDate: '2027-07-09',
            dailyStartTime: '09:00',
            dailyEndTime: '12:00',
            places: 20,
            registrationDeadline: '2027-07-01',
          },
        ]);
        o.convex.calls[1].resolve({ campSessionId: 'cs_new' });
        o.subscription(LIST_SESSIONS)!.emit([
          { ...session(), campSessionId: 'cs_new' },
          ...SESSIONS.slice(1),
        ]);
        await o.flush();
        expect(text(status())).toBe('Week 1 restored.');
        expect(items().map((li) => text(li.querySelector('h3')))).toEqual([
          'Week 1',
          'Week 2',
          'Week 3',
        ]);
        expect(status().querySelector('[tabindex="-1"]')).toBe(document.activeElement);
      });

      it('Undo sends no times for a session that had none', async () => {
        await remove('Week 3');
        o.convex.calls[0].resolve(null);
        o.subscription(LIST_SESSIONS)!.emit(SESSIONS.slice(0, 2));
        await o.flush();
        undoButton().click();
        await o.flush();
        expect(o.convex.calls[1].args).toEqual({
          campId: 'cp_junior',
          name: 'Week 3',
          startDate: '2027-07-19',
          endDate: '2027-07-19',
          places: 20,
          registrationDeadline: '2027-07-19',
        });
      });

      it('Undo adds a priced session back with its price', async () => {
        o.subscription(LIST_SESSIONS)!.emit([session({ priceCents: 12000 }), ...SESSIONS.slice(1)]);
        await o.flush();
        await removed();
        undoButton().click();
        await o.flush();
        expect(o.convex.calls[1].args).toMatchObject({ name: 'Week 1', priceCents: 12000 });
      });

      it('an Undo refused because of the price says why and keeps Undo', async () => {
        await removed();
        undoButton().click();
        await o.flush();
        o.convex.calls[1].reject(
          new ConvexError({
            field: 'price',
            code: 'priceTooLow',
            message: 'Use $0 for no session price, or at least $3.50.',
          }),
        );
        await o.flush();
        expect(text(status())).toBe(
          'Week 1 deleted.Undo Week 1 could not be restored. Use $0 for no session price, or at least $3.50.',
        );
        expect(undoButton()).toBeDefined();
      });

      it('a failed Undo says so under the status and keeps Undo', async () => {
        await removed();
        undoButton().click();
        await o.flush();
        o.convex.calls[1].reject(new Error('Server Error: secret'));
        await o.flush();
        expect(text(status())).toBe('Week 1 deleted.Undo Week 1 could not be restored. Try again.');
        expect(page.textContent).not.toContain('secret');
        expect(undoButton()).toBeDefined();
      });

      it('shows the server’s own message when it refuses to delete a session with registrations, and keeps the row', async () => {
        await remove();
        o.convex.calls[0].reject(
          new ConvexError({
            code: 'hasRegistrations',
            message: CAMP_SESSION_MESSAGES.hasRegistrations(2),
          }),
        );
        await o.flush();
        const alert = sessionsCard().querySelector<HTMLElement>('[role="alert"]')!;
        expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
          'Week 1 could not be deleted.',
        );
        expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
          CAMP_SESSION_MESSAGES.hasRegistrations(2),
        );
        expect(document.activeElement).toBe(alert);
        expect(items()).toHaveLength(3);
        expect(text(deleteButton('Week 1'))).toBe('Delete Week 1');
      });

      it('any other failure shows the alert with what to do, never the error message', async () => {
        await remove();
        o.convex.calls[0].reject(new Error('Server Error: secret'));
        await o.flush();
        const alert = sessionsCard().querySelector<HTMLElement>('[role="alert"]')!;
        expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
          'Check your connection and try again.',
        );
        expect(page.textContent).not.toContain('secret');
      });

      it('offline: a refusal from the adapter says nothing was removed, and the session stays', async () => {
        await remove();
        o.convex.calls[0].reject(new ConvexOfflineError());
        await o.flush();
        const alert = sessionsCard().querySelector<HTMLElement>('[role="alert"]')!;
        expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
          "You're offline. Nothing was removed.",
        );
        expect(items()).toHaveLength(3);
      });

      it('a later delete replaces the status and clears an earlier alert', async () => {
        await remove();
        o.convex.calls[0].reject(new Error('Server Error'));
        await o.flush();
        await remove('Week 3');
        expect(sessionsCard().querySelector('[role="alert"]')).toBeNull();
      });
    });
  });

  describe('the sessions offline', () => {
    const LINE = "The sessions show when you're connected.";
    afterEach(() => vi.restoreAllMocks());

    const line = () =>
      [...sessionsCard().querySelectorAll<HTMLElement>('[data-slot="offline-line"]')].find(
        (found) => !found.closest('#sessions-list'),
      ) ?? null;
    const goOffline = async () => {
      setBrowserOnline(false);
      await o.flush();
    };
    const reconnect = async () => {
      setBrowserOnline(true);
      await o.flush();
    };

    it('keeps the heading and shows the line in place of the skeleton and the loading status, with the rest of the page as it is online', async () => {
      await open(CAMP);
      await goOffline();
      expect(text(line())).toBe(LINE);
      expect(line()!.closest('div')!.className).toBe('px-4 py-4 md:px-5');
      expect(text(sessionsCard().querySelector('h2'))).toBe('Sessions');
      expect(sessionsCard().querySelector('[role="status"]:not([data-slot])')).toBeNull();
      expect(sessionsCard().querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(sessionsCard().querySelector('#sessions-list')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Junior Beach Volleyball Camp');
      expect(page.querySelector('#details')).not.toBeNull();
      expect(addButton()).toBeDefined();
      const publish = [...main().querySelectorAll('button')].find((b) =>
        text(b)?.startsWith('Publish'),
      );
      expect(publish?.getAttribute('aria-disabled')).toBeNull();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
    });

    it('shows the skeleton and the loading status, and no line, while online', async () => {
      await open(CAMP);
      expect(line()).toBeNull();
      expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
        'Loading the sessions.',
      );
      expect(sessionsCard().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    });

    it('shows the line to an assigned organizer too', async () => {
      await open(AS_ORGANIZER);
      await goOffline();
      expect(text(line())).toBe(LINE);
      expect(addButton()).toBeDefined();
    });

    it('takes no focus when it appears, and leaves focus where it was', async () => {
      await open(CAMP);
      const publish = [...main().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        text(b)?.startsWith('Publish'),
      )!;
      publish.focus();
      await goOffline();
      expect(line()).not.toBeNull();
      expect(document.activeElement).toBe(publish);
    });

    it('keeps the form and what was typed in it when the connection returns and the sessions answer', async () => {
      await open(CAMP);
      await goOffline();
      const form = await openAdd();
      const name = form.querySelector<HTMLInputElement>('#name')!;
      name.value = 'Week 4';
      name.dispatchEvent(new Event('input'));
      await o.flush();
      await reconnect();
      expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
        'Loading the sessions.',
      );
      expect(addForm()).toBe(form);
      o.subscription(LIST_SESSIONS)!.emit(SESSIONS);
      await o.flush();
      expect(items()).toHaveLength(SESSIONS.length);
      expect(addForm()).toBe(form);
      expect(document.querySelector<HTMLInputElement>('#add-session #name')!.value).toBe('Week 4');
    });

    it('keeps the rows of sessions that answered online', async () => {
      await open(CAMP, SESSIONS);
      await goOffline();
      expect(line()).toBeNull();
      expect(items()).toHaveLength(SESSIONS.length);
    });

    it('shows the error alert, not the line, when the query failed', async () => {
      await open(CAMP);
      o.subscription(LIST_SESSIONS)!.fail(new Error('Server Error: secret'));
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(text(sessionsCard().querySelector('[data-slot="alert-title"]'))).toBe(
        'The sessions could not be loaded.',
      );
    });

    it('shows the rows without a reload when the connection returns and the sessions answer, and the line goes', async () => {
      await open(CAMP);
      await goOffline();
      await reconnect();
      expect(line()).toBeNull();
      expect(text(sessionsCard().querySelector('[role="status"]:not([data-slot])'))).toBe(
        'Loading the sessions.',
      );
      o.subscription(LIST_SESSIONS)!.emit(SESSIONS);
      await o.flush();
      expect(items()).toHaveLength(SESSIONS.length);
    });

    it('shows the empty state when the sessions answer with none after the connection returns', async () => {
      await open(CAMP);
      await goOffline();
      await reconnect();
      o.subscription(LIST_SESSIONS)!.emit([]);
      await o.flush();
      expect(line()).toBeNull();
      expect(text(sessionsCard())).toContain('No sessions yet');
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    async function openOffline() {
      o = await openAdmin(CAMP_ROUTES, CAMP_URL);
      page = o.page;
      o.acceptToken();
      setBrowserOnline(false);
      await o.flush();
    }

    async function reconnectWith(result: unknown) {
      setBrowserOnline(true);
      o.subscription(GET_CAMP)!.emit(result);
      await o.flush();
    }

    it('shows the signed-in not-saved view with Try again to the camp, in place of the loading view, once online turns false before the camp answers', async () => {
      await openOffline();
      expectNotSavedView(page, CAMP_URL);
    });

    it('shows the Home sidebar in place of the skeleton, and sets the title and the slim bar', async () => {
      await openOffline();
      expectHomeSidebarInColumn(page);
      expectBar(page, 'Not saved on this device');
    });

    it('keeps the loading view and the sidebar skeleton while online is still true', async () => {
      o = await openAdmin(CAMP_ROUTES, CAMP_URL);
      page = o.page;
      o.acceptToken();
      await o.flush();
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the camp.');
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('[data-slot="sidebar-head-skeleton"]')).not.toBeNull();
    });

    it('is replaced by the camp when the connection returns, with the admin sidebar and the camp title', async () => {
      await openOffline();
      await reconnectWith(CAMP);
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Junior Beach Volleyball Camp');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
      expect(document.title).toBe(
        'Junior Beach Volleyball Camp | Coastal Bend Rec Club | Omni League',
      );
      expectBar(page, 'Junior Beach Volleyball Camp');
    });

    it('moves focus to main when the view held focus and the camp replaces it', async () => {
      await openOffline();
      main().querySelector<HTMLElement>('h1')!.focus();
      await reconnectWith(CAMP);
      expect(document.activeElement).toBe(main());
    });

    it('shows the same view and Home sidebar to an assigned organizer, then their own sidebar when the connection returns', async () => {
      await openOffline();
      expectNotSavedView(page, CAMP_URL);
      expectHomeSidebarInColumn(page);
      await reconnectWith(AS_ORGANIZER);
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('app-admin-sidebar')).toBeNull();
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club camps',
      );
    });

    it('keeps the camp and its sidebar when it loaded online and the device then goes offline', async () => {
      await open(CAMP, SESSIONS);
      setBrowserOnline(false);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('Junior Beach Volleyball Camp');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
    });

    it('keeps the no-access view when the camp was refused and the device then goes offline', async () => {
      await open();
      o.subscription(GET_CAMP)!.fail(forbiddenError());
      await o.flush();
      setBrowserOnline(false);
      await o.flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(text(main().querySelector('h1'))).toBe('You can’t manage this camp');
    });
  });

  describe('slim bar', () => {
    it('reads "Camp" while the query is held, then the camp name', async () => {
      await open();
      expectBar(page, 'Camp');
      o.subscription(GET_CAMP)!.emit(CAMP);
      await o.flush();
      expectBar(page, 'Junior Beach Volleyball Camp');
    });

    it('names the not-found, no-access and server-error views', async () => {
      await open(CAMP);
      o.subscription(GET_CAMP)!.emit(null);
      await o.flush();
      expectBar(page, 'Page not found');
      o.subscription(GET_CAMP)!.fail(forbiddenError());
      await o.flush();
      expectBar(page, 'No access');
      o.subscription(GET_CAMP)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expectBar(page, 'Temporarily unavailable');
    });

    it('keeps the camp name through a navigation to the same path with a new fragment', async () => {
      await open(CAMP, []);
      await TestBed.inject(Router).navigateByUrl(`${CAMP_URL}#add-session`);
      await o.flush();
      expectBar(page, 'Junior Beach Volleyball Camp');
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Junior Beach Volleyball Camp | Coastal Bend Rec Club | Omni League',
      );
    });
  });

  describe('the registrants and waitlist open on load', () => {
    const LIST_REGISTRANTS = 'campRegistrations:listForSession';
    const LIST_WAITING = 'campWaitlist:listForSession';
    const MAYA = {
      registrationId: 'cr_maya',
      name: 'Maya R.',
      guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
      registeredAt: Date.UTC(2026, 10, 1, 18),
    };
    const PAT_WAITING = {
      campWaitlistEntryId: 'cw_pat',
      name: 'Pat Player',
      requestedAt: Date.UTC(2026, 10, 3, 18),
    };

    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 15, 12, 0, 0) }));
    afterEach(() => vi.useRealTimers());

    const toggle = (name: string) =>
      items()
        .find((li) => text(li.querySelector('h3')) === name)!
        .querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    const expanded = () =>
      items().map((li) => [
        text(li.querySelector('h3')),
        li.querySelector('button[aria-expanded]')!.getAttribute('aria-expanded'),
      ]);
    const sameSession = (args: unknown, sessionId: string) =>
      (args as { sessionId: string }).sessionId === sessionId;
    const asked = (name: string, sessionId: string) =>
      o.convex.activeSubscriptions.find((s) => s.name === name && sameSession(s.args, sessionId))!;
    const listed = (name: string, sessionId: string) =>
      o.convex.activeSubscriptions.some((s) => s.name === name && sameSession(s.args, sessionId));
    const registrantRows = (li: HTMLElement) =>
      [...li.querySelectorAll('app-camp-registrants tbody tr th')].map(text);

    const WEEK1 = session({ registeredCount: 1 });
    const WEEK2 = session({ campSessionId: 'cs_week2', name: 'Week 2' });
    const WEEK3 = session({
      campSessionId: 'cs_week3',
      name: 'Week 3',
      places: 1,
      registeredCount: 1,
      waitlistCount: 1,
    });
    const many = (count: number, change: Record<string, unknown> = {}) =>
      Array.from({ length: count }, (_, index) =>
        session({
          campSessionId: `cs_${index + 1}`,
          name: `Session ${index + 1}`,
          registeredCount: 1,
          ...change,
        }),
      );

    it('shows the registrants of the first and last sessions, the minor with the guardian, and the last session’s waitlist, with no press', async () => {
      await open(CAMP, [WEEK1, WEEK2, WEEK3]);
      asked(LIST_REGISTRANTS, 'cs_week1').emit([MAYA]);
      asked(LIST_REGISTRANTS, 'cs_week3').emit([
        { ...MAYA, registrationId: 'cr_lee', name: 'Lee' },
      ]);
      asked(LIST_WAITING, 'cs_week3').emit([PAT_WAITING]);
      await o.flush();
      expect(expanded()).toEqual([
        ['Week 1', 'true'],
        ['Week 2', 'false'],
        ['Week 3', 'true'],
      ]);
      expect(registrantRows(items()[0])).toEqual([
        'Maya R. Guardian: Demo Guardian, guardian@example.test',
      ]);
      expect(registrantRows(items()[2])).toEqual([
        'Lee Guardian: Demo Guardian, guardian@example.test',
      ]);
      expect(text(items()[2].querySelector('app-camp-waitlist tbody th'))).toBe('Pat Player');
      expect(items()[1].querySelector('app-camp-registrants, app-camp-waitlist')).toBeNull();
    });

    it('a press closes an opened list and removes it, and a second press reopens it', async () => {
      await open(CAMP, [WEEK1, WEEK2]);
      expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('true');
      toggle('Week 1').click();
      await o.flush();
      expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('false');
      expect(items()[0].querySelector('app-camp-registrants, app-camp-waitlist')).toBeNull();
      expect(listed(LIST_REGISTRANTS, 'cs_week1')).toBe(false);
      toggle('Week 1').click();
      await o.flush();
      expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('true');
      expect(items()[0].querySelector('app-camp-registrants')).not.toBeNull();
    });

    it('a closed row opens with a press', async () => {
      await open(CAMP, [WEEK2]);
      toggle('Week 2').click();
      await o.flush();
      expect(expanded()).toEqual([['Week 2', 'true']]);
    });

    it('opens a session with only a waiting entry', async () => {
      await open(CAMP, [session({ places: 1, waitlistCount: 1 }), WEEK2]);
      expect(expanded()).toEqual([
        ['Week 1', 'true'],
        ['Week 2', 'false'],
      ]);
    });

    it('opens a session that ends today', async () => {
      await open(CAMP, [
        session({
          campSessionId: 'cs_today',
          name: 'Today',
          endDate: '2026-11-15',
          registeredCount: 1,
        }),
      ]);
      expect(expanded()).toEqual([['Today', 'true']]);
    });

    it('leaves an ended session and a session with no one registered or waiting closed', async () => {
      await open(CAMP, [
        session({
          campSessionId: 'cs_ended',
          name: 'Ended',
          endDate: '2026-11-14',
          registeredCount: 1,
        }),
        session({ campSessionId: 'cs_empty', name: 'Empty' }),
      ]);
      expect(expanded()).toEqual([
        ['Ended', 'false'],
        ['Empty', 'false'],
      ]);
      expect(listed(LIST_REGISTRANTS, 'cs_ended')).toBe(false);
      expect(listed(LIST_REGISTRANTS, 'cs_empty')).toBe(false);
    });

    it('opens the first 10 rows that have not ended and leaves the 11th closed, an ended row not counting toward the 10', async () => {
      const ended = session({
        campSessionId: 'cs_ended',
        name: 'Ended',
        endDate: '2026-11-14',
        registeredCount: 1,
      });
      await open(CAMP, [ended, ...many(11)]);
      expect(expanded().map(([, state]) => state)).toEqual([
        'false',
        ...Array<string>(10).fill('true'),
        'false',
      ]);
      expect(o.convex.activeSubscriptions.filter((s) => s.name === LIST_REGISTRANTS)).toHaveLength(
        10,
      );
      expect(o.convex.activeSubscriptions.filter((s) => s.name === LIST_WAITING)).toHaveLength(10);
    });

    it('a count change after the first answer opens nothing and does not reopen a list that was closed', async () => {
      await open(CAMP, [WEEK1, WEEK2]);
      toggle('Week 1').click();
      await o.flush();
      o.subscription(LIST_SESSIONS)!.emit([
        { ...WEEK1, registeredCount: 2 },
        { ...WEEK2, registeredCount: 1 },
      ]);
      await o.flush();
      expect(expanded()).toEqual([
        ['Week 1', 'false'],
        ['Week 2', 'false'],
      ]);
    });

    it('keeps a row closed that gains its first registrant after an empty first answer', async () => {
      await open(CAMP, []);
      o.subscription(LIST_SESSIONS)!.emit([WEEK1]);
      await o.flush();
      expect(expanded()).toEqual([['Week 1', 'false']]);
    });

    it('opens the rows of another camp when the page moves from one camp to another', async () => {
      await open(CAMP, [WEEK1]);
      expect(expanded()).toEqual([['Week 1', 'true']]);
      await o.harness.navigateByUrl(`${CAMPS_BASE}/fall-break-camp`);
      await o.flush();
      o.subscription(GET_CAMP)!.emit({
        ...CAMP,
        campId: 'cp_fall',
        name: 'Fall Break Camp',
        slug: 'fall-break-camp',
      });
      await o.flush();
      o.subscription(LIST_SESSIONS)!.emit([
        session({ campSessionId: 'cs_fall', name: 'Fall Week', registeredCount: 1 }),
      ]);
      await o.flush();
      expect(expanded()).toEqual([['Fall Week', 'true']]);
    });

    it('an opened list still updates live', async () => {
      await open(CAMP, [WEEK1]);
      asked(LIST_REGISTRANTS, 'cs_week1').emit([MAYA]);
      await o.flush();
      asked(LIST_REGISTRANTS, 'cs_week1').emit([
        MAYA,
        { ...MAYA, registrationId: 'cr_2', name: 'Lee' },
      ]);
      await o.flush();
      expect(registrantRows(items()[0])).toHaveLength(2);
    });
  });
});
