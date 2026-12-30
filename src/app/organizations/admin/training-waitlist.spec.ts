import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { TRAINING_WAITLIST_MESSAGES } from '../../../../convex/lib/trainingWaitlist';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { SUPPORT_CONTACT } from '../../verify-email/support-contact';
import { programRole } from '../../../../convex/lib/permissions';
import { NO_ONE_WAITING_FOR_SERIES, PROMOTE_HINT } from './training-waitlist';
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
  CLASSES,
  GET_TRAINING,
  LIST_CLASSES,
  PUBLISHED_TRAINING,
  TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from './testing/training-harness';

const LIST_WAITING = 'trainingWaitlist:listForTraining';
const PROMOTE = 'trainingWaitlist:promote';

const EDGE_CLASSES = [
  'before:absolute',
  'before:inset-y-0',
  'before:start-0',
  'before:w-px',
  'before:bg-border',
];

const MAYA = {
  trainingWaitlistEntryId: 'tw_maya',
  name: 'Maya R.',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  requestedAt: Date.UTC(2027, 0, 1, 18),
  canPromote: true,
  hasPlace: true,
};
const PAT = {
  trainingWaitlistEntryId: 'tw_pat',
  name: 'Pat Player',
  requestedAt: Date.UTC(2027, 0, 3, 18),
  canPromote: false,
  hasPlace: true,
};
const SAM = {
  trainingWaitlistEntryId: 'tw_sam',
  name: 'Sam R.',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  requestedAt: Date.UTC(2027, 0, 4, 18),
  canPromote: false,
  hasPlace: false,
  classId: 'tc_2',
  classDate: '2027-02-09',
};

