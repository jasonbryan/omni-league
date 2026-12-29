import { ConvexError } from 'convex/values';
import { PRICES_LOCKED_MESSAGE, seasonPriceLimits } from '../../../../convex/lib/seasonPricing';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { expectStickyFooterWithFocusFix } from '../admin/testing/sticky-footer-check';
import { EMPTY_SEASON, GET_VIEW, openSeason, SET_PRICES } from './testing/season-harness';

const PRICED = { ...EMPTY_SEASON, teamPriceCents: 40000 };
const UNAVAILABLE = "Payment settings aren't ready, so prices can't be set yet. Try again later.";

interface Prices {
  teamPriceCents: number;
  playerPriceCents: number;
}

/** A save of `prices` over the ones the organizer last saw. */
const sent = (prices: Prices, expected: Prices) => [
  SET_PRICES,
  { seasonId: 'se_summer27', ...prices, expected },
];
const changed = (current: Prices) =>
  new ConvexError({ code: 'prices_changed', message: 'Server text', current: { ...current } });
const locked = () => new ConvexError({ code: 'prices_locked', message: PRICES_LOCKED_MESSAGE });

describe('SeasonPrices', () => {
  let o: Awaited<ReturnType<typeof openSeason>>;
  let card: HTMLElement;

  async function open(view: unknown = PRICED) {
    o = await openSeason(view);
    card = o.page.querySelector<HTMLElement>('section[aria-labelledby="prices-heading"]')!;
  }

  afterEach(() => vi.restoreAllMocks());

  const prices = () =>
    [...card.querySelectorAll('dl > div')].map((row) => [...row.children].map(text));
  const note = () => text(card.querySelector('[data-testid="prices-note"]')) ?? null;
  const panel = () => document.querySelector<HTMLElement>('#prices-form');
  /** The panel's controls while it is open, and the card's otherwise. */
  const front = () => panel() ?? card;
  const button = (label: string) =>
    [...front().querySelectorAll('button')].find((each) => text(each)?.startsWith(label));
  const field = (id: string) => front().querySelector<HTMLInputElement>(`#edit-${id}`)!;
  const error = (id: string) => text(front().querySelector(`#edit-${id}-error`)) ?? null;
  const alert = () => front().querySelector<HTMLElement>('[data-slot="alert"]');
  const calls = () => o.convex.calls.map((call) => [call.name, call.args]);

  async function press(label: string) {
    button(label)!.click();
    await o.flush();
  }

  async function type(id: string, value: string) {
    field(id).value = value;
    field(id).dispatchEvent(new Event('input'));
    await o.flush();
  }

  async function show(view: unknown) {
    o.subscription(GET_VIEW)!.emit(view);
    await o.flush();
  }

  async function answer(call: number, failure?: Error) {
    if (failure) o.convex.calls[call].reject(failure);
    else o.convex.calls[call].resolve(null);
    await o.flush();
  }

  async function saveTeamPrice(value: string) {
    await press('Edit');
    await type('team-price', value);
    await press('Save');
  }

  /** Saves $450.00 over $400.00, as the server and the live query answer it. */
  async function saved() {
    await open();
    await saveTeamPrice('450');
    await show({ ...PRICED, teamPriceCents: 45000 });
    await answer(0);
  }

  describe('reading', () => {
    it('shows each price or None', async () => {
      await open();
      expect(prices()).toEqual([
        ['Team price', '$400.00'],
        ['Player price', 'None'],
      ]);
      expect(text(card)).not.toContain('Free season');
      expect(text(button('Edit'))).toBe('Edit prices');
      expect(note()).toBeNull();
    });

    it('names a season with neither price a free season', async () => {
      await open(EMPTY_SEASON);
      expect(prices().map(([, amount]) => amount)).toEqual(['None', 'None']);
      expect(text(card.querySelector('[data-slot="badge"]'))).toBe('Free season');
    });

    it('locked: the prices, why, and no Edit, also when the payment settings are not ready', async () => {
      await open({ ...PRICED, pricesLocked: true });
      expect(prices()[0]).toEqual(['Team price', '$400.00']);
      expect(note()).toBe('Prices are locked because a team or player has registered.');
      expect(card.querySelector('button')).toBeNull();
      await show({ ...PRICED, pricesLocked: true, pricesAvailable: false, priceLimits: undefined });
      expect(note()).toBe('Prices are locked because a team or player has registered.');
    });

    it('a registration that locks the prices moves focus from Edit to the heading, and leaves focus elsewhere alone', async () => {
      await open();
      button('Edit')!.focus();
      await show({ ...PRICED, pricesLocked: true });
      expect(button('Edit')).toBeUndefined();
      expect(document.activeElement).toBe(card.querySelector('#prices-heading'));

      await show(PRICED);
      const elsewhere = o.page.querySelector<HTMLElement>('a[href]')!;
      elsewhere.focus();
      await show({ ...PRICED, pricesLocked: true });
      expect(document.activeElement).toBe(elsewhere);
    });

    it('unavailable: the prices, why, and no Edit', async () => {
      await open({ ...PRICED, pricesAvailable: false, priceLimits: undefined });
      expect(prices()[0]).toEqual(['Team price', '$400.00']);
      expect(note()).toBe(UNAVAILABLE);
      expect(card.querySelector('button')).toBeNull();
    });
  });

  describe('editing', () => {
    it('opens one form with both prices, their minimums, and what a free season costs, focused on Team price', async () => {
      await open();
      await press('Edit');
      expect([field('team-price').value, field('player-price').value]).toEqual(['400', '']);
      expect(document.activeElement).toBe(field('team-price'));
      expect(field('team-price').inputMode).toBe('decimal');
      expect(text(front().querySelector('h2'))).toBe('Edit prices');
      expect(prices()[0]).toEqual(['Team price', '$400.00']);
      expect(text(front().querySelector('label[for="edit-team-price"]'))).toBe('Team price (USD)');
      expect(text(front().querySelector('label[for="edit-player-price"]'))).toBe(
        'Player price (USD)',
      );
      expect(text(front().querySelector('#edit-team-price-description'))).toBe(
        'Blank for none, or at least $8.50.',
      );
      expect(text(front().querySelector('#edit-player-price-description'))).toBe(
        'Blank for none, or at least $2.50.',
      );
      expect(text(front().querySelector('#edit-prices-hint'))).toBe(
        'Free seasons: your organization is billed $2.00 per rostered player.',
      );
      expectStickyFooterWithFocusFix(
        o.harness.fixture.debugElement,
        front().querySelector('form')!,
      );
    });

    it('checks against the floor the season has, not a fixed one', async () => {
      await open({ ...PRICED, priceLimits: seasonPriceLimits(300, 4) });
      await saveTeamPrice('8.50');
      expect(error('team-price')).toBe('Use $0 for no team price, or at least $12.50.');
    });

    it('checks a price once it is left, then on each keystroke until it is valid', async () => {
      await open();
      await press('Edit');
      await type('player-price', '2');
      expect(error('player-price')).toBeNull();
      field('player-price').dispatchEvent(new Event('blur'));
      await o.flush();
      expect(error('player-price')).toBe('Use $0 for no player price, or at least $2.50.');
      expect(field('player-price').getAttribute('aria-describedby')).toBe(
        'edit-player-price-description edit-player-price-error',
      );
      await type('player-price', '2.5');
      expect(error('player-price')).toBeNull();
    });

    it('a refused save focuses the first invalid price and sends nothing', async () => {
      await open();
      await press('Edit');
      await type('player-price', 'abc');
      await press('Save');
      expect(error('player-price')).toBe('Enter a price in dollars, such as 400 or 60.50.');
      expect(document.activeElement).toBe(field('player-price'));
      expect(calls()).toEqual([]);
    });

    it('Cancel and Escape close the form, send nothing, and return focus to Edit', async () => {
      await open();
      await press('Edit');
      await press('Cancel');
      expect(document.activeElement).toBe(button('Edit'));
      await press('Edit');
      field('team-price').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await o.flush();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(button('Edit'));
      expect(calls()).toEqual([]);
    });

    it('sends both prices in cents, blank as 0, and says it is saving', async () => {
      await open({ ...PRICED, playerPriceCents: 6000 });
      await press('Edit');
      await type('team-price', '1,000.50');
      await type('player-price', '');
      await press('Save');
      expect(calls()).toEqual([
        sent(
          { teamPriceCents: 100050, playerPriceCents: 0 },
          { teamPriceCents: 40000, playerPriceCents: 6000 },
        ),
      ]);
      expect(text(button('Saving'))).toBe('Saving…');
      expect(button('Saving')!.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(button('Saving'));
      await press('Saving');
      expect(calls()).toHaveLength(1);
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
      await o.flush();
      expect(panel()).not.toBeNull();
    });

    it('a price someone else saves meanwhile replaces the one not typed in, and Save keeps it', async () => {
      await open();
      await press('Edit');
      await type('team-price', '450');
      await show({ ...PRICED, teamPriceCents: 50000, playerPriceCents: 6000 });
      expect([field('team-price').value, field('player-price').value]).toEqual(['450', '60']);
      await press('Save');
      expect(calls()).toEqual([
        sent(
          { teamPriceCents: 45000, playerPriceCents: 6000 },
          { teamPriceCents: 40000, playerPriceCents: 6000 },
        ),
      ]);
      await show({ ...PRICED, teamPriceCents: 45000, playerPriceCents: 6000 });
      await answer(0);
      await press('Undo');
      expect(calls()[1]).toEqual(
        sent(
          { teamPriceCents: 50000, playerPriceCents: 6000 },
          { teamPriceCents: 45000, playerPriceCents: 6000 },
        ),
      );
    });

    it('a price someone else saved over the typed one: the save is refused naming the current prices, and a second Save replaces the typed one only', async () => {
      await open();
      await saveTeamPrice('450');
      await answer(0, changed({ teamPriceCents: 50000, playerPriceCents: 6000 }));
      expect(text(alert())).toBe(
        'The prices could not be saved. Someone else changed the prices while you were editing. Team price: $500.00. Player price: $60.00. Save again to replace them.',
      );
      expect(document.activeElement).toBe(alert());
      expect(field('team-price').value).toBe('450');
      await press('Save');
      expect(calls()[1]).toEqual(
        sent(
          { teamPriceCents: 45000, playerPriceCents: 6000 },
          { teamPriceCents: 50000, playerPriceCents: 6000 },
        ),
      );
    });

    it('a price the organizer cleared stays cleared when someone else changes it', async () => {
      await open({ ...PRICED, playerPriceCents: 6000 });
      await press('Edit');
      await type('player-price', '');
      await show({ ...PRICED, playerPriceCents: 7000 });
      expect(field('player-price').value).toBe('');
      await press('Save');
      expect(calls()).toEqual([
        sent(
          { teamPriceCents: 40000, playerPriceCents: 0 },
          { teamPriceCents: 40000, playerPriceCents: 6000 },
        ),
      ]);
    });

    it('a server refusal shows under its field, focused, and goes once the price changes', async () => {
      await open();
      await saveTeamPrice('9');
      const message = 'Use $0 for no team price, or at least $12.50.';
      await answer(0, new ConvexError({ field: 'teamPrice', code: 'priceBelowMinimum', message }));
      expect(error('team-price')).toBe(message);
      expect(document.activeElement).toBe(field('team-price'));
      await type('team-price', '13');
      expect(error('team-price')).toBeNull();
    });

    it.each([
      ['a registration', locked(), PRICES_LOCKED_MESSAGE],
      ['the settings', new ConvexError({ code: 'fee_settings_invalid' }), UNAVAILABLE],
      ['a failure', new Error('network'), 'Check your connection and try again.'],
    ])(
      '%s that stops the save shows a focused alert and keeps the typed price',
      async (_, failure, why) => {
        await open();
        await saveTeamPrice('450');
        await answer(0, failure);
        expect(text(alert())).toBe(`The prices could not be saved. ${why}`);
        expect(alert()!.getAttribute('role')).toBe('alert');
        expect(document.activeElement).toBe(alert());
        expect(field('team-price').value).toBe('450');
      },
    );

    it('a season that locks while the form is open: the form keeps its refusal, and Cancel focuses the card heading', async () => {
      await open();
      await press('Edit');
      await show({ ...PRICED, pricesLocked: true });
      expect(field('team-price').value).toBe('400');
      await press('Save');
      await answer(0, locked());
      expect(text(alert())).toBe(`The prices could not be saved. ${PRICES_LOCKED_MESSAGE}`);
      await press('Cancel');
      expect(note()).toBe('Prices are locked because a team or player has registered.');
      expect(document.activeElement).toBe(card.querySelector('#prices-heading'));
    });

    it('offline: Save looks disabled, a press sends nothing, and the typed price stays', async () => {
      await open();
      await press('Edit');
      await type('team-price', '450');
      setBrowserOnline(false);
      await o.flush();
      expect(button('Save')!.getAttribute('aria-disabled')).toBe('true');
      await press('Save');
      expect(text(alert())).toBe(
        "You're offline. Nothing was sent. Your prices are still here. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(alert());
      expect(field('team-price').value).toBe('450');
      expect(calls()).toEqual([]);
    });
  });

  describe('Undo', () => {
    it('answered while another panel is open, says so on the page, which cannot take focus', async () => {
      await saved();
      await press('Undo');
      const limits = [...o.page.querySelectorAll('button')];
      limits.find((each) => text(each) === 'Edit maximum teams')!.click();
      await o.flush();
      const limit = document.querySelector('#limit-form input');
      expect(document.activeElement).toBe(limit);
      await answer(1);
      expect(text(alert())).toContain('Prices restored.');
      expect(o.page.closest('[inert]')).not.toBeNull();
    });

    it('a save shows a focused status with the prices and Undo, and Undo sends the previous ones', async () => {
      await saved();
      expect(alert()!.getAttribute('role')).toBe('status');
      expect(text(alert())).toBe(
        'Prices saved. Team price: $450.00. Player price: None. Undo saving the prices',
      );
      expect(document.activeElement).toBe(alert());
      expect(prices()[0]).toEqual(['Team price', '$450.00']);

      await press('Undo');
      expect(calls()[1]).toEqual(
        sent(
          { teamPriceCents: 40000, playerPriceCents: 0 },
          { teamPriceCents: 45000, playerPriceCents: 0 },
        ),
      );
      expectPendingSpinner(button('Undoing'));
      await show(PRICED);
      await answer(1);
      expect(text(alert())).toBe('Prices restored. They are back to what they were.');
      expect(document.activeElement).toBe(alert());
      expect(prices()[0]).toEqual(['Team price', '$400.00']);
    });

    it('a team that registered since: a focused alert says why, and the saved prices stay', async () => {
      await saved();
      await show({ ...PRICED, teamPriceCents: 45000, pricesLocked: true });
      await press('Undo');
      await answer(1, locked());
      expect(alert()!.getAttribute('role')).toBe('alert');
      expect(text(alert())).toBe(
        "Prices not restored. Prices can't change after a team or player has registered.",
      );
      expect(document.activeElement).toBe(alert());
      expect(prices()[0]).toEqual(['Team price', '$450.00']);
      expect(button('Undo')).toBeUndefined();
    });

    it('a price another organizer changed since: a focused alert says so, and their price stays', async () => {
      await saved();
      await press('Undo');
      await show({ ...PRICED, teamPriceCents: 50000 });
      await answer(1, changed({ teamPriceCents: 50000, playerPriceCents: 0 }));
      expect(text(alert())).toBe('Prices not restored. Someone else has changed the prices since.');
      expect(document.activeElement).toBe(alert());
      expect(prices()[0]).toEqual(['Team price', '$500.00']);
      expect(button('Undo')).toBeUndefined();
    });

    it('previous prices the server no longer takes: the alert gives the field’s message', async () => {
      await saved();
      const message = 'Use $0 for no team price, or at least $500.50.';
      await press('Undo');
      await answer(1, new ConvexError({ field: 'teamPrice', code: 'priceBelowMinimum', message }));
      expect(text(alert())).toBe(`Prices not restored. ${message}`);
      expect(document.activeElement).toBe(alert());
    });

    it('a failure and a lost connection keep Undo for another try', async () => {
      await saved();
      await press('Undo');
      await answer(1, new Error('network'));
      expect(text(alert())).toBe(
        'Prices not restored. Check your connection and try again. Undo saving the prices',
      );
      setBrowserOnline(false);
      await o.flush();
      await press('Undo');
      expect(calls()).toHaveLength(2);
      expect(text(alert())).toContain("You're offline. Nothing was sent.");
      setBrowserOnline(true);
      await o.flush();
      await press('Undo');
      expect(calls()).toHaveLength(3);
    });

    it('is not offered once someone else has changed the prices', async () => {
      await saved();
      await show({ ...PRICED, teamPriceCents: 50000 });
      expect(button('Undo')).toBeUndefined();
    });

    it('goes with its status when Edit opens again', async () => {
      await saved();
      await press('Edit');
      expect(alert()).toBeNull();
    });
  });
});
