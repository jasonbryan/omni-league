import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { expectBar } from '../../shell/testing/bar-title';
import {
  COASTAL,
  expectPageAndShellSubscriptions,
  forbiddenError,
  GET_ADMIN_CONTEXT,
  text,
} from './testing/admin-harness';
import {
  linesOf,
  overLimit,
  PAST_DUE,
  PAST_DUE_PAYMENTS,
  pastDueOf,
  pastDueOfCreator,
  RETRY_AT_TEXT,
} from '../testing/limit-refusals';
import { describeOfflineTab, loadingStatus, setBrowserOnline } from './testing/offline-tab';
import {
  ACTIVE,
  CAMP_DISPUTE,
  CONFIGURED,
  DETAILS_DUE,
  DISCONNECTED,
  DISPUTES,
  FEES,
  NEXT_BILL,
  NO_DISPUTES,
  NO_FEES,
  NOT_CONNECTED,
  OLD_ACCOUNT_DISPUTE,
  OPEN_BILL,
  OPEN_DISPUTES,
  openLoadingPayments,
  openPayments,
  PAID_BILL,
  PAST_DUE_BILL,
  PAYMENTS,
  PAYMENTS_ROUTES,
  PAYMENTS_URL,
  PLATFORM_BILLS,
  PROGRAM_FEES,
  RESTRICTED,
  REVIEWING,
  STATUS,
  TEAM_DISPUTE,
  TWO_BILLS_IN_A_MONTH,
  type Account,
  UNDER_FIRST_BILL_LIMIT,
} from './testing/payments-harness';

const START = 'stripeConnect:startOnboarding';
const CHECK = 'stripeConnect:checkStatus';
const ORGANIZATION = { organizationId: COASTAL.organizationId };

const EMPTY = 'Connect a Stripe account so players can pay your organization.';
const STOPPED =
  "Stripe is disconnected, so your organization can't take payments. Connect Stripe to start again.";
const NEEDS_DETAILS = 'Stripe needs more details before you can take payments.';
const CANNOT_PAY =
  'This account cannot take payments right now. If you have finished setup, Stripe is reviewing your details, and this page updates when Stripe is done.';
const READY = 'Ready to take payments';
const CHECKING = 'Checking with Stripe…';
const UNREACHABLE = 'Stripe could not be reached. The status shown may be out of date.';
const NOT_CONFIGURED = 'Payments are not configured on this deployment';
const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';

