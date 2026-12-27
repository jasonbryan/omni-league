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
import { describeOfflineTab, loadingStatus, setBrowserOnline } from './testing/offline-tab';
import {
  ACTIVE,
  CONFIGURED,
  DETAILS_DUE,
  NOT_CONNECTED,
  openLoadingPayments,
  openPayments,
  PAYMENTS,
  PAYMENTS_ROUTES,
  PAYMENTS_URL,
  RESTRICTED,
  REVIEWING,
  STATUS,
  type Account,
} from './testing/payments-harness';

const START = 'stripeConnect:startOnboarding';
const CHECK = 'stripeConnect:checkStatus';
const ORGANIZATION = { organizationId: COASTAL.organizationId };

const EMPTY = 'Connect a Stripe account so players can pay your organization.';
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
      ]);
    });

    it('shows a skeleton and says so while the answers load', async () => {
      o = await openLoadingPayments();
      expect(text(status())).toBe('Loading the Stripe account.');
      expect(main().querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
      await o.answer(ACTIVE);
      expect(main().querySelector('[data-slot="skeleton"]')).toBeNull();
    });

    it.each([
      { state: 'not connected', account: NOT_CONNECTED, line: EMPTY, action: 'Connect Stripe' },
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
