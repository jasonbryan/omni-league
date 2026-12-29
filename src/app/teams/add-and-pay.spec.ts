import { ConvexError } from 'convex/values';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { text } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { expectPendingSpinner } from '../ui/testing/spinner';
import {
  answerOf,
  DUE,
  MANAGED_TEAM,
  minors,
  NEW_ENTRY,
  openLoadingPlayerPrice,
  openMinorPanel,
  openPlayerPrice,
  OWN_ENTRY,
  PAID,
  PLAYER_PAYMENTS,
  PLAYER_TEAM,
  TEAM_PAYING,
  TOURNAMENT_TEAM,
  type PlayerPayments,
} from './testing/player-price-harness';

const ADD = 'rosterEntries:addMinor';
const START = 'payments:start';
const CHECKOUT = 'https://checkout.example.test/cs_1';
const NEW_MINOR = 're_maya' as typeof OWN_ENTRY;
const REFUSED =
  "Gulf Coast Sport & Social isn't taking payments right now, so minors can't be added.";
const WAIT = "Your team's payment is in progress. Pay once it's done.";

describe('adding a minor in a season with a player price', () => {
  let o: Awaited<ReturnType<typeof openLoadingPlayerPrice>>;

  const panel = () => document.querySelector<HTMLElement>('#add-minor-form')!;
  const pageStatus = () => o.page.querySelector<HTMLElement>('app-admin-alert [role="status"]');
  const addButton = () =>
    [...o.page.querySelectorAll('button')].find((button) => text(button) === 'Add a minor');
  const nameField = () => panel().querySelector<HTMLInputElement>('#minor-name')!;
  const submitButton = () => panel().querySelector<HTMLButtonElement>('button[type="submit"]');
  const label = () => text(submitButton());
  const progress = () => text(panel().querySelector('form > p[role="status"]'));
  const note = () => {
    const id = submitButton()!.getAttribute('aria-describedby');
    return id === null ? null : text(document.getElementById(id));
  };
  const notice = () => panel().querySelector<HTMLElement>('[data-slot="alert"]');
  const calls = () => o.convex.calls.map(({ name, args }) => [name, args]);
  const priceAlert = () =>
    o.page.querySelector<HTMLElement>('[data-testid="player-price"] [role="alert"]');

  const open = async (more: Partial<PlayerPayments> = {}, team?: object) => {
    o = await openPlayerPrice(answerOf([PAID], more), { team });
    await openMinorPanel(o);
  };
  const openLoading = async (team?: object) => {
    o = await openLoadingPlayerPrice('', team);
    await openMinorPanel(o);
  };
  const type = async (name: string) => {
    nameField().value = name;
    nameField().dispatchEvent(new Event('input'));
    await o.flush();
  };
  const press = async (name = 'Maya Ray') => {
    await type(name);
    submitButton()!.focus();
    submitButton()!.click();
    await o.flush();
  };
  /** The payments answer with the new entry before the mutation returns. */
  const adds = async (
    entry = { ...minors(DUE), rosterEntryId: NEW_MINOR, minorName: 'Maya Ray' },
  ) => {
    await o.answer(answerOf([PAID, entry]));
    o.convex.calls[0].resolve({ rosterEntryId: NEW_MINOR, minorName: 'Maya Ray' });
    await o.flush();
  };

  afterEach(() => vi.restoreAllMocks());

  it('one press adds the minor, then opens their Checkout and keeps the team page in history', async () => {
    await open();
    expect(label()).toBe('Add and pay $60.00');
    expect(note()).toBeNull();
    await press();
    expect(calls()).toEqual([[ADD, { teamId: 'team_sharks', minorName: 'Maya Ray' }]]);
    expect(label()).toBe('Adding minor…');
    expect(progress()).toBe('Adding the minor.');
    expect(submitButton()!.getAttribute('aria-disabled')).toBe('true');

    await adds();
    expect(calls().slice(1)).toEqual([[START, { kind: 'player', rosterEntryId: NEW_MINOR }]]);
    expect(nameField().value).toBe('');
    expect(label()).toBe('Opening checkout…');
    expect(progress()).toBe('Opening checkout.');
    expectPendingSpinner(submitButton());
    submitButton()!.click();
    await o.flush();

    o.convex.calls[1].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.opened).toEqual([CHECKOUT]);
    expect(o.convex.calls).toHaveLength(2);
    expect(label()).toBe('Opening checkout…');
  });

  it('a tournament’s player price is paid the same way', async () => {
    await open({}, TOURNAMENT_TEAM);
    expect(label()).toBe('Add and pay $60.00');
    await press();
    await adds();
    expect(calls().slice(1)).toEqual([[START, { kind: 'player', rosterEntryId: NEW_MINOR }]]);
  });

  it('back from Checkout in the browser’s own copy of the page, the panel closes and the page says who was added', async () => {
    await open();
    await press();
    await adds();
    o.convex.calls[1].resolve({ url: CHECKOUT });
    await o.flush();
    const shown = (persisted: boolean) =>
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    shown(false);
    await o.flush();
    expect(label()).toBe('Opening checkout…');
    shown(true);
    await o.flush();
    expect(panel()).toBeNull();
    expect(text(pageStatus())).toBe('Maya Ray was added to Sand Sharks.');
  });

  it('a shown fee is in the amount and named under it', async () => {
    await open({ newEntry: { ...NEW_ENTRY, amountCents: 6_300, platformFeeCents: 300 } });
    expect(label()).toBe('Add and pay $63.00');
    expect(note()).toBe('Includes a $3.00 platform fee.');
  });

  it('when Checkout does not open, the minor’s own price says so, with focus and Pay', async () => {
    await open();
    await press();
    await adds();
    o.convex.calls[1].reject(new Error('Server Error'));
    await o.flush();
    expect(text(priceAlert())).toBe(
      "Checkout didn't open. Maya Ray is on the team. Press Pay to try again.",
    );
    expect(document.activeElement).toBe(priceAlert());
    expect(priceAlert()!.closest('app-checkout-panel')!.querySelector('button')).not.toBeNull();
    expect(panel()).toBeNull();
    expect(text(pageStatus())).toBe('Maya Ray was added to Sand Sharks.');
    expect(TestBed.inject(Router).url).toBe('/app/teams/team_sharks');
  });

  it('when the team started to pay meanwhile, the minor’s price says to wait, with no alert', async () => {
    await open();
    await press();
    await adds({ ...minors(TEAM_PAYING), rosterEntryId: NEW_MINOR, minorName: 'Maya Ray' });
    o.convex.calls[1].reject(new ConvexError({ code: 'payment_in_progress' }));
    await o.flush();
    expect(priceAlert()).toBeNull();
    expect(text(o.page.querySelector('[data-testid="player-price"]'))).toContain(WAIT);
    expect(text(pageStatus())).toBe('Maya Ray was added to Sand Sharks.');
    expect(document.activeElement).toBe(pageStatus());
  });

  it('a minor who takes the last place still gets their Checkout', async () => {
    await open({}, { ...PLAYER_TEAM, maxRosterSize: 4 });
    await press();
    o.subscription('teams:getForMember')!.emit({
      ...PLAYER_TEAM,
      maxRosterSize: 4,
      rosterCount: 4,
    });
    await adds();
    expect(label()).toBe('Opening checkout…');
    o.convex.calls[1].reject(new Error('Server Error'));
    await o.flush();
    expect(o.page.querySelector('[data-testid="team-full"]')).not.toBeNull();
    expect(text(priceAlert())).toContain('Maya Ray is on the team.');
    expect(document.activeElement).toBe(priceAlert());
  });

  it('opens nothing for someone who left the page', async () => {
    await open();
    await press();
    await adds();
    o.harness.fixture.destroy();
    o.convex.calls[1].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.opened).toEqual([]);
  });

  it('the same minor sent again is refused under the field, with no Checkout', async () => {
    await open();
    await press();
    o.convex.calls[0].reject(
      new ConvexError({
        field: 'minorName',
        code: 'minorInSeason',
        minorName: 'Maya Ray',
        teamName: 'Sand Sharks',
      }),
    );
    await o.flush();
    expect(text(panel().querySelector('#minor-name-error'))).toBe(
      'Maya Ray is already on Sand Sharks in this season.',
    );
    expect(label()).toBe('Add and pay $60.00');
    expect(o.convex.calls).toHaveLength(1);
  });

  it('while the prices load, a skeleton stands for the button and the form adds nobody', async () => {
    await openLoading();
    expect(submitButton()).toBeNull();
    expect(panel().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(progress()).toBe('Loading the player price.');
    await type('Maya Ray');
    panel()
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await o.flush();
    expect(o.convex.calls).toEqual([]);
    await o.answer(answerOf([PAID]));
    expect(nameField().value).toBe('Maya Ray');
    expect(label()).toBe('Add and pay $60.00');
  });

  it('when the prices fail to load, says so with Try again and adds nobody', async () => {
    await openLoading();
    o.subscription(PLAYER_PAYMENTS)!.fail(new Error('Server Error'));
    await o.flush();
    expect(text(notice())).toBe("Payment details didn't load.");
    expect(text(panel().querySelector('a'))).toBe('Try again');
    expect(panel().querySelector('a')!.getAttribute('href')).toBe('/app/teams/team_sharks');
    expect(panel().querySelector('form')).toBeNull();
  });

  it('offline before the prices load, the button is there and a press says why it sends nothing', async () => {
    await openLoading();
    setBrowserOnline(false);
    await o.flush();
    expect(submitButton()!.getAttribute('aria-disabled')).toBe('true');
    await press();
    expect(text(panel().querySelector('[role="alert"]'))).toContain('The name is still here.');
    expect(o.convex.calls).toEqual([]);
    setBrowserOnline(true);
  });

  it('while the team’s own payment is in progress, the press adds and pays nothing', async () => {
    await open({ newEntry: { ...NEW_ENTRY, teamPaymentInProgress: true } });
    expect(label()).toBe('Add minor');
    expect(note()).toBe(WAIT);
    await press();
    await adds();
    expect(calls().map(([name]) => name)).toEqual([ADD]);
    expect(panel()).toBeNull();
    expect(text(pageStatus())).toBe('Maya Ray was added to Sand Sharks.');
    expect(document.activeElement).toBe(addButton());
  });

  describe('while the organization takes no payments', () => {
    it('says so in place of the form', async () => {
      await open({ availability: 'unavailable' });
      expect(text(notice())).toBe(REFUSED);
      expect(notice()!.getAttribute('role')).toBe('status');
      expect(panel().querySelector('form')).toBeNull();
    });

    it('a place that is already paid for can still be taken', async () => {
      await open({
        availability: 'unavailable',
        newEntry: { ...NEW_ENTRY, priceCents: 3_000, freePrepaidSlots: 1 },
      });
      expect(label()).toBe('Add minor');
      expect(note()).toBe(
        'Your team has a place ready. Pay the $30.00 player price here once Gulf Coast Sport & Social takes payments.',
      );
      await press();
      await adds();
      expect(calls().map(([name]) => name)).toEqual([ADD]);
    });

    it('refused before the page says that the paid place is gone: a focused alert, then the notice', async () => {
      const newEntry = { ...NEW_ENTRY, freePrepaidSlots: 1 };
      const alert = () => panel().querySelector<HTMLElement>('form [role="alert"]');
      await open({ availability: 'unavailable', newEntry });
      await press();
      o.convex.calls[0].reject(
        new ConvexError({
          code: 'payments_unavailable',
          organizationName: 'Gulf Coast Sport & Social',
        }),
      );
      await o.flush();
      expect(text(alert())).toBe(
        'The minor could not be added. Check your connection and try again.',
      );
      expect(document.activeElement).toBe(alert());
      expect(nameField().value).toBe('Maya Ray');

      submitButton()!.focus();
      submitButton()!.click();
      await o.flush();
      expect(alert()).toBeNull();
      expect(calls()).toHaveLength(2);
      o.convex.calls[1].reject(
        new ConvexError({
          code: 'payments_unavailable',
          organizationName: 'Gulf Coast Sport & Social',
        }),
      );
      await o.flush();
      expect(document.activeElement).toBe(alert());

      await o.answer(answerOf([PAID], { availability: 'unavailable' }));
      expect(panel().querySelector('form')).toBeNull();
      expect(text(notice())).toBe(REFUSED);
      expect(document.activeElement).toBe(notice());
      await o.answer(answerOf([PAID]));
      expect(nameField().value).toBe('Maya Ray');
      expect(alert()).toBeNull();
    });

    it('a refusal after the page loaded shows the notice, whose alert takes focus, until payments open', async () => {
      await open();
      await press();
      o.convex.calls[0].reject(
        new ConvexError({
          code: 'payments_unavailable',
          organizationName: 'Gulf Coast Sport & Social',
        }),
      );
      await o.flush();
      expect(text(notice())).toBe(REFUSED);
      expect(notice()!.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(notice());
      expect(panel().querySelector('form')).toBeNull();

      await o.answer(answerOf([PAID], { availability: 'unavailable' }));
      expect(text(notice())).toBe(REFUSED);
      expect(document.activeElement).toBe(notice());
      await o.answer(answerOf([PAID]));
      expect(label()).toBe('Add and pay $60.00');
      expect(nameField().value).toBe('Maya Ray');
    });
  });

  it.each([
    { name: 'where payments are not configured', priced: true },
    { name: 'with no player price', priced: false },
  ])('$name, the press adds and nothing is paid', async ({ priced }) => {
    if (priced) await open({ availability: 'not_configured' });
    else await openLoading({ ...PLAYER_TEAM, hasPlayerPrice: undefined });
    expect(label()).toBe('Add minor');
    expect(note()).toBeNull();
    await press();
    expect(label()).toBe('Adding…');
    o.convex.calls[0].resolve({ rosterEntryId: NEW_MINOR, minorName: 'Maya Ray' });
    await o.flush();
    expect(calls().map(([name]) => name)).toEqual([ADD]);
  });

  it('is not offered to an organizer with no entry on the team', async () => {
    o = await openPlayerPrice(answerOf([]), { team: MANAGED_TEAM });
    expect(addButton()).toBeUndefined();
    expect(panel()).toBeNull();
  });
});

