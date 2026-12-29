import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import {
  expectNoAxeViolations,
  expectReflow,
  isUncovered,
} from '../../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout } from '../../core/testing/browser/screen';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { EMPTY_SEASON, GET_VIEW, openLoadingSeason, openSeason } from './testing/season-harness';

const PRICED = { ...EMPTY_SEASON, teamPriceCents: 40000 };

const SCREENS = [
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
] as const;

describe('SeasonPrices in a browser', () => {
  let o: Awaited<ReturnType<typeof openSeason>>;
  let card: HTMLElement;

  async function open(view: unknown = PRICED) {
    o = await openSeason(view);
    card = o.page.querySelector<HTMLElement>('section[aria-labelledby="prices-heading"]')!;
  }

  afterEach(() => vi.restoreAllMocks());

  const panel = () => document.querySelector<HTMLElement>('#prices-form');
  /** The panel's controls while it is open, and the card's otherwise. */
  const front = () => panel() ?? card;
  const button = (label: string) =>
    [...front().querySelectorAll('button')].find((each) => text(each)?.startsWith(label))!;
  const field = (id: string) => front().querySelector<HTMLInputElement>(`#edit-${id}`)!;
  const part = (id: string) => front().querySelector<HTMLElement>(`#edit-${id}`)!;
  const footer = () => front().querySelector<HTMLElement>('[data-slot="form-footer"]')!;
  const alert = () => front().querySelector<HTMLElement>('[data-slot="alert"]')!;

  async function press(label: string) {
    await userEvent.click(button(label));
    await o.flush();
    await settleLayout();
  }

  async function typeTeamPrice(value: string) {
    await userEvent.fill(field('team-price'), value);
    await o.flush();
  }

  async function edit(value: string) {
    await open();
    await press('Edit');
    await typeTeamPrice(value);
  }

  async function answerSave(failure?: Error) {
    if (failure) o.convex.calls[0].reject(failure);
    else {
      o.convex.calls[0].resolve(null);
      await vi.waitFor(() => expect(panel()).toBeNull());
    }
    await o.flush();
    await settleLayout();
  }

  const STATES: [string, () => Promise<void>][] = [
    ['empty', () => open(EMPTY_SEASON)],
    ['populated', () => open()],
    ['locked', () => open({ ...PRICED, pricesLocked: true })],
    ['unavailable', () => open({ ...PRICED, pricesAvailable: false, priceLimits: undefined })],
    ['editing', () => edit('450')],
    [
      'invalid',
      async () => {
        await edit('5');
        await press('Save');
        expect(part('team-price-error')).not.toBeNull();
      },
    ],
    [
      'saving',
      async () => {
        await edit('450');
        await press('Save');
        expect(button('Saving…')).toBeDefined();
      },
    ],
    [
      'saved',
      async () => {
        await edit('450');
        await press('Save');
        await answerSave();
        expect(button('Undo')).toBeDefined();
      },
    ],
    [
      'failure',
      async () => {
        await edit('450');
        await press('Save');
        await answerSave(new Error('network'));
        expect(alert().getAttribute('role')).toBe('alert');
      },
    ],
    [
      'offline',
      async () => {
        await edit('450');
        setBrowserOnline(false);
        await o.flush();
        // Playwright waits for an `aria-disabled` button to be enabled before it clicks.
        button('Save').click();
        await o.flush();
        expect(alert().textContent).toContain("You're offline.");
      },
    ],
  ];

  describe.each(SCREENS)('on %s', (_, screen) => {
    it.each(STATES)('has no accessibility violation: %s', async (_state, show) => {
      await setScreen(screen);
      await show();
      await settleLayout();
      await expectNoAxeViolations(panel() ?? o.page);
    });

    it('has no accessibility violation: loading, and the prices keep their height when they arrive', async () => {
      await setScreen(screen);
      const loading = await openLoadingSeason();
      await expectNoAxeViolations(loading.page);
      const placeholder = loading.page.querySelector('app-season-loading [data-slot="card"]')!;
      const rows = placeholder.lastElementChild!.getBoundingClientRect().height;
      TestBed.resetTestingModule();
      await open();
      expect(card.querySelector('dl')!.getBoundingClientRect().height).toBeCloseTo(rows, 0);
    });
  });

  it.each(['empty', 'editing', 'saved'])('has no horizontal scroll at 320px: %s', async (state) => {
    await setScreen(PHONE);
    await STATES.find(([name]) => name === state)![1]();
    await expectReflow();
  });

  it.each(['team-price', 'player-price'])(
    'on a phone, keeps Save on screen and the description and error of %s above it',
    async (id) => {
      await setScreen({ width: PHONE.width, height: 420 });
      await open();
      await press('Edit');
      await userEvent.fill(field(id), '1');
      field(id).blur();
      await vi.waitFor(() => expect(part(`${id}-error`)).not.toBeNull());
      // Leaves only the top of the field on screen, under the footer.
      panel()!
        .querySelector('[data-slot="form-panel-body"]')!
        .scrollBy(0, field(id).getBoundingClientRect().top - (innerHeight - 20));
      field(id).focus();
      await settleLayout();
      expect(getComputedStyle(footer()).position).toBe('sticky');
      expect(isUncovered(button('Save'))).toBe(true);
      expect(isUncovered(field(id))).toBe(true);
      const footerTop = footer().getBoundingClientRect().top;
      for (const under of [`${id}-description`, `${id}-error`]) {
        expect(part(under).getBoundingClientRect().bottom, under).toBeLessThanOrEqual(footerTop);
      }
    },
  );

  it('prices that lock while Edit has focus leave focus on the heading', async () => {
    await setScreen(DESKTOP);
    await open();
    button('Edit').focus();
    o.subscription(GET_VIEW)!.emit({ ...PRICED, pricesLocked: true });
    await o.flush();
    await settleLayout();
    expect(document.activeElement).toBe(card.querySelector('#prices-heading'));
  });

  it('a refused Undo puts its alert on a phone’s screen', async () => {
    await setScreen(PHONE);
    await edit('450');
    await press('Save');
    await answerSave();
    o.subscription(GET_VIEW)!.emit({ ...PRICED, teamPriceCents: 45000, pricesLocked: true });
    await o.flush();
    await press('Undo');
    o.convex.calls[1].reject(new ConvexError({ code: 'prices_locked' }));
    await o.flush();
    await settleLayout();
    expect(document.activeElement).toBe(alert());
    expect(isUncovered(alert())).toBe(true);
    await expectNoAxeViolations(o.page);
  });
});