describe('AdminPayments', () => {
  let o: Awaited<ReturnType<typeof openLoadingPayments>>;

  async function open(account: Account, options?: Parameters<typeof openPayments>[1]) {
    o = await openPayments(account, options);
  }

  const main = () => o.page.querySelector('main')!;
  const status = () => main().querySelector<HTMLElement>('[role="status"]')!;
  const alert = () => main().querySelector<HTMLElement>('[role="alert"]');
  const buttons = () => [...main().querySelectorAll('button')];
  const labels = () => buttons().map(text);
  const button = (label: string) => buttons().find((each) => text(each) === label)!;
  const card = () => main().querySelector('section')!;
  const calls = () => o.convex.calls.map(({ kind, name, args }) => [kind, name, args]);

  /** As a user presses: the button takes focus. */
  async function press(label: string) {
    button(label).focus();
    button(label).click();
    await o.flush();
  }

  async function update(account: Account) {
    o.subscription(STATUS)!.emit(account);
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  describe('the page', () => {
    it('has one h1, its own title, and asks for the status and whether payments are configured', async () => {
      await open(NOT_CONNECTED);
      expect([...o.page.querySelectorAll('h1')].map(text)).toEqual(['Payments']);
      expect(TestBed.inject(Title).getTitle()).toBe(
        'Payments | Coastal Bend Rec Club | Omni League',
      );
      expectBar(o.page, 'Payments');
      expectPageAndShellSubscriptions(o.convex, [
        [GET_ADMIN_CONTEXT, { slug: COASTAL.slug }],
        [CONFIGURED, {}],
        [STATUS, ORGANIZATION],
        [OPEN_DISPUTES, ORGANIZATION],
        [NEXT_BILL, ORGANIZATION],
        [PLATFORM_BILLS, ORGANIZATION],
      ]);
    });

    it('shows a skeleton and says so while the answers load', async () => {
      o = await openLoadingPayments();
      expect(text(status())).toBe('Loading the Stripe account.');
      expect(card().querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
      await o.answer(ACTIVE);
      expect(card().querySelector('[data-slot="skeleton"]')).toBeNull();
    });

    it.each([
      { state: 'not connected', account: NOT_CONNECTED, line: EMPTY, action: 'Connect Stripe' },
      { state: 'disconnected', account: DISCONNECTED, line: STOPPED, action: 'Connect Stripe' },
      { state: 'details due', account: DETAILS_DUE, line: NEEDS_DETAILS, action: 'Continue setup' },
      { state: 'nothing due', account: REVIEWING, line: CANNOT_PAY, action: 'Continue setup' },
      { state: 'restricted', account: RESTRICTED, line: NEEDS_DETAILS, action: 'Continue setup' },
    ])('$state: says what is missing and offers "$action"', async ({ account, line, action }) => {
      await open(account);
      expect(text(status())).toBe(line);
      expect(labels()).toEqual([action]);
      expect(main().querySelector('a')).toBeNull();
    });

    it('active: ready, with the Stripe Dashboard in a new tab and no button', async () => {
      await open(ACTIVE);
      expect(text(status())).toBe(READY);
      expect(labels()).toEqual([]);
      const link = main().querySelector('a')!;
      expect(text(link)).toBe('Open Stripe Dashboard (new tab)');
      expect(link.href).toBe('https://dashboard.stripe.com/');
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    });

    it('keeps focus in the card when the account is disconnected under the Dashboard link', async () => {
      await open(ACTIVE);
      main().querySelector('a')!.focus();
      await update(DISCONNECTED);
      expect(main().querySelector('a')).toBeNull();
      expect(document.activeElement).toBe(card());
    });

    it.each([
      { state: 'not connected', account: NOT_CONNECTED, line: EMPTY },
      { state: 'active', account: ACTIVE, line: READY },
      { state: 'check failed', account: { ...RESTRICTED, checkFailed: true }, line: NEEDS_DETAILS },
    ])(
      'not configured, $state: the notice and the stored status, with no button',
      async ({ account, line }) => {
        await open(account, { configured: false });
        expect(text(main())).toContain(NOT_CONFIGURED);
        expect(text(status())).toContain(line);
        expect(labels()).toEqual([]);
      },
    );

    it.each([
      { state: 'not connected', account: NOT_CONNECTED, action: ['Connect Stripe'] },
      { state: 'active', account: ACTIVE, action: [] },
    ])(
      'simulated, $state: says no real account or money is used, and links to no Stripe Dashboard',
      async ({ account, action }) => {
        await open(account, { simulated: true });
        expect(text(card())).toContain(SIMULATED);
        expect(text(main())).not.toContain(NOT_CONFIGURED);
        expect(labels()).toEqual(action);
        expect(text(card())).not.toContain('Stripe Dashboard');
        expect(card().querySelector('a')).toBeNull();
      },
    );

    it.each([{ configured: true }, { configured: false }])(
      'not simulated, with $configured for configured: no simulation notice',
      async ({ configured }) => {
        await open(ACTIVE, { configured, simulated: false });
        expect(text(main())).not.toContain('Simulated');
      },
    );

    it.each([STATUS, CONFIGURED])('a failed %s shows the error view', async (query) => {
      await open(ACTIVE);
      o.subscription(query)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('This page is temporarily unavailable');
      const retry = main().querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(PAYMENTS_URL);

      o.subscription(query)!.emit(query === STATUS ? ACTIVE : PAYMENTS);
      await o.flush();
      expect(text(status())).toBe(READY);
      expect(TestBed.inject(Title).getTitle()).toMatch(/^Payments \|/);
    });

    it('shows a league organizer the no-access view and asks nothing about payments', async () => {
      o = await openLoadingPayments();
      o.subscription(GET_ADMIN_CONTEXT)!.fail(forbiddenError());
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('You can’t manage this organization');
      expect(o.subscription(STATUS)).toBeUndefined();
      expect(o.subscription(OPEN_DISPUTES)).toBeUndefined();
      expect(o.subscription(NEXT_BILL)).toBeUndefined();
      expect(o.subscription(PLATFORM_BILLS)).toBeUndefined();
    });
  });

  describe('the disputes', () => {
    const disputes = () => main().querySelector<HTMLElement>('#disputes');
    const nextBill = () => main().querySelector('[aria-labelledby="next-bill-heading"]');
    const rows = () => [...disputes()!.querySelectorAll('li')];
    const links = () => [...disputes()!.querySelectorAll<HTMLAnchorElement>('li a')];
    const NONE =
      'No open disputes. When someone asks their bank to take a payment back, it appears here.';
    const INTRO =
      "The payers asked their bank to take these payments back. If you don't respond in Stripe in time, they get the money.";
    const slot = (row: Element, name: string) => row.querySelector(`[data-slot="${name}"]`);

    async function openUnanswered() {
      o = await openLoadingPayments();
      await o.answer(ACTIVE);
    }

    it.each([
      { state: 'not connected', account: NOT_CONNECTED },
      { state: 'disconnected', account: DISCONNECTED },
      { state: 'restricted', account: RESTRICTED },
      { state: 'active', account: ACTIVE },
      { state: 'not configured', account: NOT_CONNECTED, configured: false },
      { state: 'simulated', account: ACTIVE, simulated: true },
    ])(
      '$state: lists what each payment was for, its amount, and what is asked, under the account',
      async ({ account, configured, simulated }) => {
        await open(account, { configured, simulated, disputes: DISPUTES });
        expect(text(disputes()!.querySelector('h2'))).toBe('Disputes');
        expect(text(disputes())).toContain(INTRO);
        expect(rows().map((row) => [...row.querySelectorAll('p')].slice(0, 4).map(text))).toEqual([
          [
            'Net Results',
            'Coed 4s · Winter 2027 · Team price',
            '$240.00',
            'Respond in Stripe by Jan 11, 2099',
          ],
          [
            'Junior Beach Volleyball Camp',
            'Registration: Maya T.',
            '$95.00',
            'Under review in Stripe',
          ],
          [
            'Free agent',
            'Sunday Soccer · Fall 2026 · Player price: Sam R.',
            '$45.00',
            'Response was due Oct 9, 2026',
          ],
        ]);
        expect(card().compareDocumentPosition(disputes()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(disputes()!.compareDocumentPosition(nextBill()!)).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
      },
    );

    it('says on each payment of a disconnected account, and on no other, that its end may not show', async () => {
      await open(DISCONNECTED, { disputes: DISPUTES });
      expect(rows().map((row) => text(slot(row, 'disconnected')))).toEqual([
        undefined,
        undefined,
        'It is on a Stripe account your organization disconnected, so this page may not show how it ends. Open that account in Stripe.',
      ]);
    });

    it.each([
      { state: 'active', account: ACTIVE },
      { state: 'restricted', account: RESTRICTED },
      { state: 'disconnected', account: DISCONNECTED },
    ])(
      '$state: opens the Stripe Dashboard in a new tab, named by the payment',
      async ({ account }) => {
        await open(account, { disputes: DISPUTES });
        expect(links().map(text)).toEqual([
          'Open Stripe Dashboard for Net Results, Coed 4s, Winter 2027, Team price (opens in a new tab)',
          'Open Stripe Dashboard for Junior Beach Volleyball Camp, Registration: Maya T. (opens in a new tab)',
          'Open Stripe Dashboard for Free agent, Sunday Soccer, Fall 2026, Player price: Sam R. (opens in a new tab)',
        ]);
        for (const link of links()) {
          expect(link.href).toBe('https://dashboard.stripe.com/');
          expect(link.target).toBe('_blank');
          expect(link.rel).toBe('noopener noreferrer');
        }
      },
    );

    it.each([
      { state: 'simulated', simulated: true },
      { state: 'not configured', configured: false },
    ])('$state: links to no Stripe Dashboard', async (payments) => {
      await open(ACTIVE, { ...payments, disputes: DISPUTES });
      expect(rows()).toHaveLength(3);
      expect(links()).toEqual([]);
    });

    it('says when there is none, with no list', async () => {
      await open(ACTIVE);
      expect([...disputes()!.querySelectorAll('p')].map(text)).toEqual([NONE]);
      expect(rows()).toEqual([]);
    });

    it('says when more are open than it shows', async () => {
      const line = 'Showing 3. See every dispute in Stripe.';
      await open(ACTIVE, { disputes: DISPUTES });
      expect(text(disputes())).not.toContain('Showing');
      await o.answerDisputes({ ...DISPUTES, capped: true });
      expect([...disputes()!.querySelectorAll('p')].map(text)).toContain(line);
    });

    it('turns "Respond by" to "was due" as the time passes on an open page', async () => {
      await open(ACTIVE);
      // Faked once the page is open, because the flush of the harness waits on a real setTimeout.
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      try {
        const settle = () => o.harness.fixture.whenStable();
        const due = { ...TEAM_DISPUTE, respondBy: Date.now() + 60_000 };
        const response = () => text(slot(rows()[0], 'response'));
        o.subscription(OPEN_DISPUTES)!.emit({ disputes: [due], capped: false });
        await settle();
        await vi.advanceTimersByTimeAsync(59_000);
        await settle();
        expect(response()).toMatch(/^Respond in Stripe by /);
        await vi.advanceTimersByTimeAsync(1_000);
        await settle();
        expect(response()).toMatch(/^Response was due /);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows a skeleton and says so while it loads, once the account has loaded', async () => {
      o = await openLoadingPayments();
      expect(disputes()).toBeNull();
      await o.answer(ACTIVE);
      expect(text(disputes()!.querySelector('[role="status"]'))).toBe('Loading the disputes.');
      expect(disputes()!.querySelectorAll('[data-slot="dispute-skeleton-row"]')).toHaveLength(2);
      await o.answerDisputes(DISPUTES);
      expect(disputes()!.querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
    });

    it('holds the sections below until it answers, even when they answer first', async () => {
      await openUnanswered();
      await o.answerBill(FEES);
      await o.answerPlatformBills([PAID_BILL]);
      expect(nextBill()).toBeNull();
      expect(main().querySelector('[aria-labelledby="platform-bills-heading"]')).toBeNull();
      await o.answerDisputes(DISPUTES);
      expect(nextBill()).not.toBeNull();
      expect(main().querySelector('[aria-labelledby="platform-bills-heading"]')).not.toBeNull();
    });

    it('drops a dispute that ends, and keeps focus in the section when its link goes', async () => {
      await open(ACTIVE, { disputes: DISPUTES });
      links()[1].focus();
      await o.answerDisputes({ disputes: [TEAM_DISPUTE, OLD_ACCOUNT_DISPUTE], capped: false });
      expect(rows()).toHaveLength(2);
      expect(document.activeElement).toBe(disputes());
    });

    it('leaves focus alone when a dispute ends that the user is not on', async () => {
      await open(ACTIVE, { disputes: DISPUTES });
      const [kept] = links();
      kept.focus();
      await o.answerDisputes({ disputes: [TEAM_DISPUTE], capped: false });
      expect(document.activeElement).toBe(kept);
    });

    it('failed: says so with Try again, shows the bills, and keeps focus when it loads after all', async () => {
      await openUnanswered();
      o.subscription(OPEN_DISPUTES)!.fail(new Error('Server Error'));
      await o.flush();
      const failure = disputes()!.querySelector('[role="alert"]')!;
      expect(text(failure)).toContain("Disputes didn't load.");
      const retry = failure.querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(PAYMENTS_URL);
      expect(document.activeElement).toBe(document.body);
      expect(text(status())).toBe(READY);
      expect(nextBill()).not.toBeNull();

      retry.focus();
      await o.answerDisputes({ disputes: [CAMP_DISPUTE], capped: false });
      expect(rows()).toHaveLength(1);
      expect(document.activeElement).toBe(disputes());
    });

    it('offline: keeps the last answer, and with none says when the disputes show', async () => {
      await openUnanswered();
      setBrowserOnline(false);
      await o.flush();
      expect(text(disputes()!.querySelector('[data-slot="offline-line"]'))).toBe(
        "The disputes show when you're connected.",
      );
      expect(disputes()!.querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
      expect(nextBill()).not.toBeNull();

      await o.answerDisputes(DISPUTES);
      expect(rows()).toHaveLength(3);
      expect(disputes()!.querySelector('[data-slot="offline-line"]')).toBeNull();
    });
  });

  describe('the next platform bill', () => {
    const bill = () => main().querySelector<HTMLElement>('[aria-labelledby="next-bill-heading"]')!;
    const rows = () => [...bill().querySelectorAll('li')].map(text);
    const LOADING = 'Loading the next platform bill.';
    const NONE =
      'Nothing to bill yet. Fees for free seasons, free programs, and offline payments appear here.';
    const MORE = 'More fees are waiting than this page shows.';

    async function openUnanswered() {
      o = await openLoadingPayments();
      await o.answer(ACTIVE);
      await o.answerDisputes(NO_DISPUTES);
    }

    it.each([
      { state: 'not connected', account: NOT_CONNECTED },
      { state: 'details due', account: DETAILS_DUE },
      { state: 'nothing due', account: REVIEWING },
      { state: 'restricted', account: RESTRICTED },
      { state: 'active', account: ACTIVE },
      { state: 'not configured', account: NOT_CONNECTED, configured: false },
    ])(
      '$state: lists each season’s fees and their total',
      async ({ account, configured = true }) => {
        await open(account, { configured, bill: FEES });
        expect(text(bill().querySelector('h2'))).toBe('Next platform bill');
        expect(text(bill())).toContain(
          "Platform fees that no player payment covered. They go on your organization's next monthly platform bill.",
        );
        expect(rows()).toEqual([
          'Coed 7v7 Rec · Spring 2027 Free season: 3 players $6.00',
          "Sunday Reverse Coed 4s · Fall 2027 Fee a payment couldn't fully carry: 1 payment $4.00",
        ]);
        expect(text(bill())).toContain('Total $10.00');
        expect(text(bill())).not.toContain(MORE);
        expect(card().compareDocumentPosition(bill())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      },
    );

    it('says when nothing waits, with no total', async () => {
      await open(ACTIVE, { bill: NO_FEES });
      expect(text(bill())).toContain(NONE);
      expect(rows()).toEqual([]);
      expect(text(bill())).not.toContain('Total');
    });

    it('names the payments an organizer marked paid offline', async () => {
      const offline = {
        ...FEES.groups[0],
        reason: 'offline',
        count: 2,
        amountCents: 2_300,
      } as const;
      await open(ACTIVE, { bill: { groups: [offline], totalCents: 2_300, more: false } });
      expect(rows()).toEqual(['Coed 7v7 Rec · Spring 2027 Marked paid offline: 2 payments $23.00']);
      expect(text(bill())).toContain('Total $23.00');
    });

    it('under the fees, says how much a new organization can owe and owes, until its first bill is paid', async () => {
      await open(ACTIVE, { bill: UNDER_FIRST_BILL_LIMIT });
      const line = () => bill().querySelector<HTMLElement>('[data-slot="first-bill-limit"]');
      expect(text(line())).toBe(
        'Until its first platform bill is paid, your organization can owe up to $100.00 in platform fees. It owes $96.00 so far.',
      );
      expect(bill().querySelector('ul')!.compareDocumentPosition(line()!)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      await o.answerBill({
        ...NO_FEES,
        firstBillLimit: { capCents: 10_000, owedCents: 40_000, more: true },
      });
      expect(text(line())).toContain('It owes at least $400.00 so far.');
      await o.answerBill(FEES);
      expect(line()).toBeNull();
    });

    it('names a tournament alone, with no league or season', async () => {
      const tournament = {
        leagueName: 'Coastal Bend Rec Club',
        seasonName: 'Winter Doubles Classic',
        tournamentName: 'Winter Doubles Classic',
        reason: 'shortfall',
        count: 1,
        amountCents: 400,
      } as const;
      await open(ACTIVE, {
        bill: { groups: [tournament, FEES.groups[0]], totalCents: 1_000, more: false },
      });
      expect(rows()).toEqual([
        "Winter Doubles Classic Fee a payment couldn't fully carry: 1 payment $4.00",
        'Coed 7v7 Rec · Spring 2027 Free season: 3 players $6.00',
      ]);
    });

    it('names a free tournament', async () => {
      const tournament = {
        leagueName: 'Coastal Bend Rec Club',
        seasonName: 'Winter Doubles Classic',
        tournamentName: 'Winter Doubles Classic',
        reason: 'free_season',
        count: 2,
        amountCents: 400,
      } as const;
      await open(ACTIVE, { bill: { groups: [tournament], totalCents: 400, more: false } });
      expect(rows()).toEqual(['Winter Doubles Classic Free tournament: 2 players $4.00']);
      expect(text(bill())).toContain('Total $4.00');
    });

    it('names a camp and a training program, and counts their registrants', async () => {
      await open(ACTIVE, { bill: PROGRAM_FEES });
      expect(rows()).toEqual([
        'Junior Beach Volleyball Camp Free registration: 3 registrants $6.00',
        'Thursday Drop-in Clinic Free registration: 1 registrant $2.00',
      ]);
      expect(text(bill())).toContain('Total $8.00');
    });

    it('says when more fees wait than it shows', async () => {
      await open(ACTIVE, { bill: { ...FEES, more: true } });
      expect(text(bill())).toContain('Total shown $10.00');
      expect([...bill().querySelectorAll('p')].map(text)).toContain(MORE);
    });

    it('changes the row and the total when a player joins, with no reload', async () => {
      await open(ACTIVE, { bill: { ...FEES, groups: [FEES.groups[0]], totalCents: 600 } });
      await o.answerBill({
        groups: [{ ...FEES.groups[0], count: 4, amountCents: 800 }],
        totalCents: 800,
        more: false,
      });
      expect(rows()).toEqual(['Coed 7v7 Rec · Spring 2027 Free season: 4 players $8.00']);
      expect(text(bill())).toContain('Total $8.00');
    });

    it('shows three skeleton rows and says so while it loads, beside the account', async () => {
      await openUnanswered();
      expect(text(status())).toBe(READY);
      expect(text(bill().querySelector('[role="status"]'))).toBe(LOADING);
      expect(bill().querySelectorAll('[data-slot="bill-skeleton-row"]')).toHaveLength(3);
      await o.answerBill(FEES);
      expect(bill().querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
    });

    it('a failed bill says so without taking focus, and the account’s button still works', async () => {
      await open(DETAILS_DUE, { bill: FEES });
      button('Continue setup').focus();
      o.subscription(NEXT_BILL)!.fail(new Error('Server Error'));
      await o.flush();

      const failure = bill().querySelector('[role="alert"]')!;
      expect(text(failure)).toContain("Next platform bill didn't load.");
      const retry = failure.querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(PAYMENTS_URL);
      expect(rows()).toEqual([]);
      expect(document.activeElement).toBe(button('Continue setup'));
      expect(text(status())).toBe(NEEDS_DETAILS);

      await press('Continue setup');
      expect(calls()).toEqual([['action', START, ORGANIZATION]]);
    });

    it('keeps focus in the section when the bill loads after all', async () => {
      await open(ACTIVE);
      o.subscription(NEXT_BILL)!.fail(new Error('Server Error'));
      await o.flush();
      bill().querySelector<HTMLElement>('[role="alert"] a')!.focus();
      await o.answerBill(FEES);
      expect(rows()).toHaveLength(2);
      expect(document.activeElement).toBe(bill());
    });

    it('offline: keeps the last answer', async () => {
      await open(ACTIVE, { bill: FEES });
      setBrowserOnline(false);
      await o.flush();
      expect(rows()).toHaveLength(2);
      expect(bill().querySelector('[data-slot="offline-line"]')).toBeNull();
    });

    it('offline with no answer: says when the bill shows, in place of the skeleton', async () => {
      await openUnanswered();
      setBrowserOnline(false);
      await o.flush();
      expect(text(bill().querySelector('[data-slot="offline-line"]'))).toBe(
        "The next platform bill shows when you're connected.",
      );
      expect(bill().querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
      expect(text(status())).toBe(READY);
    });
  });

  describe('the platform bills', () => {
    const bills = () =>
      main().querySelector<HTMLElement>('[aria-labelledby="platform-bills-heading"]');
    const rows = () => [...bills()!.querySelectorAll('li')].map(text);
    const payLinks = () => [...bills()!.querySelectorAll<HTMLAnchorElement>('li a')];
    const LOADING = 'Loading your platform bills.';

    async function openUnanswered() {
      o = await openLoadingPayments();
      await o.answer(ACTIVE);
      await o.answerDisputes(NO_DISPUTES);
      await o.answerBill(NO_FEES);
    }

    it('says when there is none yet, under the next bill', async () => {
      await open(ACTIVE);
      expect(text(bills()!.querySelector('h2'))).toBe('Platform bills');
      expect(text(bills())).toContain('No platform bills yet.');
      const nextBill = main().querySelector('[aria-labelledby="next-bill-heading"]')!;
      expect(nextBill.compareDocumentPosition(bills()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it.each([
      { status: 'draft', shown: 'December 2026 Preparing $28.50' },
      { status: 'paid', shown: 'December 2026 Paid $28.50' },
      { status: 'void', shown: 'December 2026 Void $28.50' },
      { status: 'uncollectible', shown: 'December 2026 Uncollectible $28.50' },
    ] as const)('$status: says "$shown", with no link', async ({ status, shown }) => {
      const closed = { ...OPEN_BILL, status, dueAt: null, hostedInvoiceUrl: null };
      await open(ACTIVE, { platformBills: [closed] });
      expect(rows()).toEqual([shown]);
      expect(payLinks()).toEqual([]);
    });

    it('open: says when it is due, and opens Stripe’s page in a new tab', async () => {
      await open(ACTIVE, { platformBills: [OPEN_BILL, PAID_BILL] });
      expect(rows()).toEqual([
        'December 2026 Open · Due Jan 15, 2027 $28.50 View and pay (new tab)',
        'November 2026 Paid $12.00',
      ]);
      const [link, ...others] = payLinks();
      expect(others).toEqual([]);
      expect(link.href).toBe(OPEN_BILL.hostedInvoiceUrl);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      const month = document.getElementById(link.getAttribute('aria-describedby')!);
      expect(text(month)).toBe('December 2026');
    });

    it('tells two bills of one month apart, in words and for the link of each', async () => {
      const [month, disconnect] = TWO_BILLS_IN_A_MONTH;
      const both = [disconnect, { ...OPEN_BILL, platformBillId: month.platformBillId! }];
      await open(ACTIVE, { platformBills: both });
      expect(rows()).toEqual([
        'December 2026, when Stripe was disconnected Open · Due Jan 15, 2027 $28.50 View and pay (new tab)',
        'December 2026 Open · Due Jan 15, 2027 $28.50 View and pay (new tab)',
      ]);
      const names = payLinks().map((link) => link.getAttribute('aria-describedby')!);
      expect(names.map((id) => text(document.getElementById(id)))).toEqual([
        'December 2026, when Stripe was disconnected',
        'December 2026',
      ]);
    });

    it('past due: says when it was due, and still opens Stripe’s page', async () => {
      await open(ACTIVE, { platformBills: [OPEN_BILL, PAST_DUE_BILL] });
      expect(rows()).toEqual([
        'December 2026 Open · Due Jan 15, 2027 $28.50 View and pay (new tab)',
        'November 2026 Past due · Was due Dec 15, 2026 $12.00 View and pay (new tab)',
      ]);
      expect(payLinks()[1].href).toBe(PAST_DUE_BILL.hostedInvoiceUrl);
    });

    it('turns to Paid with no reload, and keeps focus in the section when its link goes', async () => {
      await open(ACTIVE, { platformBills: [OPEN_BILL] });
      payLinks()[0].focus();
      await o.answerPlatformBills([
        { ...OPEN_BILL, status: 'paid', dueAt: null, hostedInvoiceUrl: null },
      ]);
      expect(rows()).toEqual(['December 2026 Paid $28.50']);
      expect(document.activeElement).toBe(bills());
    });

    it('leaves focus alone when a bill is paid that the user is not on', async () => {
      await open(DETAILS_DUE, { platformBills: [OPEN_BILL] });
      button('Continue setup').focus();
      await o.answerPlatformBills([
        { ...OPEN_BILL, status: 'paid', dueAt: null, hostedInvoiceUrl: null },
      ]);
      expect(document.activeElement).toBe(button('Continue setup'));
    });

    it('shows a skeleton and says so while it loads, once what is above it has loaded', async () => {
      o = await openLoadingPayments();
      expect(bills()).toBeNull();
      await o.answer(ACTIVE);
      expect(bills()).toBeNull();
      await o.answerBill(NO_FEES);
      expect(bills()).toBeNull();
      await o.answerDisputes(NO_DISPUTES);
      expect(text(bills()!.querySelector('[role="status"]'))).toBe(LOADING);
      expect(bills()!.querySelectorAll('[data-slot="bill-skeleton-row"]')).toHaveLength(3);

      await o.answerPlatformBills([PAID_BILL]);
      expect(bills()!.querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
      expect(rows()).toHaveLength(1);
    });

    it('stays once shown, while the next bill loads again after the connection returns', async () => {
      o = await openLoadingPayments();
      await o.answer(ACTIVE);
      await o.answerDisputes(NO_DISPUTES);
      setBrowserOnline(false);
      await o.flush();
      await o.answerPlatformBills([PAID_BILL]);
      const section = bills();
      expect(rows()).toEqual(['November 2026 Paid $12.00']);

      setBrowserOnline(true);
      await o.flush();
      expect(text(main())).toContain('Loading the next platform bill.');
      expect(bills()).toBe(section);
      await o.answerBill(NO_FEES);
      expect(bills()).toBe(section);
    });

    it('shows beside a next bill that failed', async () => {
      o = await openLoadingPayments();
      await o.answer(ACTIVE);
      await o.answerDisputes(NO_DISPUTES);
      await o.answerPlatformBills([PAID_BILL]);
      o.subscription(NEXT_BILL)!.fail(new Error('Server Error'));
      await o.flush();
      expect(rows()).toEqual(['November 2026 Paid $12.00']);
    });

    it('says when they did not load, with Try again, and keeps focus when they load after all', async () => {
      await openUnanswered();
      o.subscription(PLATFORM_BILLS)!.fail(new Error('Server Error'));
      await o.flush();
      const failure = bills()!.querySelector('[role="alert"]')!;
      expect(text(failure)).toContain("Platform bills didn't load.");
      const retry = failure.querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(PAYMENTS_URL);
      expect(document.activeElement).toBe(document.body);

      retry.focus();
      await o.answerPlatformBills([PAID_BILL]);
      expect(rows()).toHaveLength(1);
      expect(document.activeElement).toBe(bills());
    });

    it('offline: keeps the last answer, and with none says when the bills show', async () => {
      await openUnanswered();
      setBrowserOnline(false);
      await o.flush();
      expect(text(bills()!.querySelector('[data-slot="offline-line"]'))).toBe(
        "Your platform bills show when you're connected.",
      );
      expect(bills()!.querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();

      await o.answerPlatformBills([PAID_BILL]);
      expect(rows()).toEqual(['November 2026 Paid $12.00']);
      expect(bills()!.querySelector('[data-slot="offline-line"]')).toBeNull();
    });
  });

  describe('opening Stripe', () => {
    it('is pending at once, asks once, and leaves for the link', async () => {
      await open(NOT_CONNECTED);
      await press('Connect Stripe');
      expect(labels()).toEqual(['Opening Stripe…']);
      expect(buttons()[0].getAttribute('aria-disabled')).toBe('true');
      expect(buttons()[0].disabled).toBe(false);
      await press('Opening Stripe…');
      expect(calls()).toEqual([['action', START, ORGANIZATION]]);

      o.convex.calls[0].resolve({ url: 'https://connect.example.test/link' });
      await o.flush();
      expect(o.opened).toEqual(['https://connect.example.test/link']);
      expect(labels()).toEqual(['Opening Stripe…']);
    });

    it('a refusal ends the pending state, and its alert takes focus and tries again', async () => {
      await open(DETAILS_DUE);
      await press('Continue setup');
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toContain('Stripe could not be opened.');
      expect(document.activeElement).toBe(alert());
      expect(labels()).toEqual(['Try again', 'Continue setup']);

      await press('Try again');
      expect(alert()).toBeNull();
      expect(labels()).toEqual(['Opening Stripe…']);
      expect(document.activeElement).toBe(card());
      expect(o.convex.calls).toHaveLength(2);
    });

    it.each([
      {
        refusal: 'the limit',
        failure: overLimit('connected_account_limit'),
        shows: [
          'You can connect 3 Stripe accounts in 30 days.',
          `You can connect another on ${RETRY_AT_TEXT}.`,
        ],
      },
      {
        refusal: 'a past-due bill they can pay',
        failure: pastDueOf(),
        shows: [
          'Rockport Sand Volleyball has a past-due platform bill.',
          'Pay it before connecting Stripe here.',
          `View and pay -> ${PAST_DUE_PAYMENTS}`,
        ],
      },
      {
        refusal: 'a past-due bill of an organization they only created',
        failure: pastDueOfCreator(),
        shows: [
          'An organization you created has a past-due platform bill.',
          'Ask its org admin to pay it.',
        ],
      },
    ])('refused over $refusal: says so with focus, and has no Try again', async (row) => {
      await open(NOT_CONNECTED);
      await press('Connect Stripe');
      o.convex.calls[0].reject(row.failure);
      await o.flush();
      expect(linesOf(alert())).toEqual(row.shows);
      expect(document.activeElement).toBe(alert());
      expect(labels()).toEqual(['Connect Stripe']);

      await press('Connect Stripe');
      expect(alert()).toBeNull();
      expect(labels()).toEqual(['Opening Stripe…']);
    });

    it('leaves the refusal behind on the way to the Payments page that pays the bill', async () => {
      await open(NOT_CONNECTED);
      await press('Connect Stripe');
      o.convex.calls[0].reject(pastDueOf());
      await o.flush();
      alert()!.querySelector('a')!.click();
      await o.flush();
      expect(TestBed.inject(Router).url).toBe(PAST_DUE_PAYMENTS);
      o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, ...PAST_DUE });
      await o.flush();
      o.subscription(CONFIGURED)!.emit(PAYMENTS);
      await update(RESTRICTED);
      expect(text(main())).toContain('Rockport Sand Volleyball');
      expect(alert()).toBeNull();
      expect(labels()).toEqual(['Continue setup']);
    });

    it('offline: looks disabled, and a press sends nothing and says so', async () => {
      await open(NOT_CONNECTED);
      setBrowserOnline(false);
      await o.flush();
      expect(button('Connect Stripe').getAttribute('aria-disabled')).toBe('true');
      await press('Connect Stripe');
      expect(text(alert())).toContain(
        "You're offline. Nothing was sent. Stripe was not opened. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert());
      expect(labels()).toContain('Connect Stripe');
      expect(o.convex.calls).toEqual([]);
    });

    it('can be pressed again when the browser restores the page after Back', async () => {
      await open(NOT_CONNECTED);
      await press('Connect Stripe');
      const shown = (persisted: boolean) =>
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
      shown(false);
      await o.flush();
      expect(labels()).toEqual(['Opening Stripe…']);
      shown(true);
      await o.flush();
      expect(labels()).toEqual(['Connect Stripe']);
      await press('Connect Stripe');
      expect(o.convex.calls).toHaveLength(2);
    });

    it('does not leave for Stripe once the user has left the page', async () => {
      await open(NOT_CONNECTED);
      await press('Connect Stripe');
      await o.harness.navigateByUrl('/app');
      o.convex.calls[0].resolve({ url: 'https://connect.example.test/link' });
      await o.flush();
      expect(o.opened).toEqual([]);
    });
  });

  describe('a failed check', () => {
    const FAILED = { ...ACTIVE, checkFailed: true };

    it('says so beside the stored status, and Check again asks Stripe and keeps focus in the card', async () => {
      await open(FAILED);
      expect(text(status())).toContain(UNREACHABLE);
      expect(text(status())).toContain(READY);
      await press('Check again');
      expect(calls()).toEqual([['mutation', CHECK, ORGANIZATION]]);
      expect(text(status())).toBe(CHECKING);
      expect(button('Check again').getAttribute('aria-disabled')).toBe('true');

      o.convex.calls[0].resolve(null);
      await update({ ...ACTIVE, checking: true });
      expect(text(status())).toBe(CHECKING);
      expect(labels()).toEqual([]);
      expect(document.activeElement).toBe(card());
      await update(ACTIVE);
      expect(text(status())).toBe(READY);
    });

    it('a Check again that could not be sent shows an alert with Try again, which takes focus', async () => {
      await open(FAILED);
      await press('Check again');
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toContain('The status could not be checked.');
      expect(document.activeElement).toBe(alert());
      await press('Try again');
      expect(o.convex.calls.map(({ name }) => name)).toEqual([CHECK, CHECK]);
    });
  });

  describe('back from Stripe', () => {
    const url = () => TestBed.inject(Router).url;

    it('?stripe=return checks once and reads it out in the region that was there from the start', async () => {
      o = await openLoadingPayments('?stripe=return');
      const region = status();
      expect(o.convex.calls).toEqual([]);

      await o.answer(REVIEWING);
      expect(calls()).toEqual([['mutation', CHECK, ORGANIZATION]]);
      expect(text(region)).toBe(CHECKING);
      expect(url()).toBe(PAYMENTS_URL);

      o.convex.calls[0].resolve(null);
      await update({ ...REVIEWING, checking: true });
      expect(text(region)).toBe(CHECKING);
      await update(ACTIVE);
      expect(text(region)).toBe(READY);
      expect(status()).toBe(region);
      expect(o.convex.calls).toHaveLength(1);
      expect(document.activeElement).toBe(document.body);
    });

    it('on a simulation, comes back ready to take payments with the notice on the page', async () => {
      await open(REVIEWING, { query: '?stripe=return', simulated: true });
      expect(calls()).toEqual([['mutation', CHECK, ORGANIZATION]]);
      o.convex.calls[0].resolve(null);
      await update({ ...REVIEWING, checking: true });
      await update(ACTIVE);
      expect(text(status())).toBe(READY);
      expect(text(card())).toContain(SIMULATED);
      expect(url()).toBe(PAYMENTS_URL);
    });

    it('?stripe=refresh starts one new link without a press', async () => {
      await open(DETAILS_DUE, { query: '?stripe=refresh' });
      expect(calls()).toEqual([['action', START, ORGANIZATION]]);
      expect(labels()).toEqual(['Opening Stripe…']);
      expect(url()).toBe(PAYMENTS_URL);
      await update(RESTRICTED);
      expect(o.convex.calls).toHaveLength(1);
    });

    it('a refresh that fails with no press behind it shows the alert and leaves focus alone', async () => {
      await open(DETAILS_DUE, { query: '?stripe=refresh' });
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toContain('Stripe could not be opened.');
      expect(document.activeElement).toBe(document.body);
    });

    it.each([
      { query: '?stripe=refresh', state: 'not connected', account: NOT_CONNECTED },
      { query: '?stripe=refresh', state: 'active', account: ACTIVE },
      {
        query: '?stripe=refresh',
        state: 'not configured',
        account: DETAILS_DUE,
        configured: false,
      },
      { query: '?stripe=return', state: 'not configured', account: DETAILS_DUE, configured: false },
      { query: '', state: 'no parameter', account: DETAILS_DUE },
    ])('$query with $state asks nothing and leaves a clean address', async (given) => {
      await open(given.account, { query: given.query, configured: given.configured ?? true });
      expect(o.convex.calls).toEqual([]);
      expect(url()).toBe(PAYMENTS_URL);
    });
  });
});

describeOfflineTab('AdminPayments with no answer while offline', {
  routes: PAYMENTS_ROUTES,
  url: PAYMENTS_URL,
  current: 'Payments',
  title: 'Payments | Coastal Bend Rec Club | Omni League',
  bar: 'Payments',
  retryHref: PAYMENTS_URL,
  loading: loadingStatus('Loading the Stripe account.'),
  answers: { [CONFIGURED]: PAYMENTS, [STATUS]: ACTIVE },
});
