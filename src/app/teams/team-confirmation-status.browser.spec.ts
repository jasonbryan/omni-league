import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
  isUncovered,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { openAdmin } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import {
  DUE,
  openLoadingTeamPayment,
  PAID,
  PROCESSING,
  SHARKS,
  TEAM_URL,
  type TeamPayment,
} from './testing/team-payment-harness';
import { TeamPage } from './team-page';

const PLAYERS = { kind: 'players', text: 'Needs 3 more players' };
const PRICE_DUE = { kind: 'team_price_due', text: 'Team price due' };

/** Its heading has one link fewer: a season's league and season are two. */
const IN_TOURNAMENT = {
  league: undefined,
  season: undefined,
  tournament: { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
};

async function open(reasons: object[], payment: TeamPayment = PAID, parent: object = {}) {
  const o = await openLoadingTeamPayment('', {
    ...SHARKS,
    ...parent,
    confirmation: { confirmed: reasons.length === 0, reasons },
  });
  await o.answer(payment);
  return o;
}

const block = (page: HTMLElement) =>
  page.querySelector<HTMLElement>('[data-testid="team-confirmation"]')!;

async function offline() {
  const o = await open([PLAYERS, PRICE_DUE], DUE);
  setBrowserOnline(false);
  await o.flush();
  return o;
}

/** The page's own links and buttons with a paid team price. A phone also has the link to the invite form. */
const PAGE_STOPS = { phone: 10, desktop: 9 };

const STATES = [
  { state: 'confirmed', words: 'Confirmed', show: () => open([]), stops: 0 },
  { state: 'needs players', words: 'Needs 3 more players', show: () => open([PLAYERS]), stops: 1 },
  {
    state: 'needs players, team price due',
    words: 'Team price due',
    show: () => open([PLAYERS, PRICE_DUE], DUE),
    stops: 2,
  },
  {
    state: 'team price processing',
    words: 'Team price processing',
    show: () =>
      open([{ kind: 'team_price_processing', text: 'Team price processing' }], PROCESSING),
    stops: 0,
  },
  {
    state: 'fees due',
    words: 'Fees due for 2 players',
    show: () => open([{ kind: 'fees', text: 'Fees due for 2 players' }]),
    stops: 0,
  },
  {
    state: 'a tournament team, needs players, team price due',
    words: 'Team price due',
    show: () => open([PLAYERS, PRICE_DUE], DUE, IN_TOURNAMENT),
    stops: 1,
  },
  { state: 'offline', words: 'Needs 3 more players', show: offline, stops: 2 },
];

describe('TeamConfirmationStatus in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(STATES)('$state', ({ show, stops, words }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await show();
      await settleLayout();
      expect(block(page).textContent).toContain(words);
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS.phone + stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await show();
      await settleLayout();
      expect(block(page).textContent).toContain(words);
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS.desktop + stops);
    });
  });

  it.each([
    ['a phone', PHONE],
    ['a desktop', DESKTOP],
  ])(
    'passes axe on %s while the team loads, with a line held for the status',
    async (_name, screen) => {
      await setScreen(screen);
      const { page, acceptToken, flush } = await openAdmin(
        [{ path: 'app/teams/:teamId', component: TeamPage }],
        TEAM_URL,
      );
      acceptToken();
      await flush();
      expect(page.querySelectorAll('main [data-slot="skeleton"]')).toHaveLength(14);
      await expectNoAxeViolations(page);
    },
  );

  it.each([
    ['a phone', PHONE],
    ['a tablet', { width: 820, height: 1180 }],
  ])(
    'on %s the link home, name, season, status, and Invite players read top to bottom',
    async (_name, screen) => {
      await setScreen(screen);
      const { page } = await open([PLAYERS]);
      const main = page.querySelector('main')!;
      const home = main.querySelector('a')!;
      expect([home.textContent.trim(), home.getAttribute('href')]).toEqual(['Home', '/app']);
      const invite = [...main.querySelectorAll('a[data-slot="button"]')].find(
        (link) => link.textContent.trim() === 'Invite players',
      )!;
      const parts = [
        home,
        main.querySelector('h1')!,
        main.querySelector('h1 + p')!,
        block(page),
        invite,
      ];
      for (const [index, part] of parts.entries()) {
        if (index === 0) continue;
        expect(part.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          parts[index - 1].getBoundingClientRect().bottom,
        );
      }
    },
  );

  it('moves focus to the invite form from the missing players', async () => {
    await setScreen(PHONE);
    const { page } = await open([PLAYERS]);
    const link = block(page).querySelector('a')!;
    await userEvent.click(link);
    await settleLayout();
    const field = page.querySelector<HTMLInputElement>('app-team-invite-panel input')!;
    expect(document.activeElement).toBe(field);
    expect(isUncovered(field)).toBe(true);
  });
});