describe('adding a minor while billed additions are paused', () => {
  it.each([
    { playsIn: 'season', team: PLAYER_TEAM, code: 'platform_bill_past_due' },
    { playsIn: 'tournament', team: TOURNAMENT_TEAM, code: 'platform_bill_past_due' },
    { playsIn: 'season', team: PLAYER_TEAM, code: 'stripe_disconnected' },
    { playsIn: 'tournament', team: TOURNAMENT_TEAM, code: 'stripe_disconnected' },
    { playsIn: 'season', team: PLAYER_TEAM, code: 'billed_fee_cap' },
    { playsIn: 'tournament', team: TOURNAMENT_TEAM, code: 'billed_fee_cap' },
  ])(
    '$code: a refused $playsIn says who to ask, in a focused alert, and keeps the name',
    async ({ playsIn, team, code }) => {
      const o = await openLoadingPlayerPrice('', { ...team, hasPlayerPrice: undefined });
      await openMinorPanel(o);
      const panel = () => document.querySelector<HTMLElement>('#add-minor-form')!;
      const alert = () => panel().querySelector<HTMLElement>('form [role="alert"]');
      const nameField = () => panel().querySelector<HTMLInputElement>('#minor-name')!;
      const press = async () => {
        panel().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await o.flush();
      };
      nameField().value = 'Maya Ray';
      nameField().dispatchEvent(new Event('input'));
      await press();
      o.convex.calls[0].reject(new ConvexError({ code }));
      await o.flush();
      expect(text(alert())).toBe(`Joining this ${playsIn} is paused. Ask the organizer.`);
      expect(document.activeElement).toBe(alert());
      expect(nameField().value).toBe('Maya Ray');

      await press();
      expect(alert()).toBeNull();
      o.convex.calls[1].resolve({ rosterEntryId: NEW_MINOR, minorName: 'Maya Ray' });
      await o.flush();
      expect(text(o.page.querySelector('app-admin-alert [role="status"]'))).toContain(
        'Maya Ray was added to',
      );
    },
  );
});
