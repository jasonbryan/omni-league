import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { CAMP_WAITLIST_MESSAGES } from '../../../../convex/lib/campWaitlist';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { programRole } from '../../../../convex/lib/permissions';
import { NO_ONE_WAITING } from './camp-waitlist';
import { openAdmin, text } from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-view';
import { PAYMENTS_URL } from './testing/payments-harness';
import {
  expectFeeLimitAlert,
  FEE_LIMIT_READERS,
  overFeeLimitRefusal,
} from './testing/over-fee-limit';
import { BILLING_PAUSES, billReaders } from './testing/billing-pauses';
import {
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  REMOVE_SESSION,
  session,
} from './testing/camp-harness';

const LIST_WAITING = 'campWaitlist:listForSession';

const ENDED = { endDate: '2020-01-08' };
const PROMOTE = 'campWaitlist:promote';

const EDGE_CLASSES = [
  'before:absolute',
  'before:inset-y-0',
  'before:start-0',
  'before:w-px',
  'before:bg-border',
];

const MAYA = {
  campWaitlistEntryId: 'cw_maya',
  name: 'Maya R.',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  requestedAt: Date.UTC(2027, 5, 1, 18),
};
const PAT = {
  campWaitlistEntryId: 'cw_pat',
  name: 'Pat Player',
  requestedAt: Date.UTC(2027, 5, 3, 18),
};

