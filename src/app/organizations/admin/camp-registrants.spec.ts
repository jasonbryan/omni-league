import { ConvexError } from 'convex/values';
import {
  MARK_OFFLINE,
  OFFLINE_QUOTE,
  offlineQuote,
  refusedQuote,
} from '../../payments/testing/offline-quote';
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
  CAMP,
  CAMP_ROUTES,
  CAMP_URL,
  GET_CAMP,
  LIST_SESSIONS,
  session,
} from './testing/camp-harness';

const LIST_REGISTRANTS = 'campRegistrations:listForSession';

const ENDED = { endDate: '2020-01-08' };

const MAYA = {
  registrationId: 'cr_maya',
  name: 'Maya R.',
  guardian: { name: 'Demo Guardian', email: 'guardian@example.test' },
  registeredAt: Date.UTC(2027, 5, 1, 18),
};
const PAT = {
  registrationId: 'cr_pat',
  name: 'Pat Player',
  registeredAt: Date.UTC(2027, 5, 3, 18),
};

describe('CampManagement registrants', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;
  let page: HTMLElement;

  beforeEach(async () => {
    o = await openAdmin(CAMP_ROUTES, CAMP_URL);
    page = o.page;
    o.acceptToken();
    await o.flush();
    o.subscription(GET_CAMP)!.emit(CAMP);
    await o.flush();
    o.subscription(LIST_SESSIONS)!.emit([
      session({ ...ENDED, registeredCount: 2, places: 20 }),
      session({ ...ENDED, campSessionId: 'cs_week2', name: 'Week 2', registeredCount: 0 }),
    ]);
    await o.flush();
  });

  const items = () => [...page.querySelectorAll<HTMLElement>('#sessions-list > li')];
  const toggle = (name: string) =>
    items()
      .find((li) => text(li.querySelector('h3')) === name)!
      .querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  const panel = (name: string) =>
    items()
      .find((li) => text(li.querySelector('h3')) === name)!
      .querySelector<HTMLElement>('app-camp-registrants');
  const rowsOf = (name: string) =>
    [...panel(name)!.querySelectorAll<HTMLElement>('tbody tr')].map((row) => [
      text(row.querySelector('th')),
      text(row.querySelector('td')),
    ]);
  const open = async (name = 'Week 1') => {
    toggle(name).click();
    await o.flush();
  };
  const registrantsAsked = () =>
    o.convex.activeSubscriptions.filter((s) => s.name === LIST_REGISTRANTS);

  it('shows "<registered> of <places>" on every session, as a closed disclosure that asks for nothing', () => {
    expect(items().map((li) => text(li.querySelector('[data-slot="session-registered"]')))).toEqual(
      ['2 of 20 registered', '0 of 20 registered'],
    );
    expect(items().map((li) => text(li.querySelector('button[aria-expanded]')))).toEqual([
      '2 of 20 registered in Week 1',
      '0 of 20 registered in Week 2',
    ]);
    expect(toggle('Week 1').type).toBe('button');
    expect(toggle('Week 1').getAttribute('data-slot')).toBe('button');
    expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('false');
    expect(toggle('Week 1').hasAttribute('aria-controls')).toBe(false);
    expect(panel('Week 1')).toBeNull();
    expect(registrantsAsked()).toEqual([]);
  });

  it('opens the session’s list, asks for that session only, and keeps focus on the button', async () => {
    toggle('Week 1').focus();
    await open();
    expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Week 1').getAttribute('aria-controls')).toBe(panel('Week 1')!.parentElement!.id);
    expect(registrantsAsked().map((s) => s.args)).toEqual([{ sessionId: 'cs_week1' }]);
    expect(document.activeElement).toBe(toggle('Week 1'));
  });

  it('shows each name, the guardian’s name and email under a minor, and the date of the registration', async () => {
    await open();
    registrantsAsked()[0].emit([MAYA, PAT]);
    await o.flush();
    expect(rowsOf('Week 1')).toEqual([
      ['Maya R. Guardian: Demo Guardian, guardian@example.test', 'Jun 1, 2027'],
      ['Pat Player', 'Jun 3, 2027'],
    ]);
    const heads = [...panel('Week 1')!.querySelectorAll('thead th')].map(text);
    expect(heads).toEqual(['Name', 'Registered']);
    expect(panel('Week 1')!.querySelector('th[scope="row"]')).not.toBeNull();
    expect(text(panel('Week 1')!.querySelector('caption'))).toBe('Registrants of Week 1');
  });

  it('shows the guardian’s name alone when no email is on file', async () => {
    await open();
    registrantsAsked()[0].emit([{ ...MAYA, guardian: { name: 'Demo Guardian', email: '' } }]);
    await o.flush();
    expect(rowsOf('Week 1')[0][0]).toBe('Maya R. Guardian: Demo Guardian');
  });

  it('empty: says no one has registered yet', async () => {
    await open('Week 2');
    registrantsAsked()[0].emit([]);
    await o.flush();
    expect(text(panel('Week 2'))).toBe(NO_REGISTRANTS_YET);
    expect(NO_REGISTRANTS_YET).toBe('No one has registered yet.');
    expect(panel('Week 2')!.querySelector('table')).toBeNull();
  });

  it('loading: a skeleton row for each registration the count shows, and a polite status', async () => {
    await open();
    expect(text(panel('Week 1')!.querySelector('[role="status"]'))).toBe(
      'Loading the registrants.',
    );
    expect(panel('Week 1')!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(panel('Week 1')!.querySelector('[role="region"], [tabindex]')).toBeNull();
    expectSkeletonBoxes(panel('Week 1')!, { 'rounded-md': 4 });
  });

  it('loading: the skeleton table has the loaded table’s sr-only caption, so it takes the same room', async () => {
    await open();
    const caption = panel('Week 1')!.querySelector('[aria-hidden="true"] caption')!;
    expect(caption.classList).toContain('sr-only');
    expect(text(caption)).toBe('Registrants of Week 1');
  });

  it('error: an alert that never carries the error message, with a Try again link to the camp page', async () => {
    await open();
    registrantsAsked()[0].fail(new Error('Server Error: secret'));
    await o.flush();
    const alert = panel('Week 1')!.querySelector('[role="alert"]')!;
    expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(
      'The registrants could not be loaded.',
    );
    expect(page.textContent).not.toContain('secret');
    const retry = alert.querySelector<HTMLAnchorElement>('a')!;
    expect(text(retry)).toBe('Try again');
    expect(retry.getAttribute('href')).toBe(CAMP_URL);
  });

  describe('offline', () => {
    const LINE = "The registrants show when you're connected.";
    afterEach(() => vi.restoreAllMocks());

    const line = () => panel('Week 1')!.querySelector<HTMLElement>('[data-slot="offline-line"]');
    const goOffline = async () => {
      setBrowserOnline(false);
      await o.flush();
    };

    it('shows the line, with no status, in place of the skeleton and the loading status, and keeps the row open', async () => {
      await open();
      await goOffline();
      expect(text(line())).toBe(LINE);
      expect(line()!.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      expect(panel('Week 1')!.querySelector('[role="status"], [data-slot="skeleton"]')).toBeNull();
      expect(panel('Week 1')!.querySelector('[data-slot="registrants-offline"]')).toBeNull();
      expect(panel('Week 1')!.textContent).not.toContain("You're offline.");
      expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('true');
    });

    it('shows the skeleton and the loading status, and no line, while online', async () => {
      await open();
      expect(line()).toBeNull();
      expect(text(panel('Week 1')!.querySelector('[role="status"]'))).toBe(
        'Loading the registrants.',
      );
    });

    it('keeps the rows of a list that answered online', async () => {
      await open();
      registrantsAsked()[0].emit([MAYA]);
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(panel('Week 1')!.querySelectorAll('tbody tr')).toHaveLength(1);
    });

    it('shows the error alert, not the line, when the query failed', async () => {
      await open();
      registrantsAsked()[0].fail(new Error('Server Error: secret'));
      await o.flush();
      await goOffline();
      expect(line()).toBeNull();
      expect(text(panel('Week 1')!.querySelector('[data-slot="alert-title"]'))).toBe(
        'The registrants could not be loaded.',
      );
    });

    it('takes no focus when it appears, and leaves focus where it was', async () => {
      await open();
      toggle('Week 1').focus();
      await goOffline();
      expect(line()).not.toBeNull();
      expect(document.activeElement).toBe(toggle('Week 1'));
    });

    it('shows the rows without a reload when the connection returns and the list answers', async () => {
      await open();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      expect(line()).toBeNull();
      registrantsAsked()[0].emit([MAYA, PAT]);
      await o.flush();
      expect(panel('Week 1')!.querySelectorAll('tbody tr')).toHaveLength(2);
    });

    it('shows the empty state when the connection returns and no one has registered', async () => {
      await open();
      await goOffline();
      setBrowserOnline(true);
      await o.flush();
      registrantsAsked()[0].emit([]);
      await o.flush();
      expect(text(panel('Week 1'))).toBe(NO_REGISTRANTS_YET);
    });
  });

  describe('payment', () => {
    const cells = () => paymentTexts(panel('Week 1')!);
    const heads = () => [...panel('Week 1')!.querySelectorAll('thead th')].map(text);
    const price = async (priceCents?: number) => {
      o.subscription(LIST_SESSIONS)!.emit([session({ ...ENDED, registeredCount: 2, priceCents })]);
      await o.flush();
    };
    const list = async (rows: unknown[]) => {
      registrantsAsked()[0].emit(rows);
      await o.flush();
    };

    it('shows who has paid, who has not, and whose payment is processing, and follows a payment without a reload', async () => {
      await price(15000);
      await open();
      const ZED = { ...PAT, registrationId: 'cr_zed', name: 'Zed Zimmer' };
      await list([
        { ...MAYA, payment: { state: 'paid' } },
        { ...PAT, payment: { state: 'due' } },
        { ...ZED, payment: { state: 'processing' } },
      ]);
      expect(heads()).toEqual(['Name', 'Payment', 'Registered']);
      expect(cells()).toEqual(['Paid', 'Payment due', 'Payment processing']);

      await list([
        { ...MAYA, payment: { state: 'paid' } },
        { ...PAT, payment: { state: 'paid' } },
        { ...ZED, payment: { state: 'processing' } },
      ]);
      expect(cells()).toEqual(['Paid', 'Paid', 'Payment processing']);
    });

    it('keeps "Paid" on a refunded or disputed payment, with the words for it under it', async () => {
      await price(15000);
      await open();
      const adjustments = ['Partly refunded ($45.00) · Disputed'];
      await list([{ ...MAYA, payment: { state: 'paid', adjustments } }]);
      const cell = panel('Week 1')!.querySelector('[data-slot="registrant-payment"]')!;
      expect(text(cell.querySelector('[data-slot="badge"]'))).toBe('Paid');
      expect(text(cell.querySelector('[data-slot="registrant-payment-adjustment"]'))).toBe(
        adjustments[0],
      );
    });

    it('has the column while the list loads', async () => {
      await price(15000);
      await open();
      expect(heads()).toEqual(['Name', 'Payment', 'Registered']);
      expect(
        [...panel('Week 1')!.querySelectorAll('tbody tr')].map((row) => row.children.length),
      ).toEqual([3, 3]);
    });

    it('has no column for a session with no price, while the list loads or after', async () => {
      await price();
      await open();
      expect(heads()).toEqual(['Name', 'Registered']);
      await list([MAYA, PAT]);
      expect(heads()).toEqual(['Name', 'Registered']);
      expect(cells()).toEqual([]);
    });

    it('says nothing of a payment an answer leaves out, and shows no error', async () => {
      await price(15000);
      await open();
      await list([MAYA, PAT]);
      expect(cells()).toEqual(['', '']);
      expect(panel('Week 1')!.querySelector('[role="alert"]')).toBeNull();
    });
  });

  describe('marking a registrant paid offline', () => {
    const DUE = { state: 'due' };
    const list = async (maya: object = DUE, pat: object = DUE) => {
      registrantsAsked()[0].emit([
        { ...MAYA, payment: maya },
        { ...PAT, payment: pat },
      ]);
      await o.flush();
    };
    const buttons = () => markButtons(panel('Week 1')!);
    const notice = () => markedNotice(panel('Week 1')!);
    const inert = () => page.querySelector('app-camp-management')!.hasAttribute('inert');
    const press = async (index = 0) => {
      buttons()[index].focus();
      buttons()[index].click();
      await o.flush();
    };
    const answer = async (quote: object) => {
      o.subscription(OFFLINE_QUOTE)!.emit(quote);
      await o.flush();
    };
    const choose = async (label: string) => {
      inMarkDialog(label).focus();
      inMarkDialog(label).click();
      await o.flush();
    };
    const QUOTE = offlineQuote({ name: 'Maya R.', priceCents: 15_000, feeCents: 750 });

    beforeEach(async () => {
      o.subscription(LIST_SESSIONS)!.emit([
        session({ ...ENDED, registeredCount: 2, priceCents: 15_000 }),
      ]);
      await o.flush();
      await open();
      await list();
    });
    afterEach(() => vi.restoreAllMocks());

    it('is offered on each row that is due, by the registrant’s name, and on no other', async () => {
      expect(buttons().map(text)).toEqual([
        'Mark paid offline for Maya R.',
        'Mark paid offline for Pat Player',
      ]);
      await list({ state: 'processing' }, { state: 'paid' });
      expect(buttons()).toEqual([]);
      await list({ state: 'paid', paidOffline: true });
      expect(buttons().map(text)).toEqual(['Mark paid offline for Pat Player']);
      expect(paymentTexts(panel('Week 1')!)).toEqual(['Paid offline', 'Payment due']);
    });

    it('asks with the price and the fee of the server, the page behind it inert', async () => {
      await press();
      await answer(QUOTE);
      expect(o.subscription(OFFLINE_QUOTE)!.args).toEqual({ campRegistrationId: 'cr_maya' });
      expect(text(markDialog()!.querySelector('h2'))).toBe('Mark Maya R. paid offline?');
      expect(text(markDialog())).toContain(
        'Mark it only once Maya R. has paid the $150.00 session price outside Omni League.',
      );
      expect(text(markDialog())).not.toContain('Guardian');
      expect(inert()).toBe(true);
    });

    it('a mark reads "Paid offline" on the row without a reload, and moves focus to a status above the list', async () => {
      await press();
      await answer(QUOTE);
      await choose('Mark paid offline');
      expect(o.convex.calls.map(({ name, args }) => [name, args])).toEqual([
        [MARK_OFFLINE, { campRegistrationId: 'cr_maya' }],
      ]);
      await list({ state: 'paid', paidOffline: true });
      o.convex.calls[0].resolve({ feeCents: 750 });
      await o.flush();
      expect(markDialog()).toBeNull();
      expect(inert()).toBe(false);
      expect(text(notice())).toBe(
        'Maya R. marked paid offline. $7.50 added to the next platform bill.',
      );
      expect(document.activeElement).toBe(notice());
      const table = panel('Week 1')!.querySelector('table')!;
      expect(notice()!.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(paymentTexts(panel('Week 1')!)).toEqual(['Paid offline', 'Payment due']);
      expect(buttons()).toHaveLength(1);

      await press();
      expect(notice()).toBeNull();
    });

    it('Cancel marks nothing and returns focus to the row’s button', async () => {
      await press(1);
      await answer(offlineQuote({ name: 'Pat Player' }));
      await choose('Cancel');
      expect(markDialog()).toBeNull();
      expect(o.convex.calls).toEqual([]);
      expect(notice()).toBeNull();
      expect(document.activeElement).toBe(buttons()[1]);
    });

    it('Cancel after the registrant paid online moves focus to the button of the list', async () => {
      await press();
      await answer(refusedQuote('Maya R.', { code: 'already_paid' }));
      await list({ state: 'paid' });
      expect(text(markDialog())).toContain('Maya R. has already paid.');
      await choose('Cancel');
      expect(document.activeElement).toBe(toggle('Week 1'));
    });

    it('a refused mark says why in the dialog and leaves the row due', async () => {
      await press();
      await answer(QUOTE);
      await choose('Mark paid offline');
      o.convex.calls[0].reject(new ConvexError({ code: 'payment_processing' }));
      await o.flush();
      expect(text(markDialog())).toContain("It wasn't marked.");
      expect(notice()).toBeNull();
      expect(paymentTexts(panel('Week 1')!)).toEqual(['Payment due', 'Payment due']);
    });

    it('sends nothing while offline', async () => {
      await press();
      await answer(QUOTE);
      setBrowserOnline(false);
      await o.flush();
      await choose('Mark paid offline');
      expect(o.convex.calls).toEqual([]);
      expect(text(markDialog())).toContain('Nothing was marked.');
    });
  });

  it('closes on the second press and stops asking', async () => {
    await open();
    await open();
    expect(toggle('Week 1').getAttribute('aria-expanded')).toBe('false');
    expect(panel('Week 1')).toBeNull();
    expect(registrantsAsked()).toEqual([]);
  });

  it('keeps several sessions open at once, each asking for its own list', async () => {
    await open('Week 1');
    await open('Week 2');
    expect(registrantsAsked().map((s) => s.args)).toEqual([
      { sessionId: 'cs_week1' },
      { sessionId: 'cs_week2' },
    ]);
  });

  it('keeps Delete beside the count on a session with no registrations, ahead of its places and price fields', () => {
    const buttons = items()[1].querySelectorAll('button');
    expect([...buttons].map((button) => text(button))).toEqual([
      '0 of 20 registered in Week 2',
      'Delete Week 2',
      'Save places for Week 2',
      'Save price for Week 2',
    ]);
  });
});
