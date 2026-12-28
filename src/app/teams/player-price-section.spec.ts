import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { text } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import {
  MARK_OFFLINE,
  OFFLINE_QUOTE,
  offlineQuote,
  refusedQuote,
} from '../payments/testing/offline-quote';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import {
  ADJUSTED,
  ADJUSTED_ROWS,
  answerOf,
  DUE,
  FAILED,
  FEE_SHOWN,
  inactive,
  LATE_TEAM,
  MANAGED_TEAM,
  MINOR_ENTRY,
  minors,
  openLoadingPlayerPrice,
  openPlayerPrice,
  organizedTeam,
  OFFLINE_ROWS,
  OWN_ENTRY,
  PAID,
  PAID_OFFLINE,
  PENDING,
  PLAYER_PAYMENT_ID,
  PLAYER_PAYMENTS,
  PLAYER_TEAM,
  PROCESSING,
  ROWS,
  TEAM_PAYING,
  UNCONFIRMED,
  TOURNAMENT_TEAM,
  type OwnPayment,
} from './testing/player-price-harness';
import { DUE as TEAM_DUE, TEAM_PAYMENT, TEAM_URL } from './testing/team-payment-harness';

const CHECKOUT = 'https://checkout.example.test/cs_1';
const CANT_CONFIRM = "This payment can't be confirmed. Ask the organizer if they received it.";
const NOT_TAKING = "Gulf Coast Sport & Social isn't taking payments right now.";
const NOT_CONFIGURED = 'Payments are not configured on this deployment.';
const WAIT = "Your team's payment is in progress. Pay once it's done.";
const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';

const paidRow = <Row extends object>(row: Row) => ({ ...row, state: 'paid' as const });