describe('TrainingManagement waitlist', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  async function open(training: unknown = { ...PUBLISHED_TRAINING, waitlistCount: 2 }) {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 1, 1, 12, 0, 0) });
    o = await openAdmin(TRAINING_ROUTES, TRAINING_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_TRAINING)!.emit(training);
    await o.flush();
    o.subscription(LIST_CLASSES)!.emit(CLASSES);
    await o.flush();
  }
  afterEach(() => vi.useRealTimers());

  const panel = () => page.querySelector<HTMLElement>('app-training-waitlist');
  const asked = () => o.convex.activeSubscriptions.filter((s) => s.name === LIST_WAITING);
  const promoteCalls = () => o.convex.calls.filter((call) => call.name === PROMOTE);
  const rows = () => [
    ...panel()!.querySelectorAll<HTMLElement>('tbody tr:not([data-slot="detail-row"])'),
  ];
  const detailRowOf = (row: HTMLElement) => {
    const next = row.nextElementSibling as HTMLElement | null;
    return next?.getAttribute('data-slot') === 'detail-row' ? next : null;
  };
  const promoteButton = () => panel()!.querySelector<HTMLButtonElement>('tbody button')!;
  const answer = async (value: unknown[]) => {
    asked()[0].emit(value);
    await o.flush();
  };

  describe('the section', () => {
    it('is on a published program with classes, with its own heading and an anchor', async () => {
      await open();
      expect(panel()).not.toBeNull();
      expect(panel()!.querySelector('section')?.id).toBe('waitlist');
      expect(text(panel()!.querySelector('h2'))).toBe('Waitlist');
      expect(asked().map((s) => s.args)).toEqual([{ trainingId: 'tr_serving' }]);
    });

    it('is left out of a draft, which no one can wait for', async () => {
      await open({ ...TRAINING, status: 'draft' });
      expect(panel()).toBeNull();
      expect(asked()).toEqual([]);
    });
  });

  describe('the list', () => {
    beforeEach(() => open());

    it('shows each person in the order given: position, name, guardian, kind, and the day they joined', async () => {
      await answer([MAYA, PAT]);
      expect(rows().map((row) => text(row))).toEqual([
        expect.stringMatching(
          /^1\s*Maya R\.\s*Guardian: Demo Guardian, guardian@example\.test\s*Series\s*Jan 1, 2027\s*Maya R\.\s*Guardian: Demo Guardian, guardian@example\.test\s*Promote Maya R\.$/,
        ),
        expect.stringMatching(
          /^2\s*Pat Player\s*Series\s*Jan 3, 2027\s*Pat Player\s*Promote Pat Player$/,
        ),
      ]);
      expect(text(panel()!.querySelector('[data-slot="waitlist-count"]'))).toBe('2 waiting');
      expect(panel()!.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(
        'Waitlist of Tuesday Serving Clinic',
      );
    });

    it('names its columns Position, Name, Waiting for, Joined, and Name again, the one for below sm before Waiting for and the one for from sm after Joined', async () => {
      await answer([MAYA, SAM]);
      const headerCells = [...panel()!.querySelectorAll('thead th')];
      expect(headerCells.map((th) => text(th))).toEqual([
        'Position',
        'Name',
        'Waiting for',
        'Joined',
        'Name',
        'Promote',
      ]);
      expect(headerCells[1].classList).toContain('sm:hidden');
      expect(headerCells[4].classList).toContain('max-sm:hidden');
      expect(headerCells[3].classList).toContain('sm:text-start');
      for (const row of rows()) {
        const cells = [...row.children];
        expect(cells.map((cell) => cell.tagName)).toEqual(['TD', 'TH', 'TD', 'TD', 'TH', 'TD']);
        expect(cells[1].classList).toContain('sm:hidden');
        expect(cells[4].classList).toContain('max-sm:hidden');
        expect(text(cells[1])).toBe(text(cells[4]));
        expect(cells[3].classList).toContain('sm:text-start');
      }
    });

    it('draws an edge on every pinned cell, header and body, so text under it reads as covered', async () => {
      await answer([MAYA, PAT]);
      const pinned = [
        panel()!.querySelector('thead th:last-child')!,
        ...rows().map((row) => row.querySelector('td:last-child')!),
      ];
      expect(pinned).toHaveLength(3);
      for (const cell of pinned) {
        expect([...cell.classList]).toEqual(
          expect.arrayContaining(['sticky', 'end-0', ...EDGE_CLASSES]),
        );
      }
    });

    it('marks a class entry "This class", and a series entry "Series"', async () => {
      await answer([MAYA, SAM]);
      expect(rows().map((row) => text(row.querySelector('[data-slot="waiting-kind"]')))).toEqual([
        'Series',
        'This class',
      ]);
    });

    it('names the class and its day in the name cell, which stays in view beside the pinned Promote, before any guardian line', async () => {
      await answer([MAYA, SAM, { ...PAT, classId: 'tc_2', classDate: '2027-02-09' }]);
      const detail = (index: number) =>
        rows()[index].querySelector('th[scope="row"] [data-slot="waiting-detail"]');
      expect(text(detail(0))).toBe('Guardian: Demo Guardian, guardian@example.test');
      expect(text(detail(1))).toBe('For Feb 9 · Guardian: Demo Guardian, guardian@example.test');
      expect(text(detail(2))).toBe('For Feb 9');
      expect(text(rows()[1].querySelector('[data-slot="waiting-class"]'))).toBe('For Feb 9');
      expect(rows()[0].querySelector('[data-slot="waiting-class"]')).toBeNull();
      expect(detail(2)!.classList).toContain('block');
    });

    describe('the detail row from sm', () => {
      const SERIES_ADULT = { ...PAT, trainingWaitlistEntryId: 'tw_series_adult' };
      const CLASS_ADULT = {
        ...PAT,
        trainingWaitlistEntryId: 'tw_class_adult',
        classId: 'tc_2',
        classDate: '2027-02-09',
      };

      it('puts the detail line in a row of its own under the entry, hidden from a screen reader, with its one cell hidden below sm while the row stays in the grid', async () => {
        await answer([MAYA, SAM, CLASS_ADULT]);
        const lines = [
          'Guardian: Demo Guardian, guardian@example.test',
          'For Feb 9 · Guardian: Demo Guardian, guardian@example.test',
          'For Feb 9',
        ];
        for (const [index, line] of lines.entries()) {
          const detail = detailRowOf(rows()[index])!;
          expect(detail).not.toBeNull();
          expect(detail.getAttribute('aria-hidden')).toBe('true');
          expect(detail.classList).not.toContain('max-sm:collapse');
          expect(detail.classList).not.toContain('max-sm:hidden');
          const cells = [...detail.children];
          expect(cells.map((cell) => cell.tagName)).toEqual(['TD']);
          expect(cells[0].getAttribute('colspan')).toBe('4');
          expect([...cells[0].classList]).toEqual(
            expect.arrayContaining([
              'max-sm:hidden',
              'text-xs',
              'text-muted-foreground',
              'whitespace-nowrap',
            ]),
          );
          expect(text(cells[0].querySelector('[data-slot="waiting-detail"]'))).toBe(line);
        }
        const sam = detailRowOf(rows()[1])!;
        expect(text(sam.querySelector('[data-slot="waiting-class"]'))).toBe('For Feb 9');
        expect(text(sam.querySelector('[data-slot="waiting-guardian"]'))).toBe(
          'Guardian: Demo Guardian, guardian@example.test',
        );
      });

      it('spans Promote over both rows, lets the detail row draw the border, and keeps the line in the row header for a screen reader', async () => {
        await answer([MAYA, SAM]);
        for (const [index, line] of [
          'Guardian: Demo Guardian, guardian@example.test',
          'For Feb 9 · Guardian: Demo Guardian, guardian@example.test',
        ].entries()) {
          const row = rows()[index];
          expect(row.querySelector('td:last-child')!.getAttribute('rowspan')).toBe('2');
          expect(row.classList).toContain('sm:border-b-0');
          const desktopName = row.querySelector('th.max-sm\\:hidden')!;
          expect(text(desktopName.querySelector('.sr-only'))).toBe(line);
          expect(desktopName.querySelector('[data-slot="waiting-detail"]')).toBeNull();
          const phoneName = row.querySelector('th.sm\\:hidden')!;
          expect(text(phoneName.querySelector('[data-slot="waiting-detail"]'))).toBe(line);
        }
      });

      it('draws no detail row and no rowspan for an adult waiting for the series', async () => {
        await answer([MAYA, SERIES_ADULT]);
        const adult = rows()[1];
        expect(detailRowOf(adult)).toBeNull();
        expect(adult.querySelector('[rowspan]')).toBeNull();
        expect(adult.classList).not.toContain('sm:border-b-0');
        expect(panel()!.querySelectorAll('tbody tr[data-slot="detail-row"]')).toHaveLength(1);
      });

      it('shrinks Position, Waiting for, Joined, and Promote to their content from sm, so the name takes the room', async () => {
        await answer([MAYA]);
        const headerCells = [...panel()!.querySelectorAll('thead th')];
        expect(headerCells.map((th) => th.classList.contains('sm:w-0'))).toEqual([
          true,
          false,
          true,
          true,
          false,
          true,
        ]);
      });
    });

    it('keeps each name and guardian line on one line, so a row keeps its height', async () => {
      await answer([MAYA]);
      expect(rows()[0].querySelector('th')!.classList).toContain('whitespace-nowrap');
    });

    it('empty: says no one is waiting', async () => {
      await answer([]);
      expect(text(panel()!.querySelector('[data-slot="waitlist-empty"]'))).toBe(
        NO_ONE_WAITING_FOR_SERIES,
      );
      expect(panel()!.querySelector('[data-slot="waitlist-count"]')).toBeNull();
    });

    it('loading: a skeleton table of the rows that wait, and a polite status', () => {
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the waitlist.');
      expect(panel()!.querySelectorAll('tbody tr')).toHaveLength(2);
      expectSkeletonBoxes(panel()!, { 'rounded-md': 10, 'rounded-lg': 2 });
    });

    it('loading: draws the table in the loaded order, with the edge on the Promote column', () => {
      const headerCells = [...panel()!.querySelectorAll('thead th')];
      expect(headerCells.map((th) => text(th))).toEqual([
        'Position',
        'Name',
        'Waiting for',
        'Joined',
        'Name',
        '',
      ]);
      expect(headerCells[1].classList).toContain('sm:hidden');
      expect(headerCells[4].classList).toContain('max-sm:hidden');
      expect([...headerCells[5].classList]).toEqual(expect.arrayContaining(EDGE_CLASSES));
      expect(headerCells.map((th) => th.classList.contains('sm:w-0'))).toEqual([
        true,
        false,
        true,
        true,
        false,
        true,
      ]);
      for (const row of rows()) {
        const cells = [...row.children];
        expect(cells[1].classList).toContain('sm:hidden');
        expect(cells[4].classList).toContain('max-sm:hidden');
        expect(cells[3].classList).toContain('sm:text-start');
        expect([...cells[5].classList]).toEqual(
          expect.arrayContaining([...EDGE_CLASSES, 'relative']),
        );
      }
    });

    it('error: an alert that never carries the error message, with a Try again link', async () => {
      asked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      const alert = panel()!.querySelector('[role="alert"]')!;
      expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
        'The waitlist could not be loaded.',
      );
      expect(page.textContent).not.toContain('secret');
      expect(alert.querySelector<HTMLAnchorElement>('a')?.getAttribute('href')).toBe(TRAINING_URL);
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

    beforeEach(() => open());

    it('keeps the heading and the count and shows the line, with no status, in place of the skeleton and the loading status', async () => {
      await goOffline();
      expect(text(panel()!.querySelector('h2'))).toBe('Waitlist');
      expect(text(panel()!.querySelector('[data-slot="waitlist-count"]'))).toBe('2 waiting');
      expect(text(line())).toBe(LINE);
      expect(line()!.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      expect(
        [...panel()!.querySelectorAll('[role="status"]')].map((status) => text(status)),
      ).toEqual(['']);
      expect(panel()!.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(panel()!.querySelector('[data-slot="waitlist-offline"]')).toBeNull();
      expect(panel()!.textContent).not.toContain("You're offline.");
    });

    it('shows the skeleton and the loading status, and no line, while online', () => {
      expect(line()).toBeNull();
      expect(text(panel()!.querySelector('[role="status"]'))).toBe('Loading the waitlist.');
    });

    it('keeps the rows of a list that answered online', async () => {
      await answer([MAYA, PAT]);
      await goOffline();
      expect(line()).toBeNull();
      expect(rows()).toHaveLength(2);
    });

    it('shows the error alert, not the line, when the query failed', async () => {
      asked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(text(panel()!.querySelector('[data-slot="alert-title"]'))).toBe(
        'The waitlist could not be loaded.',
      );
    });

    it('takes no focus when it appears, and leaves focus where it was', async () => {
      const heading = panel()!.querySelector<HTMLElement>('h2')!;
      heading.focus();
      await goOffline();
      expect(line()).not.toBeNull();
      expect(document.activeElement).toBe(heading);
    });

    it('shows the rows without a reload when the connection returns and the list answers', async () => {
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      expect(line()).toBeNull();
      await answer([MAYA, PAT]);
      expect(rows()).toHaveLength(2);
    });

    it('shows the empty state when the connection returns and no one waits', async () => {
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      await answer([]);
      expect(text(panel()!.querySelector('[data-slot="waitlist-empty"]'))).toBe(
        NO_ONE_WAITING_FOR_SERIES,
      );
    });
  });

  describe('loading with no one waiting', () => {
    it('holds one line of room, as the empty message does', async () => {
      await open({ ...PUBLISHED_TRAINING });
      expect(panel()!.querySelectorAll('tbody')).toHaveLength(0);
      expectSkeletonBoxes(panel()!, { 'rounded-md': 1 });
    });
  });

  describe('promoting', () => {
    beforeEach(async () => {
      await open();
      await answer([MAYA, PAT]);
    });

    it('offers Promote on every row, named for a screen reader, and dims the rows that cannot be promoted', () => {
      expect([...panel()!.querySelectorAll('tbody button')].map((b) => text(b))).toEqual([
        'Promote Maya R.',
        'Promote Pat Player',
      ]);
      expect(rows()[0].querySelector('button')!.getAttribute('aria-disabled')).toBeNull();
      expect(rows()[1].querySelector('button')!.getAttribute('aria-disabled')).toBe('true');
      expect(rows()[1].querySelector('button')!.classList).toContain('opacity-50');
    });

    it('says a class entry was registered for its class', async () => {
      await answer([{ ...SAM, canPromote: true, hasPlace: true }]);
      promoteButton().click();
      await o.flush();
      expect(promoteCalls().map((call) => call.args)).toEqual([
        { trainingWaitlistEntryId: 'tw_sam' },
      ]);
      promoteCalls()[0].resolve({ registrationId: 'tr_1' });
      await answer([]);
      expect(text(panel()!.querySelector('[data-slot="alert"]'))).toBe(
        'Sam R. has a place. Registered for Tue, Feb 9, 2027 of Tuesday Serving Clinic.',
      );
    });

    it('acts at once, with a pending state, then says who has a place, in a status that takes focus', async () => {
      promoteButton().click();
      await o.flush();
      expect(promoteCalls().map((call) => call.args)).toEqual([
        { trainingWaitlistEntryId: 'tw_maya' },
      ]);
      expect(text(promoteButton())).toBe('Promoting… Maya R.');
      expect(promoteButton().getAttribute('aria-disabled')).toBe('true');
      promoteCalls()[0].resolve({ registrationId: 'tr_1' });
      await answer([PAT]);
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('status');
      expect(text(alert)).toBe(
        'Maya R. has a place. Registered for every class of Tuesday Serving Clinic.',
      );
      expect(document.activeElement).toBe(alert);
      expect(rows().map((row) => text(row))).toEqual([expect.stringMatching(/^1\s*Pat Player/)]);
    });

    it('a second press while pending sends nothing more', async () => {
      promoteButton().click();
      promoteButton().click();
      await o.flush();
      expect(promoteCalls()).toHaveLength(1);
    });

    it('a refusal shows its message in an alert that takes focus, and keeps the row', async () => {
      promoteButton().click();
      await o.flush();
      promoteCalls()[0].reject(
        new ConvexError({ code: 'notNext', message: TRAINING_WAITLIST_MESSAGES.notNext }),
      );
      await o.flush();
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        `Maya R. could not be given a place. ${TRAINING_WAITLIST_MESSAGES.notNext}`,
      );
      expect(document.activeElement).toBe(alert);
      expect(rows()).toHaveLength(2);
    });

    it('says the organization takes no payments, in an alert that takes focus, and keeps the row', async () => {
      promoteButton().click();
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

    it.each([
      {
        payment: 'is not finished',
        message: TRAINING_WAITLIST_MESSAGES.classPaymentOpen('Maya R.'),
      },
      {
        payment: "can't be confirmed",
        message: TRAINING_WAITLIST_MESSAGES.classPaymentUnconfirmed('Maya R.'),
      },
    ])('says why no series replaces a class whose payment $payment', async ({ message }) => {
      promoteButton().click();
      await o.flush();
      promoteCalls()[0].reject(new ConvexError({ code: 'classPaymentOpen', message }));
      await o.flush();
      const alert = panel()!.querySelector('[data-slot="alert"]');
      expect(text(alert)).toBe(`Maya R. could not be given a place. ${message}`);
      expect(document.activeElement).toBe(alert);
    });

    it('any other failure says to check the connection and never shows the server detail', async () => {
      promoteButton().click();
      await o.flush();
      promoteCalls()[0].reject(new Error('Server Error: secret'));
      await o.flush();
      expect(text(panel()!.querySelector('[data-slot="alert"]'))).toBe(
        'Maya R. could not be given a place. Check your connection and try again.',
      );
      expect(page.textContent).not.toContain('secret');
    });

    it('offline: refuses with the offline alert, sends nothing, and says the person still waits', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await o.harness.fixture.whenStable();
      expect(promoteButton().getAttribute('aria-disabled')).toBe('true');
      expect(promoteButton().classList).toContain('opacity-50');
      promoteButton().click();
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

  describe('the support address beside a refusal', () => {
    const contact = () => panel()!.querySelector('[data-testid="support-contact"] a');
    const refuse = async (refusal: Record<string, unknown>) => {
      promoteButton().click();
      await o.flush();
      promoteCalls()
        .at(-1)!
        .reject(new ConvexError({ code: 'classPaymentOpen', ...refusal }));
      await o.flush();
    };

    beforeEach(async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: SUPPORT_CONTACT, useValue: 'help@example.com' }],
      });
      await open();
      await answer([MAYA, PAT]);
    });

    it('is shown only when a class payment can’t be confirmed, which support settles', async () => {
      expect(contact()).toBeNull();
      await refuse({
        message: TRAINING_WAITLIST_MESSAGES.classPaymentUnconfirmed('Maya R.'),
        unconfirmed: true,
      });
      expect(contact()?.getAttribute('href')).toBe('mailto:help@example.com');
      await refuse({ message: TRAINING_WAITLIST_MESSAGES.classPaymentOpen('Maya R.') });
      expect(contact()).toBeNull();
    });
  });

  describe('promoting while billing is paused', () => {
    describe.each(BILLING_PAUSES)('while $pause', ({ refusal, expectAlert }) => {
      it.each(billReaders(PAYMENTS_URL))(
        'says what ends it to $reader, and keeps the row',
        async ({ role, paymentsPath, asksOwner }) => {
          await open({ ...PUBLISHED_TRAINING, role: programRole(role, true), waitlistCount: 1 });
          await answer([MAYA]);
          promoteButton().click();
          await o.flush();
          promoteCalls()[0].reject(refusal());
          await o.flush();
          expectAlert(panel()!.querySelector('[role="alert"]'), {
            title: 'Maya R. could not be given a place.',
            paymentsPath,
            asksOwner,
          });
          expect(rows()).toHaveLength(1);
        },
      );
    });
  });

  describe('promoting over the billed fee cap', () => {
    it.each(FEE_LIMIT_READERS)(
      'tells $reader what lifts it, and keeps the row',
      async ({ role, lift, says, linked }) => {
        await open({ ...PUBLISHED_TRAINING, role: programRole(role, true), waitlistCount: 1 });
        await answer([MAYA]);
        promoteButton().click();
        await o.flush();
        promoteCalls()[0].reject(overFeeLimitRefusal(lift));
        await o.flush();
        expectFeeLimitAlert(panel()!.querySelector('[role="alert"]'), {
          title: 'Maya R. could not be given a place.',
          says,
          paymentsPath: linked ? PAYMENTS_URL : null,
        });
        expect(rows()).toHaveLength(1);
      },
    );
  });

  describe('the reason Promote needs', () => {
    it('is on screen from the first render, the same words before and after the list answers, and describes the button', async () => {
      await open();
      const hint = () => text(panel()!.querySelector('p[aria-hidden="true"]'));
      expect(hint()).toBe(PROMOTE_HINT);
      await answer([MAYA, PAT]);
      const note = panel()!.querySelector('[data-slot="promote-hint"]')!;
      expect(text(note)).toBe(PROMOTE_HINT);
      expect(note.classList).not.toContain('sr-only');
      expect(promoteButton().getAttribute('aria-describedby')).toBe(note.id);
    });

    it('is not shown when no one waits', async () => {
      await open();
      await answer([]);
      expect(panel()!.querySelector('[data-slot="promote-hint"]')).toBeNull();
    });
  });

  describe('a row that is not the next to be given a place', () => {
    beforeEach(async () => {
      await open();
      await answer([
        { ...MAYA, canPromote: false, hasPlace: false },
        SAM,
        { ...PAT, hasPlace: true },
      ]);
    });

    const press = async (index: number) => {
      rows()[index].querySelector('button')!.click();
      await o.flush();
    };
    const alertText = () => text(panel()!.querySelector('[data-slot="alert"]'));

    it('says a series entry needs a place in every class', async () => {
      await press(0);
      expect(promoteCalls()).toEqual([]);
      expect(alertText()).toBe(
        `Maya R. could not be given a place. ${TRAINING_WAITLIST_MESSAGES.noFreePlace}`,
      );
    });

    it('says a class entry needs a place in its class', async () => {
      await press(1);
      expect(promoteCalls()).toEqual([]);
      expect(alertText()).toBe(
        `Sam R. could not be given a place. ${TRAINING_WAITLIST_MESSAGES.noFreePlaceInClass}`,
      );
    });

    it('says an account that is gone cannot be given a place, and a place already held is held', async () => {
      await answer([
        { ...MAYA, canPromote: false, skipped: 'accountGone' },
        { ...PAT, canPromote: false, skipped: 'alreadyRegistered' },
      ]);
      await press(0);
      expect(alertText()).toBe(
        `Maya R. could not be given a place. ${TRAINING_WAITLIST_MESSAGES.accountGone}`,
      );
      await press(1);
      expect(alertText()).toBe(
        `Pat Player could not be given a place. ${TRAINING_WAITLIST_MESSAGES.alreadyHolds}`,
      );
      expect(promoteCalls()).toEqual([]);
    });

    it('shows the server’s message when a stale list lets a place already held through', async () => {
      await answer([MAYA]);
      promoteButton().click();
      await o.flush();
      promoteCalls()[0].reject(
        new ConvexError({
          code: 'alreadyRegistered',
          message: 'Maya R. is already registered for this training program.',
        }),
      );
      await o.flush();
      expect(alertText()).toBe(
        'Maya R. could not be given a place. Maya R. is already registered for this training program.',
      );
    });

    it('says an entry with a place waits for the one who joined first', async () => {
      await press(2);
      expect(promoteCalls()).toEqual([]);
      expect(alertText()).toBe(
        `Pat Player could not be given a place. ${TRAINING_WAITLIST_MESSAGES.notNext}`,
      );
    });
  });

  describe('while no place is free in every class', () => {
    beforeEach(async () => {
      await open();
      await answer([{ ...MAYA, canPromote: false, hasPlace: false }, PAT]);
    });

    it('dims Promote and keeps the row as it was', () => {
      expect(promoteButton().getAttribute('aria-disabled')).toBe('true');
      expect(promoteButton().classList).toContain('opacity-50');
    });

    it('pressing it sends nothing and says how to make a place, in an alert that takes focus', async () => {
      promoteButton().click();
      await o.flush();
      expect(promoteCalls()).toEqual([]);
      const alert = panel()!.querySelector<HTMLElement>('[data-slot="alert"]')!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(text(alert)).toBe(
        `Maya R. could not be given a place. ${TRAINING_WAITLIST_MESSAGES.noFreePlace}`,
      );
      expect(document.activeElement).toBe(alert);
    });
  });
});