describe('CampManagement waitlist', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(sessions: unknown[], camp: unknown = CAMP) {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(camp);
    await o.flush();
    o.subscription(LIST_SESSIONS)!.emit(sessions);
    await o.flush();
  }

  const FULL = session({ ...ENDED, places: 2, registeredCount: 2, waitlistCount: 2 });
  const WEEK2 = session({
    ...ENDED,
    campSessionId: 'cs_week2',
    name: 'Week 2',
    registeredCount: 0,
  });

  const items = () => [...page.querySelectorAll<HTMLElement>('#sessions-list > li')];
  const item = (name: string) => items().find((li) => text(li.querySelector('h3')) === name)!;
  const toggle = (name = 'Week 1') =>
    item(name).querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  const panel = (name = 'Week 1') => item(name).querySelector<HTMLElement>('app-camp-waitlist');
  const asked = () => o.convex.activeSubscriptions.filter((s) => s.name === LIST_WAITING);
  const promoteCalls = () => o.convex.calls.filter((call) => call.name === PROMOTE);
  const promoteButtons = (name = 'Week 1') => [
    ...panel(name)!.querySelectorAll<HTMLButtonElement>('button'),
  ];
  const rows = (name = 'Week 1') => [
    ...panel(name)!.querySelectorAll<HTMLElement>('tbody tr:not([data-slot="detail-row"])'),
  ];
  const detailRows = (name = 'Week 1') => [
    ...panel(name)!.querySelectorAll<HTMLElement>('tbody tr[data-slot="detail-row"]'),
  ];

  async function openList(name = 'Week 1') {
    toggle(name).click();
    await o.flush();
  }

  describe('the row', () => {
    beforeEach(() => open([FULL, WEEK2]));

    it('says how many wait beside the registered count, and nothing for a session with no one waiting', () => {
      expect(text(toggle('Week 1'))).toBe('2 of 2 registered (2 waiting) in Week 1');
      expect(text(toggle('Week 2'))).toBe('0 of 20 registered in Week 2');
    });

    it('keeps the registered count as its own element', () => {
      expect(text(item('Week 1').querySelector('[data-slot="session-registered"]'))).toBe(
        '2 of 2 registered',
      );
    });

    it('hides Delete while someone waits, even with no registrations', async () => {
      TestBed.resetTestingModule();
      await open([session({ ...ENDED, registeredCount: 0, waitlistCount: 1 })]);
      expect(
        [...item('Week 1').querySelectorAll('button')].map((button) => text(button)),
      ).not.toContain('Delete Week 1');
      expect(o.convex.calls.filter((call) => call.name === REMOVE_SESSION)).toEqual([]);
    });

    it('asks for nothing until the session is opened, then asks for that session only', async () => {
      expect(asked()).toEqual([]);
      await openList();
      expect(asked().map((s) => s.args)).toEqual([{ sessionId: 'cs_week1' }]);
      expect(panel('Week 2')).toBeNull();
    });
  });

  describe('the list', () => {
    beforeEach(async () => {
      await open([FULL, WEEK2]);
      await openList();
    });

    it('shows each person in the order given, with position, guardian, and the day they joined', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(rows().map((row) => [...row.children].map((cell) => text(cell)))).toEqual([
        [
          '1',
          'Maya R. Guardian: Demo Guardian, guardian@example.test',
          'Jun 1, 2027',
          'Maya R. Guardian: Demo Guardian, guardian@example.test',
        ],
        ['2', 'Pat Player', 'Jun 3, 2027', 'Pat Player'],
      ]);
      expect(text(panel()!.querySelector('h4'))).toBe('Waitlist');
    });

    it('names the table by its session and its columns by Position, Name, and Joined, with the name before Joined below sm and after it from sm', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(text(panel()!.querySelector('caption'))).toBe('Waitlist of Week 1');
      expect(panel()!.querySelector('caption')!.classList).toContain('sr-only');
      expect(panel()!.querySelector('[role="region"]')!.getAttribute('aria-label')).toBe(
        'Waitlist of Week 1',
      );
      const headers = [...panel()!.querySelectorAll('thead th')];
      expect(headers.map((th) => text(th))).toEqual(['Position', 'Name', 'Joined', 'Name']);
      expect(headers[1].classList).toContain('sm:hidden');
      expect(headers[3].classList).toContain('max-sm:hidden');
      expect(headers[2].classList).toContain('sm:text-start');
    });

    it('draws the name cell once in each place, one for below sm and one for from sm', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      for (const row of rows()) {
        const cells = [...row.children];
        expect(cells.map((cell) => cell.tagName)).toEqual(['TD', 'TH', 'TD', 'TH']);
        expect(cells[1].classList).toContain('sm:hidden');
        expect(cells[3].classList).toContain('max-sm:hidden');
        expect(text(cells[1])).toBe(text(cells[3]));
        expect(cells[2].classList).toContain('sm:text-start');
      }
    });

    it('draws the name as the row header, with the guardian as a small muted line that does not wrap', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      const [maya, pat] = rows().map((row) => row.querySelector('th')!);
      expect(maya.getAttribute('scope')).toBe('row');
      expect(maya.classList).toContain('whitespace-nowrap');
      expect(
        rows()[0].querySelectorAll('th[scope="row"] [data-slot="waitlist-guardian"]'),
      ).toHaveLength(2);
      const guardian = maya.querySelector('[data-slot="waitlist-guardian"]')!;
      expect([...guardian.classList]).toEqual(
        expect.arrayContaining(['block', 'text-xs', 'font-normal', 'text-muted-foreground']),
      );
      expect(guardian.classList).not.toContain('wrap-anywhere');
      expect(text(guardian)).toBe('Guardian: Demo Guardian, guardian@example.test');
      expect(pat.querySelector('[data-slot="waitlist-guardian"]')).toBeNull();
    });

    it('draws no Promote column while the session is full', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(panel()!.querySelectorAll('thead th')).toHaveLength(4);
      expect(rows().map((row) => row.querySelectorAll('th, td').length)).toEqual([4, 4]);
    });

    it('keeps the guardian line in the name cell while the session is full, with no detail row', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(detailRows()).toEqual([]);
      expect(panel()!.querySelectorAll('tbody tr')).toHaveLength(2);
      expect(panel()!.querySelectorAll('[rowspan]')).toHaveLength(0);
      const desktopName = rows()[0].querySelector('th.max-sm\\:hidden')!;
      expect(text(desktopName.querySelector('[data-slot="waitlist-guardian"]'))).toBe(
        'Guardian: Demo Guardian, guardian@example.test',
      );
      expect(desktopName.querySelector('.sr-only')).toBeNull();
    });

    it('shrinks Position and Joined to their content from sm, so the name takes the room', async () => {
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      const headers = [...panel()!.querySelectorAll('thead th')];
      expect(headers.map((th) => th.classList.contains('sm:w-0'))).toEqual([
        true,
        false,
        true,
        false,
      ]);
    });

    it('empty: says no one is waiting', async () => {
      asked()[0].emit([]);
      await o.flush();
      expect(text(panel()!.querySelector('[data-slot="waitlist-empty"]'))).toBe(NO_ONE_WAITING);
      expect(NO_ONE_WAITING).toBe('No one is waiting.');
    });

    it('loading: a skeleton and a polite status until the list arrives', () => {
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the waitlist.');
      expectSkeletonBoxes(panel()!, { 'rounded-md': 8 });
    });

    it('error: an alert that never carries the error message, with a Try again link', async () => {
      asked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = panel()!.querySelector('[role="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The waitlist could not be loaded.',
      );
      expect(page.textContent).not.toContain('secret');
      expect(alert.querySelector<HTMLAnchorElement>('a')?.getAttribute('href')).toBe(CAMP_URL);
    });
  });

  describe('the loading skeleton', () => {
    const showList = async (name: string) => {
      if (toggle(name).getAttribute('aria-expanded') === 'false') await openList(name);
    };
    const skeletonRows = () => panel()!.querySelectorAll('tbody tr');
    const headers = () => [...panel()!.querySelectorAll('thead th')].map((th) => text(th));

    it('draws a row for each person waiting, and the note about no free place, so the rows below do not move when the list answers', async () => {
      await open([session({ places: 1, registeredCount: 1, waitlistCount: 3 })]);
      await showList('Week 1');
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the waitlist.');
      expect(skeletonRows()).toHaveLength(3);
      expectSkeletonBoxes(panel()!, { 'rounded-md': 12 });
      expect(text(panel()!.querySelector('p[aria-hidden="true"]'))).toBe(
        CAMP_WAITLIST_MESSAGES.noFreePlace,
      );
    });

    it('draws the table of the rows: the same header row and caption, with no Promote column while full', async () => {
      await open([session({ places: 1, registeredCount: 1, waitlistCount: 2 })]);
      await showList('Week 1');
      expect(text(panel()!.querySelector('caption'))).toBe('Waitlist of Week 1');
      expect(headers()).toEqual(['Position', 'Name', 'Joined', 'Name']);
      expect([...skeletonRows()].map((row) => row.children.length)).toEqual([4, 4]);
      expect(panel()!.querySelector('tbody th')!.getAttribute('scope')).toBe('row');
    });

    it('is hidden from a screen reader and holds nothing that takes focus', async () => {
      await open([session({ places: 3, registeredCount: 1, waitlistCount: 2 })]);
      await showList('Week 1');
      const hidden = panel()!.querySelector('table')!.closest('[aria-hidden="true"]')!;
      expect(hidden).not.toBeNull();
      expect(
        hidden.querySelectorAll('button, a, [tabindex], [role="region"], input, select, textarea'),
      ).toHaveLength(0);
    });

    it('draws the Promote button on the first row when a place is free', async () => {
      await open([session({ places: 3, registeredCount: 1, waitlistCount: 2 })]);
      await showList('Week 1');
      expect(skeletonRows()).toHaveLength(2);
      expectSkeletonBoxes(panel()!, { 'rounded-md': 8, 'rounded-lg': 1 });
      expect(headers()).toEqual(['Position', 'Name', 'Joined', 'Name', '']);
      expect([...skeletonRows()].map((row) => row.children.length)).toEqual([5, 5]);
      expect(skeletonRows()[0].querySelectorAll('.rounded-lg')).toHaveLength(1);
      expect(skeletonRows()[1].querySelectorAll('.rounded-lg')).toHaveLength(0);
      expect(panel()!.querySelector('p[aria-hidden="true"]')).toBeNull();
    });

    it('orders the skeleton as the table: the name before Joined below sm and after it from sm, with the edge on the Promote column', async () => {
      await open([session({ places: 3, registeredCount: 1, waitlistCount: 2 })]);
      await showList('Week 1');
      for (const row of skeletonRows()) {
        const cells = [...row.children];
        expect(cells[1].classList).toContain('sm:hidden');
        expect(cells[3].classList).toContain('max-sm:hidden');
        expect(cells[2].classList).toContain('sm:text-start');
        expect([...cells[4].classList]).toEqual(expect.arrayContaining(EDGE_CLASSES));
        expect(cells[4].classList).toContain('relative');
      }
      const headerCells = [...panel()!.querySelectorAll('thead th')];
      expect([...headerCells[4].classList]).toEqual(expect.arrayContaining(EDGE_CLASSES));
    });

    it('shrinks Position, Joined, and Promote to their content from sm, as the loaded table does', async () => {
      await open([session({ places: 3, registeredCount: 1, waitlistCount: 2 })]);
      await showList('Week 1');
      const headerCells = [...panel()!.querySelectorAll('thead th')];
      expect(headerCells.map((th) => th.classList.contains('sm:w-0'))).toEqual([
        true,
        false,
        true,
        false,
        true,
      ]);
    });

    it('draws one line the height of the empty text when no one is waiting', async () => {
      await open([session({ registeredCount: 1 })]);
      await showList('Week 1');
      expectSkeletonBoxes(panel()!, { 'rounded-md': 1 });
      expect(panel()!.querySelector('[data-slot="skeleton"]')!.classList).toContain('h-lh');
    });
  });

  describe('offline', () => {
    const LINE = "The waitlist shows when you're connected.";
    afterEach(() => vi.restoreAllMocks());

    const line = () => panel()!.querySelector<HTMLElement>('[data-slot="offline-line"]');
    const goOffline = async () => {
      setBrowserOnline(false);
      await o.flush();
    };

    beforeEach(() => open([FULL, WEEK2]));

    it('keeps the Waitlist heading and shows the line, with no status, in place of the skeleton and the loading status', async () => {
      await openList();
      await goOffline();
      expect(text(panel()!.querySelector('h4'))).toBe('Waitlist');
      expect(text(line())).toBe(LINE);
      expect(line()!.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      expect(
        [...panel()!.querySelectorAll('[role="status"]')].map((status) => text(status)),
      ).toEqual(['']);
      expect(panel()!.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(panel()!.querySelector('[data-slot="waitlist-offline"]')).toBeNull();
      expect(panel()!.textContent).not.toContain("You're offline.");
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });

    it('shows the skeleton and the loading status, and no line, while online', async () => {
      await openList();
      expect(line()).toBeNull();
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the waitlist.');
    });

    it('keeps the rows of a list that answered online', async () => {
      await openList();
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(rows()).toHaveLength(2);
    });

    it('shows the error alert, not the line, when the query failed', async () => {
      await openList();
      asked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(text(panel()!.querySelector('[data-slot="alert-title"]'))).toBe(
        'The waitlist could not be loaded.',
      );
    });

    it('takes no focus when it appears, and leaves focus where it was', async () => {
      await openList();
      toggle().focus();
      await goOffline();
      expect(line()).not.toBeNull();
      expect(document.activeElement).toBe(toggle());
    });

    it('shows the rows without a reload when the connection returns and the list answers', async () => {
      await openList();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      expect(line()).toBeNull();
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(rows()).toHaveLength(2);
    });

    it('shows the empty state when the connection returns and no one waits', async () => {
      await openList();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      asked()[0].emit([]);
      await o.flush();
      expect(text(panel()!.querySelector('[data-slot="waitlist-empty"]'))).toBe(NO_ONE_WAITING);
    });
  });

  describe('promoting', () => {
    const withPlace = session({ ...ENDED, places: 3, registeredCount: 2, waitlistCount: 2 });

    async function openWith(row: unknown, camp?: unknown) {
      await open([row], camp);
      await openList();
      asked()[0].emit([MAYA, PAT]);
      await o.flush();
    }

    it('offers Promote on the first person only, named for a screen reader, when a place is free', async () => {
      await openWith(withPlace);
      expect(promoteButtons().map((button) => text(button))).toEqual(['Promote Maya R.']);
      expect(rows()[0].querySelector('button')).not.toBeNull();
      expect(rows()[1].querySelector('button')).toBeNull();
      expect(panel()!.querySelector('[data-slot="waitlist-note"]')).toBeNull();
    });

    it('pins the Promote column at the end, with a header only a screen reader reads, and shows the button as an icon below sm', async () => {
      await openWith(withPlace);
      const headers = [...panel()!.querySelectorAll('thead th')];
      expect(headers.map((th) => text(th))).toEqual([
        'Position',
        'Name',
        'Joined',
        'Name',
        'Promote',
      ]);
      expect([...headers[4].classList]).toEqual(
        expect.arrayContaining(['sticky', 'end-0', 'sm:w-0']),
      );
      expect(headers[4].querySelector('span')!.classList).toContain('sr-only');
      expect(rows().map((row) => row.querySelectorAll('th, td').length)).toEqual([5, 5]);
      expect([...rows()[0].querySelector('td:last-child')!.classList]).toEqual(
        expect.arrayContaining(['sticky', 'end-0']),
      );
      expect(text(promoteButtons()[0].querySelector('span.max-sm\\:sr-only'))).toBe('Promote');
    });

    it('draws an edge on every pinned cell, header and body, so text under it reads as covered', async () => {
      await openWith(withPlace);
      const pinned = [
        panel()!.querySelector('thead th:last-child')!,
        ...rows().map((row) => row.querySelector('td:last-child')!),
      ];
      expect(pinned).toHaveLength(3);
      for (const cell of pinned) {
        expect([...cell.classList]).toEqual(expect.arrayContaining(EDGE_CLASSES));
      }
    });

    describe('the detail row from sm', () => {
      const detailRowOf = (row: HTMLElement) => {
        const next = row.nextElementSibling as HTMLElement | null;
        return next?.getAttribute('data-slot') === 'detail-row' ? next : null;
      };

      it('puts a guardian line in a row of its own under the entry, hidden from a screen reader, with its one cell hidden below sm while the row stays in the grid', async () => {
        await openWith(withPlace);
        const detail = detailRowOf(rows()[0])!;
        expect(detail).not.toBeNull();
        expect(detail.getAttribute('aria-hidden')).toBe('true');
        expect(detail.classList).not.toContain('max-sm:collapse');
        expect(detail.classList).not.toContain('max-sm:hidden');
        const cells = [...detail.children];
        expect(cells.map((cell) => cell.tagName)).toEqual(['TD']);
        expect(cells[0].getAttribute('colspan')).toBe('3');
        expect([...cells[0].classList]).toEqual(
          expect.arrayContaining([
            'max-sm:hidden',
            'text-xs',
            'text-muted-foreground',
            'whitespace-nowrap',
          ]),
        );
        expect(text(cells[0].querySelector('[data-slot="waitlist-guardian"]'))).toBe(
          'Guardian: Demo Guardian, guardian@example.test',
        );
      });

      it('spans Promote over both rows, lets the detail row draw the border, and keeps the line in the row header for a screen reader', async () => {
        await openWith(withPlace);
        const [maya] = rows();
        expect(maya.querySelector('td:last-child')!.getAttribute('rowspan')).toBe('2');
        expect(maya.classList).toContain('sm:border-b-0');
        const desktopName = maya.querySelector('th.max-sm\\:hidden')!;
        expect(text(desktopName.querySelector('.sr-only'))).toBe(
          'Guardian: Demo Guardian, guardian@example.test',
        );
        expect(desktopName.querySelector('[data-slot="waitlist-guardian"]')).toBeNull();
        expect(text(desktopName)).toBe('Maya R. Guardian: Demo Guardian, guardian@example.test');
        const phoneName = maya.querySelector('th.sm\\:hidden')!;
        expect(text(phoneName.querySelector('[data-slot="waitlist-guardian"]'))).toBe(
          'Guardian: Demo Guardian, guardian@example.test',
        );
      });

      it('draws no detail row and no rowspan for an entry with no guardian', async () => {
        await openWith(withPlace);
        const pat = rows()[1];
        expect(detailRowOf(pat)).toBeNull();
        expect(pat.querySelector('[rowspan]')).toBeNull();
        expect(pat.classList).not.toContain('sm:border-b-0');
        expect(detailRows()).toHaveLength(1);
      });
    });

    it('offers no Promote when no place is free, and says how to make one', async () => {
      await openWith(FULL);
      expect(promoteButtons()).toEqual([]);
      expect(text(panel()!.querySelector('[data-slot="waitlist-note"]'))).toBe(
        CAMP_WAITLIST_MESSAGES.noFreePlace,
      );
    });

    it('acts at once, with a pending state, then says who has a place, in a status that takes focus', async () => {
      await openWith(withPlace);
      promoteButtons()[0].click();
      await o.flush();
      expect(promoteCalls().map((call) => call.args)).toEqual([{ campWaitlistEntryId: 'cw_maya' }]);
      const button = promoteButtons()[0];
      expect(text(button)).toBe('Promoting… Maya R.');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      promoteCalls()[0].resolve({ registrationId: 'cr_1' });
      asked()[0].emit([PAT]);
      await o.flush();
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('status');
      expect(text(alert)).toBe('Maya R. has a place. Registered for Week 1.');
      expect(document.activeElement).toBe(alert);
      expect(rows().map((row) => text(row))).toEqual([
        expect.stringMatching(/^1 Pat Player Jun 3, 2027/),
      ]);
    });

    it('a second press while pending sends nothing more', async () => {
      await openWith(withPlace);
      promoteButtons()[0].click();
      promoteButtons()[0].click();
      await o.flush();
      expect(promoteCalls()).toHaveLength(1);
    });

    it('a refusal shows its message in an alert that takes focus, and keeps the row', async () => {
      await openWith(withPlace);
      promoteButtons()[0].click();
      await o.flush();
      promoteCalls()[0].reject(
        new ConvexError({ code: 'noFreePlace', message: CAMP_WAITLIST_MESSAGES.noFreePlace }),
      );
      await o.flush();
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        `Maya R. could not be given a place. ${CAMP_WAITLIST_MESSAGES.noFreePlace}`,
      );
      expect(document.activeElement).toBe(alert);
      expect(rows()).toHaveLength(2);
    });

    it('says the organization takes no payments, in an alert that takes focus, and keeps the row', async () => {
      await openWith(withPlace);
      promoteButtons()[0].click();
      await o.flush();
      promoteCalls()[0].reject(
        new ConvexError({
          code: 'payments_unavailable',
          organizationName: 'Gulf Coast Sport & Social',
        }),
      );
      await o.flush();
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        "Maya R. could not be given a place. Gulf Coast Sport & Social isn't taking payments right now, so Maya R. can't be given a place.",
      );
      expect(document.activeElement).toBe(alert);
      expect(rows()).toHaveLength(2);
    });

    describe.each(BILLING_PAUSES)('while $pause', ({ refusal, expectAlert }) => {
      it.each(billReaders(PAYMENTS_URL))(
        'says what ends it to $reader, and keeps the row',
        async ({ role, paymentsPath, asksOwner }) => {
          await openWith(withPlace, { ...CAMP, role: programRole(role, true) });
          promoteButtons()[0].click();
          await o.flush();
          promoteCalls()[0].reject(refusal());
          await o.flush();
          expectAlert(panel()!.querySelector('[role="alert"]'), {
            title: 'Maya R. could not be given a place.',
            paymentsPath,
            asksOwner,
          });
          expect(rows()).toHaveLength(2);
        },
      );
    });

    it.each(FEE_LIMIT_READERS)(
      'over the billed fee cap, tells $reader what lifts it, and keeps the row',
      async ({ role, lift, says, linked }) => {
        await openWith(withPlace, { ...CAMP, role: programRole(role, true) });
        promoteButtons()[0].click();
        await o.flush();
        promoteCalls()[0].reject(overFeeLimitRefusal(lift));
        await o.flush();
        expectFeeLimitAlert(panel()!.querySelector('[role="alert"]'), {
          title: 'Maya R. could not be given a place.',
          says,
          paymentsPath: linked ? PAYMENTS_URL : null,
        });
        expect(rows()).toHaveLength(2);
      },
    );

    it('any other failure says to check the connection and never shows the server detail', async () => {
      await openWith(withPlace);
      promoteButtons()[0].click();
      await o.flush();
      promoteCalls()[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(text(panel()!.querySelector('[data-slot="alert"]'))).toBe(
        'Maya R. could not be given a place. Check your connection and try again.',
      );
      expect(page.textContent).not.toContain('secret');
    });

    it('offline: refuses with the offline alert, sends nothing, and says the person still waits', async () => {
      await openWith(withPlace);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      const button = promoteButtons()[0];
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.classList.contains('opacity-50')).toBe(true);
      button.click();
      await o.flush();
      expect(promoteCalls()).toEqual([]);
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(text(alert)).toBe(
        "You're offline. Nothing was sent. Maya R. is still waiting. Try again when you’re connected.",
      );
      expect(document.activeElement).toBe(alert);
      vi.restoreAllMocks();
    });
  });
});