describe('PlayerPriceSection', () => {
  let o: Awaited<ReturnType<typeof openLoadingPlayerPrice>>;

  async function open(own: OwnPayment[], query?: string) {
    o = await openPlayerPrice(answerOf(own), { query });
  }

  const section = () => o.page.querySelector<HTMLElement>('[data-testid="player-price"]')!;
  const panels = () => [...section().querySelectorAll<HTMLElement>('app-checkout-panel')];
  const status = (index = 0) => text(panels()[index].querySelector('[role="status"]'));
  const alert = () => section().querySelector<HTMLElement>('[role="alert"]');
  const button = (index = 0) => panels()[index]?.querySelector('button') ?? null;
  const address = () => TestBed.inject(Router).url;
  const rowStates = () =>
    [...o.page.querySelectorAll('[aria-labelledby="roster-heading"] li')].map(
      (row) => text(row.querySelector('[data-testid="player-price-state"]')) ?? '',
    );

  const rowAdjustments = () =>
    [...o.page.querySelectorAll('[aria-labelledby="roster-heading"] li')].map((row) =>
      [...row.querySelectorAll('[data-testid="player-price-adjustment"]')].map((line) =>
        text(line),
      ),
    );

  async function pressPay(index = 0) {
    button(index)!.focus();
    button(index)!.click();
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  describe('who sees it', () => {
    it('is not on a page with no player price, or an opponent’s, and asks nothing', async () => {
      o = await openLoadingPlayerPrice('', { ...PLAYER_TEAM, hasPlayerPrice: undefined });
      expect(section()).toBeNull();
      expect(o.subscription(PLAYER_PAYMENTS)).toBeUndefined();
      expect(rowStates()).toEqual(['', '', '']);
    });

    it('goes when the season no longer has a player price', async () => {
      o = await openPlayerPrice(null);
      expect(section()).toBeNull();
    });

    it('is not shown to an organizer with no entry, who reads each state on the roster', async () => {
      o = await openLoadingPlayerPrice('', MANAGED_TEAM);
      expect(section()).toBeNull();
      expect(
        o.page.querySelectorAll('[data-testid="player-price-state"] [data-slot="skeleton"]'),
      ).toHaveLength(3);
      await o.answer(answerOf([], { rows: ROWS }));
      expect(section()).toBeNull();
      expect(rowStates()).toEqual(['Paid', 'Payment due', 'Processing']);
    });

    it('tells that organizer when the states did not load, and drops their place', async () => {
      o = await openLoadingPlayerPrice('', MANAGED_TEAM);
      o.subscription(PLAYER_PAYMENTS)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toBe("Payment details didn't load.");
      expect(o.page.querySelector('[data-testid="player-price-state"]')).toBeNull();
    });

    it('gives that organizer the words of a refund or a dispute on the player’s row', async () => {
      o = await openPlayerPrice(answerOf([], { rows: ROWS }), { team: MANAGED_TEAM });
      expect(rowAdjustments()).toEqual([[], [], []]);
      await o.answer(answerOf([], { rows: ADJUSTED_ROWS }));
      expect(rowAdjustments()).toEqual([
        ['Partly refunded ($20.00) · Disputed', 'Earlier payment: Refunded · Dispute lost'],
        [],
        ['Dispute lost'],
      ]);
      expect(rowStates()).toEqual(['Paid', 'Payment due', 'Paid']);
    });

    it('gives a teammate no state on any roster row', async () => {
      await open([DUE]);
      expect(rowStates()).toEqual(['', '', '']);
    });

    it.each(['unavailable', 'not_configured'] as const)(
      'the roster states read the same while payments are %s',
      async (availability) => {
        o = await openPlayerPrice(answerOf([], { rows: ROWS, availability }), {
          team: MANAGED_TEAM,
        });
        expect(rowStates()).toEqual(['Paid', 'Payment due', 'Processing']);
      },
    );
  });

  describe('each state', () => {
    it.each([
      { state: 'due', payment: DUE, says: 'Payment due', pay: 'Pay $60.00' },
      { state: 'pending', payment: PENDING, says: 'Payment due', pay: 'Pay $60.00' },
      { state: 'failed', payment: FAILED, says: 'Payment failed. Try again.', pay: 'Pay $60.00' },
      { state: 'processing', payment: PROCESSING, says: 'Payment processing…', pay: '' },
      { state: 'not to be confirmed', payment: UNCONFIRMED, says: CANT_CONFIRM, pay: '' },
      { state: 'paid', payment: PAID, says: 'Paid', pay: '' },
      { state: 'paid offline', payment: PAID_OFFLINE, says: 'Paid offline', pay: '' },
      { state: 'a team payment in progress', payment: TEAM_PAYING, says: WAIT, pay: '' },
    ])('$state', async ({ payment, says, pay }) => {
      await open([payment]);
      expect(text(section())).toContain('Player price $60.00');
      expect(status()).toBe(says);
      expect(text(button()) ?? '').toBe(pay);
    });

    it('gives each entry’s own refund and dispute, also of an earlier payment while one is due', async () => {
      const earlier = { ...minors(DUE), adjustments: ['Earlier payment: Refunded'] };
      await open([ADJUSTED, earlier]);
      const lines = (index: number) =>
        [...panels()[index].querySelectorAll('[role="status"] p')].map((line) => text(line));
      expect(lines(0)).toEqual([
        'Paid',
        'Partly refunded ($20.00) · Disputed',
        'Earlier payment: Refunded · Dispute lost',
      ]);
      expect(lines(1)).toEqual(['Payment due', 'Earlier payment: Refunded']);
      expect(text(button(1))).toBe('Pay $60.00 for Leo R.');
      expect(rowAdjustments()).toEqual([[], [], []]);
    });

    it('a shown fee is in the amount and named under it, also while the payment is pending', async () => {
      await open([FEE_SHOWN]);
      expect(text(button())).toBe('Pay $63.00');
      const fee = document.getElementById(button()!.getAttribute('aria-describedby')!);
      expect(text(fee)).toBe('Includes a $3.00 platform fee.');
      const small = { ...PENDING, priceCents: 3_000, amountCents: 3_200, platformFeeCents: 200 };
      await o.answer(answerOf([small]));
      expect(text(button())).toBe('Pay $32.00');
    });

    it.each([
      ['unavailable', NOT_TAKING],
      ['not_configured', NOT_CONFIGURED],
    ] as const)('%s: a notice stands only where Pay would', async (availability, notice) => {
      for (const payment of [DUE, FAILED]) {
        o = await openPlayerPrice(answerOf([payment], { availability }));
        expect(text(section())).toContain(notice);
        expect(status()).toBe('Payment due');
        expect(button()).toBeNull();
        TestBed.resetTestingModule();
      }
      for (const [payment, says] of [
        [PAID, 'Paid'],
        [PROCESSING, 'Payment processing…'],
        [TEAM_PAYING, WAIT],
      ] as const) {
        o = await openPlayerPrice(answerOf([payment], { availability }));
        expect(text(section())).not.toContain(notice);
        expect(status()).toBe(says);
        TestBed.resetTestingModule();
      }
    });

    it('names the simulation where payments are simulated', async () => {
      o = await openPlayerPrice(answerOf([minors(DUE)]), { simulated: true });
      expect(text(section())).toContain(SIMULATED);
      expect(text(button())).toBe('Pay $60.00');
      await o.answer(answerOf([minors(DUE)]), { simulated: false });
      expect(text(section())).not.toContain('Simulated');
    });
  });

  it.each([
    { state: 'due', payment: DUE, shown: true },
    { state: 'paid offline', payment: PAID_OFFLINE, shown: false },
    { state: 'processing', payment: PROCESSING, shown: false },
    { state: 'a team payment in progress', payment: TEAM_PAYING, shown: false },
  ])('$state: tells a player who paid another way whom to ask: $shown', async (check) => {
    await open([check.payment]);
    expect(text(section())!.includes('Ask them to mark it paid offline.')).toBe(check.shown);
  });

  describe('a player price paid offline, for an organizer', () => {
    const markButtons = () =>
      [...o.page.querySelectorAll('[aria-labelledby="roster-heading"] li')].map((row) =>
        [...row.querySelectorAll('button')].find((candidate) =>
          text(candidate)!.startsWith('Mark paid offline'),
        ),
      );
    const markButton = () => markButtons()[1]!;
    const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    const inDialog = (name: string) =>
      [...dialog()!.querySelectorAll('button')].find((candidate) => text(candidate) === name)!;
    const notice = () =>
      o.page.querySelector<HTMLElement>('[aria-labelledby="roster-heading"] [data-slot="alert"]');

    const OWES = organizedTeam(OWN_ENTRY);
    const { league, season, tournament } = TOURNAMENT_TEAM;
    const IN_TOURNAMENT = { league, season, tournament };

    async function openRoster(team: object = OWES) {
      o = await openPlayerPrice(answerOf([], { rows: OFFLINE_ROWS }), { team });
    }

    async function openDialog() {
      await openRoster();
      markButton().focus();
      markButton().click();
      await o.flush();
      o.subscription(OFFLINE_QUOTE)!.emit(
        offlineQuote({ name: 'Demo Player', priceCents: 6_000, feeCents: 300 }),
      );
      await o.flush();
    }

    it.each([
      { program: 'season', team: OWES },
      { program: 'tournament', team: { ...OWES, ...IN_TOURNAMENT } },
    ])('names the $program whose player price is gone', async ({ program, team }) => {
      await openRoster(team);
      markButton().click();
      await o.flush();
      o.subscription(OFFLINE_QUOTE)!.emit(refusedQuote('Demo Player', { code: 'not_priced' }));
      await o.flush();
      expect(text(dialog()!.querySelector('[role="status"]'))).toBe(
        `This ${program} has no player price.`,
      );
    });

    it('reads as paid offline on the row, and only the row that owes it can be marked', async () => {
      await openRoster();
      expect(rowStates()).toEqual(['Paid offline', 'Payment due', 'Processing']);
      expect(markButtons().map((candidate) => candidate && text(candidate))).toEqual([
        undefined,
        'Mark paid offline for Demo Player',
        undefined,
      ]);
      expect(markButton().getAttribute('aria-haspopup')).toBe('dialog');
    });

    const offered = () => markButtons().map((candidate) => candidate !== undefined);
    const DUE_ROW = [false, true, false];
    const NO_ROW = [false, false, false];

    it('offers the mark before the payment states answer, and keeps the same button once they do', async () => {
      o = await openLoadingPlayerPrice('', OWES);
      expect(offered()).toEqual(DUE_ROW);
      const shown = markButton();
      await o.answer(answerOf([], { rows: OFFLINE_ROWS }));
      expect(offered()).toEqual(DUE_ROW);
      expect(markButton()).toBe(shown);
    });

    it.each([
      { why: 'fail to load', stop: () => o.subscription(PLAYER_PAYMENTS)!.fail(new Error('x')) },
      { why: 'wait for a connection', stop: () => setBrowserOnline(false) },
    ])('still offers the mark when the payment states $why', async ({ stop }) => {
      o = await openLoadingPlayerPrice('', OWES);
      stop();
      await o.flush();
      expect(rowStates()).toEqual(['', '', '']);
      expect(offered()).toEqual(DUE_ROW);
    });

    it.each([
      { says: 'paid', payments: answerOf([], { rows: ROWS!.map(paidRow) }) },
      { says: 'gone from the roster', payments: answerOf([], { rows: [] }) },
      { says: 'without a price', payments: null },
    ])('takes the mark away once when the payments say the entry is $says first', async (first) => {
      o = await openLoadingPlayerPrice('', OWES);
      await o.answer(first.payments);
      expect(offered()).toEqual(NO_ROW);
      o.subscription('teams:getForMember')!.emit(organizedTeam());
      await o.flush();
      expect(offered()).toEqual(NO_ROW);
    });

    it('waits for the roster when the payments say first that a price is due', async () => {
      await openRoster(organizedTeam());
      expect(offered()).toEqual(NO_ROW);
      o.subscription('teams:getForMember')!.emit(OWES);
      await o.flush();
      expect(offered()).toEqual(DUE_ROW);
    });

    it('a captain who manages the team, but not the league, cannot mark it', async () => {
      await openRoster(MANAGED_TEAM);
      expect(rowStates()).toEqual(['Paid offline', 'Payment due', 'Processing']);
      expect(markButtons()).toEqual([undefined, undefined, undefined]);
    });

    it('a teammate sees neither the states nor a way to mark them', async () => {
      await open([DUE]);
      expect(rowStates()).toEqual(['', '', '']);
      expect(markButtons()).toEqual([undefined, undefined, undefined]);
    });

    it('a mark sends the roster entry and moves focus to a status with the fee', async () => {
      await openDialog();
      expect(o.subscription(OFFLINE_QUOTE)!.args).toEqual({ rosterEntryId: OWN_ENTRY });
      expect(text(dialog()!.querySelector('h2'))).toBe('Mark Demo Player paid offline?');
      inDialog('Mark paid offline').click();
      await o.flush();
      const [call] = o.convex.calls;
      expect([call.name, call.args]).toEqual([MARK_OFFLINE, { rosterEntryId: OWN_ENTRY }]);
      await o.answer(
        answerOf([], {
          rows: [{ rosterEntryId: OWN_ENTRY, state: 'paid', paidOffline: true }],
        }),
      );
      call.resolve({ feeCents: 300 });
      await o.flush();
      expect(dialog()).toBeNull();
      expect(text(notice())).toBe(
        'Demo Player marked paid offline. $3.00 added to the next platform bill.',
      );
      expect(document.activeElement).toBe(notice());
      expect(rowStates()[1]).toBe('Paid offline');
      expect(markButton()).toBeUndefined();
    });

    it('Cancel marks nothing and returns focus to the row’s button', async () => {
      await openDialog();
      inDialog('Cancel').click();
      await o.flush();
      expect(dialog()).toBeNull();
      expect(o.convex.calls).toEqual([]);
      expect(document.activeElement).toBe(markButton());
    });

    it('Cancel after the player paid online moves focus to the Roster heading', async () => {
      await openDialog();
      await o.answer(answerOf([], { rows: [] }));
      inDialog('Cancel').click();
      await o.flush();
      expect(document.activeElement).toBe(o.page.querySelector('#roster-heading'));
    });
  });

  describe('an entry that is not active', () => {
    const YOURS = "You'll be active on the team once this is paid.";
    const LEOS = 'Leo R. will be active on the team once this is paid.';
    const notActive = () =>
      [...o.page.querySelectorAll('[aria-labelledby="roster-heading"] li')].map(
        (row) => text(row.querySelector('[data-testid="not-active"]')) ?? '',
      );

    it('says what paying changes, for the player and for their minor, and marks their rows', async () => {
      o = await openPlayerPrice(answerOf([inactive(DUE), inactive(minors(DUE))]), {
        team: LATE_TEAM,
      });
      expect([status(0), status(1)]).toEqual(['Payment due', 'Payment due']);
      expect(text(panels()[0])).toContain(YOURS);
      expect(text(panels()[1])).toContain(LEOS);
      expect(notActive()).toEqual(['', 'Not active', 'Not active']);
    });

    it.each([
      { state: 'pending', payment: PENDING },
      { state: 'failed', payment: FAILED },
      { state: 'processing', payment: PROCESSING },
    ])('still says so while the payment is $state', async ({ payment }) => {
      await open([inactive(payment)]);
      expect(text(section())).toContain(YOURS);
    });

    it('leaves it out while the team payment is in progress, which may pay for the place first', async () => {
      await open([inactive(TEAM_PAYING)]);
      expect(status()).toBe(WAIT);
      expect(text(section())).not.toContain('active on the team');
    });

    it('loses the line and the badge when the payment is received, with no reload', async () => {
      o = await openPlayerPrice(answerOf([inactive(PROCESSING)]), { team: LATE_TEAM });
      o.subscription(PLAYER_PAYMENTS)!.emit(answerOf([PAID]));
      o.subscription('teams:getForMember')!.emit({ ...LATE_TEAM, inactiveEntryIds: [MINOR_ENTRY] });
      await o.flush();
      expect(status()).toBe('Paid Payment received.');
      expect(text(section())).not.toContain('active on the team');
      expect(notActive()).toEqual(['', '', 'Not active']);
    });

    it('says nothing of it to a player whose place is paid for while their price is due', async () => {
      await open([DUE]);
      expect(status()).toBe('Payment due');
      expect(text(section())).not.toContain('active on the team');
      expect(notActive()).toEqual(['', '', '']);
    });
  });

  describe('a guardian who also plays', () => {
    it('has a price, a state, and a Pay for each entry, told apart by name', async () => {
      await open([PAID, minors(DUE)]);
      expect(panels().map((panel) => text(panel.querySelector('p')))).toEqual([
        'Player price $60.00',
        'Player price for Leo R. $60.00',
      ]);
      expect([status(0), status(1)]).toEqual(['Paid', 'Payment due']);
      await o.answer(answerOf([DUE, minors(DUE)]));
      expect(panels().map((_, index) => text(button(index)))).toEqual([
        'Pay $60.00 for yourself',
        'Pay $60.00 for Leo R.',
      ]);
    });

    it('pays for the pressed entry only, and the other stays due', async () => {
      await open([DUE, minors(DUE)]);
      await pressPay(1);
      expect(text(button(1))).toBe('Opening checkout…');
      expect(text(button(0))).toBe('Pay $60.00 for yourself');
      expect(o.convex.calls.map(({ name, args }) => [name, args])).toEqual([
        ['payments:start', { kind: 'player', rosterEntryId: MINOR_ENTRY }],
      ]);
      o.convex.calls[0].resolve({ url: CHECKOUT });
      await o.flush();
      expect(o.opened).toEqual([CHECKOUT]);
    });

    it('shows a refusal on the pressed entry only', async () => {
      await open([DUE, minors(DUE)]);
      await pressPay(1);
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(panels()[0].querySelector('[role="alert"]')).toBeNull();
      expect(text(panels()[1].querySelector('[role="alert"]'))).toBe(
        "Checkout didn't open. Try again.",
      );
      expect(document.activeElement).toBe(alert());
    });
  });

  describe('opening Checkout', () => {
    it.each([
      ['checkout_expiring', 'Your last checkout is still closing. Try again later.'],
      ['payment_processing', "Your payment is processing. There's nothing more to pay."],
      ['payment_in_progress', WAIT],
      ['not_rostered', "Checkout didn't open. Try again."],
    ])('refused %s: a focused alert says so, and Pay is back', async (code, title) => {
      await open([DUE]);
      await pressPay();
      expect(button()!.getAttribute('aria-disabled')).toBe('true');
      o.convex.calls[0].reject(new ConvexError({ code }));
      await o.flush();
      expect(text(alert())).toBe(title);
      expect(document.activeElement).toBe(alert());
      expect(text(button())).toBe('Pay $60.00');
    });

    it('offline: looks disabled, and a press sends nothing and says so', async () => {
      await open([DUE]);
      setBrowserOnline(false);
      await o.flush();
      expect(button()!.getAttribute('aria-disabled')).toBe('true');
      await pressPay();
      expect(text(alert())).toContain("Checkout was not opened. Try again when you're connected.");
      expect(o.convex.calls).toEqual([]);
    });

    it('moves focus to the section when the pressed Pay gives way to the team’s payment, or to an error', async () => {
      await open([DUE]);
      button()!.focus();
      await o.answer(answerOf([TEAM_PAYING]));
      expect(document.activeElement).toBe(section());

      await o.answer(answerOf([DUE]));
      button()!.focus();
      o.subscription(PLAYER_PAYMENTS)!.fail(new Error('Server Error'));
      await o.flush();
      expect(button()).toBeNull();
      expect(document.activeElement).toBe(section());
    });

    it('moves focus to the section when payments pause while Pay has it, and offers Pay again after', async () => {
      await open([DUE]);
      button()!.focus();
      await o.answer(answerOf([DUE], { availability: 'unavailable' }));
      expect(text(section())).toContain(NOT_TAKING);
      expect(button()).toBeNull();
      expect(document.activeElement).toBe(section());
      await o.answer(answerOf([DUE]));
      expect(text(section())).not.toContain(NOT_TAKING);
      expect(button()).not.toBeNull();
    });

    it('moves focus to the section when the entry of the focused Pay is removed', async () => {
      await open([DUE, minors(DUE)]);
      button(1)!.focus();
      await o.answer(answerOf([DUE]));
      expect(document.activeElement).toBe(section());
    });
  });

  describe('back from Checkout', () => {
    it('reads as processing until the payment is paid, says it was received, and cleans the address', async () => {
      await open([PENDING], `?playerPayment=${PLAYER_PAYMENT_ID}`);
      expect(status()).toBe('Payment processing…');
      expect(button()).toBeNull();
      expect(address()).toBe(TEAM_URL);
      await o.answer(answerOf([PAID]));
      expect(status()).toBe('Paid Payment received.');
    });

    it('says the payment was received when its event came first', async () => {
      await open([PAID], `?playerPayment=${PLAYER_PAYMENT_ID}`);
      expect(status()).toBe('Paid Payment received.');
    });

    it('marks only the entry the payment is for', async () => {
      await open(
        [{ ...PENDING, paymentId: 'payment_own' as never }, minors(PENDING)],
        `?playerPayment=${PLAYER_PAYMENT_ID}`,
      );
      expect([status(0), status(1)]).toEqual(['Payment due', 'Payment processing…']);
    });

    it('cancelled: says so on the entry in the address only, with Pay, until the next press', async () => {
      await open([DUE, minors(PENDING)], `?playerPayment=cancelled&entry=${MINOR_ENTRY}`);
      expect([status(0), status(1)]).toEqual([
        'Payment due',
        "Payment not finished. Leo R. is on the team; pay when you're ready.",
      ]);
      expect(address()).toBe(TEAM_URL);
      await pressPay(1);
      expect(status(1)).toBe('Payment due');
    });

    it('cancelled for the player: says they are on the team', async () => {
      await open([PENDING], `?playerPayment=cancelled&entry=${OWN_ENTRY}`);
      expect(status()).toBe("Payment not finished. You're on the team; pay when you're ready.");
      expect(text(button())).toBe('Pay $60.00');
    });

    it.each([
      `?playerPayment=payment_other`,
      `?playerPayment=cancelled&entry=re_other`,
      `?playerPayment=cancelled`,
    ])('an address that names nothing of the viewer’s changes nothing: %s', async (query) => {
      await open([PENDING], query);
      expect(status()).toBe('Payment due');
      expect(address()).toBe(TEAM_URL);
    });

    it('replaces the address once the payments answer, so Back and a reload do not replay it', async () => {
      o = await openLoadingPlayerPrice(`?playerPayment=cancelled&entry=${OWN_ENTRY}`);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      expect(address()).toContain('playerPayment=cancelled');
      await o.answer(answerOf([PENDING]));
      expect(navigate).toHaveBeenCalledOnce();
      expect(navigate.mock.calls[0]?.[1]).toMatchObject({ replaceUrl: true });
    });

    it.each([
      {
        query: '?payment=cancelled',
        team: "Payment not finished. Your team is registered; pay when you're ready.",
        player: 'Payment due',
      },
      {
        query: `?playerPayment=cancelled&entry=${OWN_ENTRY}`,
        team: 'Payment due',
        player: "Payment not finished. You're on the team; pay when you're ready.",
      },
    ])('the team’s and the player’s return stay apart: $query', async ({ query, team, player }) => {
      const captain = { ...PLAYER_TEAM, hasTeamPayment: true, viewerIsCaptain: true };
      o = await openLoadingPlayerPrice(query, captain);
      o.subscription(TEAM_PAYMENT)!.emit(TEAM_DUE);
      await o.answer(answerOf([DUE]));
      expect(text(o.page.querySelector('[data-testid="team-payment"] [role="status"]'))).toBe(team);
      expect(status()).toBe(player);
      expect(address()).toBe(TEAM_URL);
    });
  });

  describe('from a form whose Checkout did not open', () => {
    const notOpened = (entry: string, how = 'not_opened') => `?playerPayment=${how}&entry=${entry}`;

    it.each([
      {
        who: 'the player',
        own: [DUE, minors(DUE)],
        query: notOpened(OWN_ENTRY),
        index: 0,
        says: "Checkout didn't open. You're on the team. Press Pay to try again.",
      },
      {
        who: 'the minor',
        own: [DUE, minors(DUE)],
        query: notOpened(MINOR_ENTRY),
        index: 1,
        says: "Checkout didn't open. Leo R. is on the team. Press Pay to try again.",
      },
      {
        who: 'a captain who registered the team',
        own: [DUE],
        query: notOpened(OWN_ENTRY, 'register_not_opened'),
        index: 0,
        says: "Checkout didn't open. Your team is registered. Press Pay to try again.",
      },
      {
        who: 'a captain who registered the team for a tournament',
        team: TOURNAMENT_TEAM,
        own: [DUE],
        query: notOpened(OWN_ENTRY, 'register_not_opened'),
        index: 0,
        says: "Checkout didn't open. Your team is registered. Press Pay to try again.",
      },
    ])(
      'says so on the entry of $who, with focus and Pay',
      async ({ own, query, team, index, says }) => {
        o = await openPlayerPrice(answerOf(own), { query, team });
        expect(section().querySelectorAll('[role="alert"]')).toHaveLength(1);
        expect(text(panels()[index].querySelector('[role="alert"]'))).toBe(says);
        expect(document.activeElement).toBe(alert());
        expect(o.page.querySelectorAll('app-admin-alert')).toHaveLength(1);
        expect(button(index)).not.toBeNull();
        expect(address()).toBe(TEAM_URL);
        await pressPay(index);
        expect(alert()).toBeNull();
      },
    );

    it.each([
      { what: 'an entry that is not the viewer’s', payment: DUE, entry: 're_other' },
      { what: 'a price the team’s payment holds', payment: TEAM_PAYING, entry: OWN_ENTRY },
      { what: 'a price paid meanwhile', payment: PAID, entry: OWN_ENTRY },
    ])('says nothing for $what, and cleans the address', async ({ payment, entry }) => {
      for (const how of ['not_opened', 'register_not_opened']) {
        await open([payment], notOpened(entry, how));
        expect(alert()).toBeNull();
        expect(address()).toBe(TEAM_URL);
        TestBed.resetTestingModule();
      }
    });

    it('shows only why there is no Pay while the organization takes no payments', async () => {
      o = await openPlayerPrice(answerOf([DUE], { availability: 'unavailable' }), {
        query: notOpened(OWN_ENTRY),
      });
      expect(alert()).toBeNull();
      expect(text(section())).toContain(NOT_TAKING);
      expect(address()).toBe(TEAM_URL);
    });
  });

  describe('with no answer', () => {
    it('shows a skeleton and says so, until the notice above the price is known too', async () => {
      o = await openLoadingPlayerPrice();
      expect(status()).toContain('Loading the player price.');
      o.subscription(PLAYER_PAYMENTS)!.emit(answerOf([DUE]));
      await o.flush();
      expect(status()).toContain('Loading the player price.');
      expect(button()).toBeNull();
      o.subscription(CONFIGURED)!.emit(PAYMENTS);
      await o.flush();
      expect(status()).toBe('Payment due');
    });

    it('a failure says so inside the section, and the rest of the page stays', async () => {
      o = await openLoadingPlayerPrice(`?playerPayment=${PLAYER_PAYMENT_ID}`);
      o.subscription(PLAYER_PAYMENTS)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toBe("Payment details didn't load.");
      expect(section().querySelector('a')!.getAttribute('href')).toBe(
        `${TEAM_URL}?playerPayment=${PLAYER_PAYMENT_ID}`,
      );
      expect(text(o.page.querySelector('#roster-heading'))).toBe('Roster');
    });

    it('offline shows a line in place of the skeleton', async () => {
      o = await openLoadingPlayerPrice();
      setBrowserOnline(false);
      await o.flush();
      expect(text(section())).toContain("The player price shows when you're connected.");
      expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();
    });
  });
});
