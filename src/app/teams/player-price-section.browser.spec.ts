import { userEvent } from 'vitest/browser';
import type { Id } from '../../../convex/_generated/dataModel';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { text } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import {
  ADJUSTED,
  ADJUSTED_ROWS,
  answerOf,
  CAPTAIN_ENTRY,
  DUE,
  FAILED,
  FEE_SHOWN,
  inactive,
  LATE_TEAM,
  MANAGED_TEAM,
  MINOR_ENTRY,
  minors,
  OFFLINE_ROWS,
  openLoadingPlayerPrice,
  openPlayerPrice,
  organizedTeam,
  OWN_ENTRY,
  PAID,
  PAID_OFFLINE,
  PENDING,
  PLAYER_PAYMENT_ID,
  PLAYER_PAYMENTS,
  PROCESSING,
  ROWS,
  TEAM_PAYING,
  type OwnPayment,
  type PlayerPayments,
} from './testing/player-price-harness';

type Opened = Awaited<ReturnType<typeof openLoadingPlayerPrice>>;

async function opening(): Promise<Opened> {
  const o = await openPlayerPrice(answerOf([DUE]));
  await userEvent.click(o.page.querySelector('[data-testid="player-price"] button')!);
  await o.flush();
  return o;
}

async function refused(): Promise<Opened> {
  const o = await opening();
  o.convex.calls[0].reject(new Error('Server Error'));
  await o.flush();
  return o;
}

