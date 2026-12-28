import { MARK_OFFLINE, OFFLINE_QUOTE, offlineQuote } from '../../payments/testing/offline-quote';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { NO_REGISTRANTS_YET } from './registrants-list';
import { openAdmin, text } from './testing/admin-harness';
import {
  inMarkDialog,
  markButtons,
  markDialog,
  markedNotice,
  paymentTexts,
} from './testing/mark-registrant';
import { setBrowserOnline } from './testing/offline-view';
import {
  CLASSES,
  GET_TRAINING,
  LIST_CLASSES,
  TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
  trainingClass,
} from './testing/training-harness';

const LIST_REGISTRANTS = 'trainingRegistrations:listForClass';

const MAYA = {
  registrationId: 'tr_maya',
  name: 'Maya R.',
  kind: 'class',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  registeredAt: Date.UTC(2027, 0, 1, 18),
};
const PAT = {
  registrationId: 'tr_pat',
  name: 'Pat Player',
  kind: 'series',
  registeredAt: Date.UTC(2027, 0, 3, 18),
};

const FIRST = 'Tue, Jan 5, 2027';
const SECOND = 'Tue, Jan 12, 2027';
const THIRD = 'Tue, Jan 19, 2027';

describe('TrainingManagement registrants', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 1, 1, 12, 0, 0) });
    o = await openAdmin(TRAINING_ROUTES, TRAINING_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_TRAINING)!.emit(TRAINING);
    await o.flush();
    o.subscription(LIST_CLASSES)!.emit(CLASSES);
    await o.flush();
  });
  afterEach(() => vi.useRealTimers());

  const items = () => [...page.querySelectorAll<HTMLElement>('#classes-list > li')];
  const item = (date: string) =>
    items().find((li) => text(li.querySelector('[data-slot="class-date"]')) === date)!;
  const toggle = (date: string) =>
    item(date).querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  const panel = (date: string) => item(date).querySelector<HTMLElement>('app-training-registrants');
  const rowsOf = (date: string) =>
    [...panel(date)!.querySelectorAll<HTMLElement>('tbody tr')].map((row) => [
      row.querySelector('th')!.firstChild!.textContent!.trim(),
      text(row.querySelector('[data-slot="registrant-kind"]')),
      text(row.querySelector('[data-slot="registrant-guardian"]')) ?? null,
      text(row.querySelector('td:last-child')),
    ]);
  const open = async (date = FIRST) => {
    toggle(date).click();
    await o.flush();
  };
  const registrantsAsked = () =>
    o.convex.activeSubscriptions.filter((s) => s.name === LIST_REGISTRANTS);

  it('shows "<registered> of <places>" on every scheduled class as a closed disclosure that asks for nothing', () => {
    expect(items().map((li) => text(li.querySelector('button[aria-expanded]')) ?? null)).toEqual([
      `0 of 12 registered in ${FIRST}`,
      `3 of 12 registered in ${SECOND}`,
      null,
    ]);
    expect(toggle(FIRST).type).toBe('button');
    expect(toggle(FIRST).getAttribute('data-slot')).toBe('button');
    expect(toggle(FIRST).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(FIRST).hasAttribute('aria-controls')).toBe(false);
    expect(panel(FIRST)).toBeNull();
    expect(registrantsAsked()).toEqual([]);
  });

  it('keeps the count as plain text on a cancelled class, which has no list', () => {
    expect(text(item(THIRD).querySelector('[data-slot="class-registered"]'))).toBe(
      '0 of 12 registered',
    );
    expect(item(THIRD).querySelector('button[aria-expanded]')).toBeNull();
  });

  it('opens the class’s list, asks for that class only, and keeps focus on the button', async () => {
    toggle(SECOND).focus();
    await open(SECOND);
    expect(toggle(SECOND).getAttribute('aria-expanded')).toBe('true');
    expect(toggle(SECOND).getAttribute('aria-controls')).toBe(panel(SECOND)!.parentElement!.id);
    expect(registrantsAsked().map((s) => s.args)).toEqual([{ trainingClassId: 'tc_2' }]);
    expect(document.activeElement).toBe(toggle(SECOND));
  });

  it('marks each registrant "Series" or "This class", with the guardian under a minor and the date of the registration', async () => {
    await open(SECOND);
    registrantsAsked()[0].emit([MAYA, PAT]);
    await o.flush();
    expect(rowsOf(SECOND)).toEqual([
      ['Maya R.', 'This class', 'Guardian: Demo Guardian, guardian@example.test', 'Jan 1, 2027'],
      ['Pat Player', 'Series', null, 'Jan 3, 2027'],
    ]);
    const heads = [...panel(SECOND)!.querySelectorAll('thead th')];
    expect(heads.map(text)).toEqual(['Name', 'Registered for', 'Registered']);
    expect(heads[1].classList).toContain('whitespace-nowrap');
    expect(panel(SECOND)!.querySelectorAll('tbody tr th')).toHaveLength(2);
    expect(text(panel(SECOND)!.querySelector('caption'))).toBe(`Registrants of ${SECOND}`);
  });

  it('empty: says no one has registered yet', async () => {
    await open();
    registrantsAsked()[0].emit([]);
    await o.flush();
    expect(text(panel(FIRST))).toBe(NO_REGISTRANTS_YET);
    expect(panel(FIRST)!.querySelector('table')).toBeNull();
  });

  it('loading: a skeleton row for each registration the count shows, and a polite status', async () => {
    await open(SECOND);
    expect(text(panel(SECOND)!.querySelector('[role="status"]'))).toBe('Loading the registrants.');
    expect(panel(SECOND)!.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(panel(SECOND)!.querySelector('[role="region"], [tabindex]')).toBeNull();
    expectSkeletonBoxes(panel(SECOND)!, { 'rounded-md': 9 });
  });

  it('loading: the skeleton table has the loaded table’s sr-only caption and unwrapped headers, so it takes the same room', async () => {
    await open(SECOND);
    const caption = panel(SECOND)!.querySelector('[aria-hidden="true"] caption')!;
    expect(caption.classList).toContain('sr-only');
    expect(text(caption)).toBe(`Registrants of ${SECOND}`);
    const heads = [...panel(SECOND)!.querySelectorAll('thead th')];
    expect(heads.map(text)).toEqual(['Name', 'Registered for', 'Registered']);
    expect(heads[1].classList).toContain('whitespace-nowrap');
  });

  it('loading: a single line for a class with no registrations, the room of the empty message', async () => {
    await open(FIRST);
    expect(panel(FIRST)!.querySelector('table')).toBeNull();
    expectSkeletonBoxes(panel(FIRST)!, { 'rounded-md': 1 });
  });

  it('error: an alert that never carries the error message, with a Try again link to the training page', async () => {
    await open();
    registrantsAsked()[0].fail(new Error('Server Error: secret'));
    await o.flush();
    const alert = panel(FIRST)!.querySelector('[role="alert"]')!;
    expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
      'The registrants could not be loaded.',
    );
    expect(page.textContent).not.toContain('secret');
    const retry = alert.querySelector<HTMLAnchorElement>('a')!;
    expect(text(retry)).toBe('Try again');
    expect(retry.getAttribute('href')).toBe(TRAINING_URL);
  });

  describe('offline', () => {
    const LINE = "The registrants show when you're connected.";
    afterEach(() => vi.restoreAllMocks());

    const line = () => panel(FIRST)!.querySelector<HTMLElement>('[data-slot="offline-line"]');
    const goOffline = async () => {
      setBrowserOnline(false);
      await o.flush();
    };

    it('shows the line, with no status, in place of the skeleton and the loading status, and keeps the row open', async () => {
      await open();
      await goOffline();
      expect(text(line())).toBe(LINE);
      expect(line()!.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      expect(panel(FIRST)!.querySelector('[role="status"], [data-slot="skeleton"]')).toBeNull();
      expect(panel(FIRST)!.querySelector('[data-slot="registrants-offline"]')).toBeNull();
      expect(panel(FIRST)!.textContent).not.toContain("You're offline.");
      expect(toggle(FIRST).getAttribute('aria-expanded')).toBe('true');
    });

    it('shows the skeleton and the loading status, and no line, while online', async () => {
      await open();
      expect(line()).toBeNull();
      expect(text(panel(FIRST)!.querySelector('[role="status"]'))).toBe('Loading the registrants.');
    });

    it('keeps the rows of a list that answered online', async () => {
      await open();
      registrantsAsked()[0].emit([MAYA]);
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(panel(FIRST)!.querySelectorAll('tbody tr')).toHaveLength(1);
    });

    it('shows the error alert, not the line, when the query failed', async () => {
      await open();
      registrantsAsked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(text(panel(FIRST)!.querySelector('[data-slot="alert-title"]'))).toBe(
        'The registrants could not be loaded.',
      );
    });

    it('takes no focus when it appears, and leaves focus where it was', async () => {
      await open();
      toggle(FIRST).focus();
      await goOffline();
      expect(line()).not.toBeNull();
      expect(document.activeElement).toBe(toggle(FIRST));
    });

    it('shows the rows without a reload when the connection returns and the list answers', async () => {
      await open();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      expect(line()).toBeNull();
      registrantsAsked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(panel(FIRST)!.querySelectorAll('tbody tr')).toHaveLength(2);
    });

    it('shows the empty state when the connection returns and no one has registered', async () => {
      await open();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      registrantsAsked()[0].emit([]);
      await o.flush();
      expect(text(panel(FIRST))).toBe(NO_REGISTRANTS_YET);
    });
  });

  describe('payment', () => {
    const cells = () => paymentTexts(panel(SECOND)!);
    const heads = () => [...panel(SECOND)!.querySelectorAll('thead th')].map(text);
    const WITH_COLUMN = ['Name', 'Registered for', 'Payment', 'Registered'];
    const openPriced = async (prices: { seriesPriceCents?: number; classPriceCents?: number }) => {
      o.subscription(GET_TRAINING)!.emit({ ...TRAINING, ...prices });
      await o.flush();
      await open(SECOND);
    };
    const list = async (rows: unknown[]) => {
      registrantsAsked()[0].emit(rows);
      await o.flush();
    };

    it('shows the payment of each registrant, for the series or the class, from the skeleton on', async () => {
      await openPriced({ seriesPriceCents: 12000, classPriceCents: 2000 });
      expect(heads()).toEqual(WITH_COLUMN);
      await list([
        { ...MAYA, payment: { state: 'due' } },
        { ...PAT, payment: { state: 'paid' } },
      ]);
      expect(heads()).toEqual(WITH_COLUMN);
      expect(cells()).toEqual(['Payment due', 'Paid']);
    });

    it('reads "No price" for a series registrant of a free series with a priced class', async () => {
      await openPriced({ classPriceCents: 2000 });
      await list([{ ...MAYA, payment: { state: 'due' } }, PAT]);
      expect(cells()).toEqual(['Payment due', 'No price']);
    });

    it('reads "No price" for a single-class registrant where only the series has a price', async () => {
      await openPriced({ seriesPriceCents: 12000 });
      await list([MAYA, { ...PAT, payment: { state: 'paid' } }]);
      expect(cells()).toEqual(['No price', 'Paid']);
    });

    it('has no column with no price, while the list loads or after', async () => {
      await openPriced({});
      expect(heads()).toEqual(['Name', 'Registered for', 'Registered']);
      await list([MAYA, PAT]);
      expect(heads()).toEqual(['Name', 'Registered for', 'Registered']);
      expect(cells()).toEqual([]);
    });

    it('says nothing of a payment an answer leaves out, and shows no error', async () => {
      await openPriced({ seriesPriceCents: 12000, classPriceCents: 2000 });
      await list([MAYA, PAT]);
      expect(cells()).toEqual(['', '']);
      expect(panel(SECOND)!.querySelector('[role="alert"]')).toBeNull();
    });
  });

  describe('marking a registrant paid offline', () => {
    const DUE = { payment: { state: 'due' } };
    const MARKED = { payment: { state: 'paid', paidOffline: true } };
    const listFor = (trainingClassId: string) =>
      registrantsAsked().find(
        (s) => (s.args as { trainingClassId: string }).trainingClassId === trainingClassId,
      )!;
    const inert = () => page.querySelector('app-training-management')!.hasAttribute('inert');
    const press = async (date: string, name: string) => {
      const button = markButtons(panel(date)!).find((mark) => text(mark)!.endsWith(name))!;
      button.focus();
      button.click();
      await o.flush();
      return button;
    };
    const answer = async (priceCents: number, name: string) => {
      o.subscription(OFFLINE_QUOTE)!.emit(offlineQuote({ name, priceCents, feeCents: 500 }));
      await o.flush();
    };
    const choose = async (label: string) => {
      inMarkDialog(label).click();
      await o.flush();
    };

    /** Pat, of the series, is in both lists. */
    beforeEach(async () => {
      o.subscription(GET_TRAINING)!.emit({
        ...TRAINING,
        ...{ seriesPriceCents: 12_000, classPriceCents: 2_000 },
      });
      await o.flush();
      await open(FIRST);
      await open(SECOND);
      listFor('tc_1').emit([{ ...PAT, ...DUE }]);
      listFor('tc_2').emit([
        { ...MAYA, ...DUE },
        { ...PAT, ...DUE },
      ]);
      await o.flush();
    });

    it.each([
      { name: 'Maya R.', id: 'tr_maya', cents: 2_000, owed: 'the $20.00 class price' },
      { name: 'Pat Player', id: 'tr_pat', cents: 10_000, owed: 'the $100.00 due for the series' },
    ])(
      'asks about $owed for $name, the page behind it inert',
      async ({ name, id, cents, owed }) => {
        await press(SECOND, name);
        await answer(cents, name);
        expect(o.subscription(OFFLINE_QUOTE)!.args).toEqual({ trainingRegistrationId: id });
        expect(text(markDialog())).toContain(
          `Mark it only once ${name} has paid ${owed} outside Omni League.`,
        );
        expect(inert()).toBe(true);
      },
    );

    it('a marked series reads "Paid offline" in every list, with the status in the list it was marked from', async () => {
      await press(SECOND, 'Pat Player');
      await answer(10_000, 'Pat Player');
      await choose('Mark paid offline');
      expect(o.convex.calls.map(({ name, args }) => [name, args])).toEqual([
        [MARK_OFFLINE, { trainingRegistrationId: 'tr_pat' }],
      ]);
      listFor('tc_1').emit([{ ...PAT, ...MARKED }]);
      listFor('tc_2').emit([
        { ...MAYA, ...DUE },
        { ...PAT, ...MARKED },
      ]);
      o.convex.calls[0].resolve({ feeCents: 500 });
      await o.flush();
      expect(paymentTexts(panel(FIRST)!)).toEqual(['Paid offline']);
      expect(paymentTexts(panel(SECOND)!)).toEqual(['Payment due', 'Paid offline']);
      expect(text(markedNotice(panel(SECOND)!))).toBe(
        'Pat Player marked paid offline. $5.00 added to the next platform bill.',
      );
      expect(markedNotice(panel(FIRST)!)).toBeNull();
      expect(document.activeElement).toBe(markedNotice(panel(SECOND)!));
      expect(inert()).toBe(false);
    });

    it.each([FIRST, SECOND])(
      'Cancel returns focus to the button of the list of %s',
      async (date) => {
        const button = await press(date, 'Pat Player');
        await answer(10_000, 'Pat Player');
        await choose('Cancel');
        expect(o.convex.calls).toEqual([]);
        expect(document.activeElement).toBe(button);
      },
    );
  });

  it('closes on the second press and stops asking', async () => {
    await open();
    await open();
    expect(toggle(FIRST).getAttribute('aria-expanded')).toBe('false');
    expect(panel(FIRST)).toBeNull();
    expect(registrantsAsked()).toEqual([]);
  });

  it('keeps several classes open at once, each asking for its own list', async () => {
    await open(FIRST);
    await open(SECOND);
    expect(registrantsAsked().map((s) => s.args)).toEqual([
      { trainingClassId: 'tc_1' },
      { trainingClassId: 'tc_2' },
    ]);
  });

  it('puts the count ahead of Cancel on a class with no registrations, and keeps the places field after it', () => {
    expect([...item(FIRST).querySelectorAll('button')].map((button) => text(button))).toEqual([
      `0 of 12 registered in ${FIRST}`,
      `Cancel ${FIRST}`,
      `Save places for ${FIRST}`,
    ]);
  });

  it('follows the count: a class that fills elsewhere updates its button', async () => {
    o.subscription(LIST_CLASSES)!.emit([trainingClass({ registeredCount: 5 })]);
    await o.flush();
    expect(text(toggle(FIRST))).toBe(`5 of 12 registered in ${FIRST}`);
  });
});