async function offline(): Promise<Opened> {
  const o = await openPlayerPrice(answerOf([DUE]));
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function loadFailed(): Promise<Opened> {
  const o = await openLoadingPlayerPrice();
  o.subscription(PLAYER_PAYMENTS)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

const answered =
  (
    own: OwnPayment[],
    more?: Partial<PlayerPayments>,
    options?: Parameters<typeof openPlayerPrice>[1],
  ) =>
  () =>
    openPlayerPrice(answerOf(own, more), options);
const managed = { team: MANAGED_TEAM };

/** A player's page has no invite form; a manager's has it, and on a phone the link to it. */
const PLAYER_STOPS = { phone: 5, desktop: 5 };
/** The Add a minor form: the name and the button. */
const ADD_MINOR_STOPS = 2;
const MANAGER_STOPS = { phone: 8, desktop: 7 };

const STATES = [
  { state: 'loading', open: () => openLoadingPlayerPrice(), stops: 0, addMinor: 1 },
  { state: 'due', open: answered([DUE]), stops: 1 },
  { state: 'due with a shown fee', open: answered([FEE_SHOWN]), stops: 1 },
  { state: 'due for a player and a minor', open: answered([FEE_SHOWN, minors(DUE)]), stops: 2 },
  {
    state: 'due for a player and a minor who are not active',
    open: answered([inactive(FEE_SHOWN), inactive(minors(DUE))], {}, { team: LATE_TEAM }),
    stops: 2,
  },
  { state: 'opening', open: opening, stops: 1 },
  { state: 'processing', open: answered([PROCESSING]), stops: 0 },
  {
    state: 'received',
    open: answered([PAID], {}, { query: `?playerPayment=${PLAYER_PAYMENT_ID}` }),
    stops: 0,
  },
  {
    state: 'refunded and disputed, with an earlier payment refunded beside one that is due',
    open: answered([ADJUSTED, { ...minors(DUE), adjustments: ['Earlier payment: Refunded'] }]),
    stops: 1,
  },
  { state: 'paid offline', open: answered([PAID_OFFLINE]), stops: 0 },
  { state: 'failed', open: answered([FAILED]), stops: 1 },
  {
    state: 'cancelled',
    open: answered([PENDING], {}, { query: `?playerPayment=cancelled&entry=${OWN_ENTRY}` }),
    stops: 1,
  },
  { state: 'team payment in progress', open: answered([TEAM_PAYING]), stops: 0 },
  {
    state: 'unavailable',
    open: answered([DUE], { availability: 'unavailable' }),
    stops: 0,
    addMinor: 0,
  },
  { state: 'not configured', open: answered([DUE], { availability: 'not_configured' }), stops: 0 },
  { state: 'simulated', open: answered([minors(DUE)], {}, { simulated: true }), stops: 1 },
  { state: 'refused', open: refused, stops: 1 },
  { state: 'load error', open: loadFailed, stops: 1, addMinor: 1 },
  { state: 'offline', open: offline, stops: 1 },
  { state: 'roster states', open: answered([], { rows: ROWS }, managed), manager: true, stops: 0 },
  {
    state: 'roster states of an organizer who can mark a price paid offline',
    open: answered([], { rows: OFFLINE_ROWS }, { team: organizedTeam(OWN_ENTRY) }),
    manager: true,
    stops: 4,
  },
  {
    state: 'roster states with refunds and disputes',
    open: answered([], { rows: ADJUSTED_ROWS }, managed),
    manager: true,
    stops: 0,
  },
  {
    state: 'roster states of players who are not active',
    open: answered(
      [],
      { rows: ROWS },
      { team: { ...MANAGED_TEAM, inactiveEntryIds: LATE_TEAM.inactiveEntryIds } },
    ),
    manager: true,
    stops: 0,
  },
  {
    state: 'roster states loading',
    open: () => openLoadingPlayerPrice('', MANAGED_TEAM),
    manager: true,
    stops: 0,
  },
];

describe('PlayerPriceSection in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(STATES)('$state', ({ open, stops, manager, addMinor = ADD_MINOR_STOPS }) => {
    const pageStops = manager ? MANAGER_STOPS : PLAYER_STOPS;
    const ownStops = manager ? stops : stops + addMinor;

    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, pageStops.phone + ownStops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, pageStops.desktop + ownStops);
    });
  });

  it.each([
    { who: 'an active player', team: undefined, payment: DUE },
    { who: 'a player who is not active', team: LATE_TEAM, payment: inactive(DUE) },
  ])('keeps the height of the section when the due price of $who loads', async (shown) => {
    await setScreen(PHONE);
    await useTouch();
    const player = await openLoadingPlayerPrice('', shown.team);
    const section = () =>
      player.page.querySelector('[data-testid="player-price"]')!.getBoundingClientRect().height;
    const loading = section();
    await player.answer(answerOf([shown.payment]));
    expect(section()).toBe(loading);
  });

  it('keeps the height of the roster when its states load', async () => {
    await setScreen(PHONE);
    const organizer = await openLoadingPlayerPrice('', MANAGED_TEAM);
    const roster = () =>
      organizer.page.querySelector('[aria-labelledby="roster-heading"]')!.getBoundingClientRect()
        .height;
    const loading = roster();
    await organizer.answer(answerOf([], { rows: ROWS }));
    expect(roster()).toBe(loading);
  });

  describe.each([
    { screen: 'a phone', size: PHONE },
    { screen: 'a desktop', size: DESKTOP },
  ])('on $screen', ({ size }) => {
    it.each<{ what: string; due: Id<'rosterEntries'>[]; rows: PlayerPayments['rows'] }>([
      {
        what: 'a player and a minor owe',
        due: [OWN_ENTRY, MINOR_ENTRY],
        rows: [
          { rosterEntryId: CAPTAIN_ENTRY, state: 'paid' },
          { rosterEntryId: OWN_ENTRY, state: 'due' },
          { rosterEntryId: MINOR_ENTRY, state: 'due' },
        ],
      },
      {
        what: 'only the captain owes',
        due: [CAPTAIN_ENTRY],
        rows: [
          { rosterEntryId: CAPTAIN_ENTRY, state: 'due' },
          { rosterEntryId: OWN_ENTRY, state: 'paid', paidOffline: true },
          { rosterEntryId: MINOR_ENTRY, state: 'paid' },
        ],
      },
    ])(
      'moves no row and no button of an organizer’s roster as the payments load: $what',
      async ({ due, rows }) => {
        await setScreen(size);
        if (size === PHONE) await useTouch();
        const { page, answer } = await openLoadingPlayerPrice('', organizedTeam(...due));
        await settleLayout();
        const places = () =>
          [
            ...page.querySelectorAll(
              '[aria-labelledby="roster-heading"] :is(li, li h3, li button)',
            ),
          ].map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            const what = element.matches('li') ? 'row' : text(element);
            return { what, x, y, width, height };
          });
        const loading = places();
        await answer(answerOf([], { rows }));
        await settleLayout();
        expect(places()).toEqual(loading);
        expect(loading.filter((place) => place.what?.startsWith('Mark paid offline'))).toHaveLength(
          due.length,
        );
      },
    );
  });
});
