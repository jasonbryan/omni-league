import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MockInstance } from 'vitest';
import { AuthService, SESSION_CHECK_LIMIT_MS } from '../core/auth/auth.service';
import { redirectSignedIn } from '../core/auth/guards';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { CONVEX_CLIENT } from '../core/data/convex';
import { SUPPORT_CONTACT } from '../verify-email/support-contact';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { buttonVariants } from '../ui/button/hlm-button';
import { expectAlertClasses, expectAlertSlots } from '../ui/testing/alert';
import { expectBareCard } from '../ui/testing/card';
import { fieldShape, formShapes, inputShape, shapeOf } from '../ui/testing/form-shapes';
import { MESSAGES, SignInPage } from './sign-in-page';
import { dispatchClick } from '../core/testing/dispatch-event';
import { expectPendingSpinner } from '../ui/testing/spinner';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const EMAIL = 'maya.okafor@example.com';
const PASSWORD = 'sandbar sunset spike 2026';

type NavigateSpy = MockInstance<Router['navigateByUrl']>;

const ROUTES: Routes = [
  { path: 'sign-in', component: SignInPage, canActivate: [redirectSignedIn] },
  { path: 'sign-up', component: Elsewhere },
  { path: 'forgot-password', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'app/account', component: Elsewhere },
  { path: 'leagues/x/register', component: Elsewhere },
  { path: '', component: Elsewhere },
];

describe('SignInPage', () => {
  let client: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let fetches: { url: string; init: RequestInit | undefined }[];

  async function open(url = '/sign-in', state?: Record<string, unknown>) {
    client = new FakeAuthClient();
    client.storedCookie = '';
    convex = new FakeConvexClient();
    fetches = [];
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: convex },
        { provide: AUTH_BASE_URL, useValue: 'https://example.convex.site' },
        { provide: SUPPORT_CONTACT, useValue: 'support@example.com' },
        {
          provide: AUTH_FETCH,
          useValue: (input: string, init?: RequestInit) => {
            fetches.push({ url: input, init });
            return Promise.resolve(new Response('{"status":true}'));
          },
        },
        provideRouter(ROUTES),
      ],
    });
    harness = await RouterTestingHarness.create();
    if (state) {
      await TestBed.inject(Router).navigateByUrl(url, { state });
      harness.detectChanges();
      await harness.fixture.whenStable();
    } else {
      await harness.navigateByUrl(url);
    }
    client.emitSession(null);
    page = harness.routeNativeElement!;
  }

  /** The stored token stays after a 503, so the page shows its form with the session still confirmable. */
  async function openRefused(from: string) {
    client = new FakeAuthClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
        provideRouter(ROUTES),
      ],
    });
    const auth = TestBed.inject(AuthService);
    await expect(auth.isSignedIn()).resolves.toBe(true);
    client.emitError({ status: 503, statusText: 'Service Unavailable' });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(from);
    page = harness.routeNativeElement!;
    expect(url().startsWith('/sign-in')).toBe(true);
    expect(input('email')).not.toBeNull();
    return { auth, navigate: vi.spyOn(TestBed.inject(Router), 'navigateByUrl') };
  }

  async function settle() {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  }

  function confirmByCheck() {
    client.emitChecking();
    client.emitSession({ id: 's1' });
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const submitButton = () => page.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const showButton = () =>
    page.querySelector<HTMLButtonElement>('button[aria-controls="password"]')!;
  const error = (id: string) => page.querySelector(`#${id}-error`)?.textContent?.trim() ?? null;
  const alert = () => page.querySelector<HTMLElement>('#form-error');
  const alertTitle = () =>
    alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim() ?? null;
  const alertDescription = () =>
    alert()?.querySelector('[data-slot="alert-description"]')?.textContent?.trim() ?? null;
  const url = () => TestBed.inject(Router).url;
  const createAccount = () => page.querySelector<HTMLAnchorElement>('main form ~ p a');

  async function type(id: string, value: string) {
    const element = input(id);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
  }

  async function fill({ email = EMAIL, password = PASSWORD } = {}) {
    await type('email', email);
    await type('password', password);
  }

  async function submit() {
    submitButton().click();
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  }

  it('draws its form in a bare helm card', async () => {
    await open();
    const cards = page.querySelectorAll('[data-slot="card"]');
    expect(cards).toHaveLength(1);
    expectBareCard(cards[0], 'mx-auto w-full max-w-md overflow-hidden');
  });

  it('renders in the public layout: top bar and footer, no sidebar', async () => {
    await open();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expect(page.querySelectorAll('header')).toHaveLength(1);
    expect(page.querySelectorAll('footer')).toHaveLength(1);
    expect(page.querySelector('main#main')).not.toBeNull();
    expect(page.querySelector('button[aria-label="Open navigation"]')).toBeNull();
  });

  it('carries the directive that keeps a mouse press from losing the click', async () => {
    await open();
    expect(submitButton().hasAttribute('appMousePressKeepsFocus')).toBe(true);
  });

  describe('fields (mockup "Sign-in field attributes")', () => {
    beforeEach(() => open());

    it('has the heading, the intro, and no verification, Google, or policy UI, nor a reset link before the sending status answers', () => {
      expect(page.querySelector('h1')?.textContent?.trim()).toBe('Sign in');
      expect(page.querySelector('h1')?.id).toBe('sign-in-heading');
      expect(page.querySelector('main form')?.getAttribute('aria-labelledby')).toBe(
        'sign-in-heading',
      );
      expect(page.querySelector('main form')?.hasAttribute('novalidate')).toBe(true);
      expect(page.querySelector('main h1 + p')?.textContent?.trim()).toBe(
        'Pick up where you left off: register for a season, manage your team, or run your organization.',
      );
      for (const absent of [
        'Forgot password',
        'verify',
        'Google',
        'at least 15',
        'All fields are required',
      ]) {
        expect(page.textContent).not.toContain(absent);
      }
    });

    it('labels each field and sets its type and autocomplete', () => {
      const expectations: [string, string, string, Record<string, string | null>][] = [
        [
          'email',
          'Email',
          'email',
          { autocomplete: 'email', spellcheck: 'false', autocapitalize: 'none' },
        ],
        [
          'password',
          'Password',
          'password',
          { autocomplete: 'current-password', spellcheck: 'false', autocapitalize: 'none' },
        ],
      ];
      for (const [id, label, typeName, attributes] of expectations) {
        const element = input(id);
        expect(page.querySelector(`label[for="${id}"]`)?.textContent?.trim()).toBe(label);
        expect(element.type).toBe(typeName);
        expect(element.required).toBe(true);
        expect(element.hasAttribute('aria-invalid')).toBe(false);
        expect(element.hasAttribute('aria-describedby')).toBe(false);
        for (const [name, value] of Object.entries(attributes)) {
          expect(element.getAttribute(name), `${id} ${name}`).toBe(value);
        }
      }
      expect(input('password').hasAttribute('maxlength')).toBe(false);
    });

    it("draws the buttons with the mockup's unmerged class strings", () => {
      const classes = (element: Element) => [...element.classList].sort();
      const expected = (value: string) => value.split(' ').sort();
      expect(classes(showButton())).toEqual(
        expected(buttonVariants({ variant: 'outline', size: 'md' })),
      );
      expect(classes(submitButton())).toEqual(
        expected(`${buttonVariants({ size: 'md' })} mt-6 w-full`),
      );
      expect(submitButton().textContent?.trim()).toBe('Sign in');
    });

    it('Show password reveals the password, says so politely, and Hide covers it again', async () => {
      const button = showButton();
      expect(button.textContent?.replace(/\s+/g, ' ').trim()).toBe('Show password');
      button.click();
      await harness.fixture.whenStable();
      expect(input('password').type).toBe('text');
      expect(button.textContent?.replace(/\s+/g, ' ').trim()).toBe('Hide password');
      const status = input('password')
        .closest('[data-slot="field"]')
        ?.querySelector('[role="status"]');
      expect(status?.textContent?.trim()).toBe('Your password is shown.');
      button.click();
      await harness.fixture.whenStable();
      expect(input('password').type).toBe('password');
    });
  });

  describe('the link to sign-up', () => {
    it('keeps a valid returnTo', async () => {
      await open('/sign-in?returnTo=%2Fleagues%2Fx%2Fregister');
      expect(page.querySelector('main form ~ p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'New to Omni League? Create an account',
      );
      expect(createAccount()?.getAttribute('href')).toBe(
        '/sign-up?returnTo=%2Fleagues%2Fx%2Fregister',
      );
    });

    it.each([
      ['/sign-in', '/sign-up?returnTo=%2Fapp'],
      ['/sign-in?returnTo=%2F%2Fevil.example%2Fx', '/sign-up?returnTo=%2Fapp'],
      ['/sign-in?returnTo=https%3A%2F%2Fevil.example', '/sign-up?returnTo=%2Fapp'],
    ])('from %s goes to %s: an unsafe returnTo is dropped', async (from, href) => {
      await open(from);
      expect(createAccount()?.getAttribute('href')).toBe(href);
    });

    it('replaces the history entry, so Back returns to the page before the flow', async () => {
      await open('/leagues/x/register');
      await harness.navigateByUrl('/sign-in?returnTo=%2Fapp');
      page = harness.routeNativeElement!;
      TestBed.inject(Router).initialNavigation();
      dispatchClick(createAccount()!);
      await harness.fixture.whenStable();
      expect(url()).toBe('/sign-up?returnTo=%2Fapp');
      TestBed.inject(Location).back();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(url()).toBe('/leagues/x/register');
    });
  });

  describe('client-side errors', () => {
    beforeEach(() => open());

    it('submitted empty: both errors, aria-invalid and aria-describedby, focus on Email, nothing sent', async () => {
      await submit();
      expect(error('email')).toBe(MESSAGES.emailEmpty);
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
      for (const id of ['email', 'password']) {
        expect(input(id).getAttribute('aria-invalid'), id).toBe('true');
        expect(input(id).getAttribute('aria-describedby'), id).toBe(`${id}-error`);
        expect(page.querySelector(`#${id}-error`)?.getAttribute('role')).toBe('alert');
      }
      expect(document.activeElement).toBe(input('email'));
      expect(client.signIns).toEqual([]);
    });

    it('a malformed email gets the rule, and focus', async () => {
      await fill({ email: 'maya.okafor.example.com' });
      await submit();
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      expect(error('password')).toBeNull();
      expect(document.activeElement).toBe(input('email'));
      expect(client.signIns).toEqual([]);
    });

    it('a short password is not a client-side error: there is no length check on sign-in', async () => {
      await fill({ password: 'short' });
      await submit();
      expect(error('password')).toBeNull();
      expect(client.signIns).toEqual([{ email: EMAIL, password: 'short' }]);
    });

    it('with only the password empty, focus goes to Password', async () => {
      await fill({ password: '' });
      await submit();
      expect(error('email')).toBeNull();
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
      expect(document.activeElement).toBe(input('password'));
    });

    it('an error clears once its field is valid, and is not shown again while typing', async () => {
      await submit();
      await type('email', EMAIL);
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
      await type('email', '');
      expect(error('email')).toBeNull();
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
    });
  });

  describe('checking a field when the user leaves it', () => {
    beforeEach(() => open());

    async function leave(id: string) {
      input(id).dispatchEvent(new Event('blur'));
      await harness.fixture.whenStable();
    }

    it('shows the error with aria-invalid and aria-describedby once a changed field is left', async () => {
      await type('email', 'maya.okafor.example.com');
      await leave('email');
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      expect(input('email').getAttribute('aria-invalid')).toBe('true');
      expect(input('email').getAttribute('aria-describedby')).toBe('email-error');

      await type('password', 'x');
      await type('password', '');
      await leave('password');
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
      expect(input('password').getAttribute('aria-describedby')).toBe('password-error');
    });

    it('shows nothing while the user types an invalid partial value', async () => {
      await type('email', 'maya');
      expect(error('email')).toBeNull();
      expect(input('email').hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows nothing when focus passes through a field that was never changed; a submit still shows it', async () => {
      await leave('email');
      await leave('password');
      expect(error('email')).toBeNull();
      expect(error('password')).toBeNull();
      await submit();
      expect(error('email')).toBe(MESSAGES.emailEmpty);
      expect(error('password')).toBe(MESSAGES.passwordEmpty);
    });

    it('clears the error on the keystroke that makes the value valid', async () => {
      await type('email', 'maya');
      await leave('email');
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      await type('email', EMAIL);
      expect(error('email')).toBeNull();
    });
  });

  describe('submitting', () => {
    it('sends the trimmed email and the password, and goes to /app with no returnTo', async () => {
      await open();
      await fill({ email: ` ${EMAIL} ` });
      await submit();
      expect(client.signIns).toEqual([{ email: EMAIL, password: PASSWORD }]);
      expect(url()).toBe('/app');
    });

    it('replaces /sign-in in the history, so Back skips the finished form', async () => {
      await open('/sign-in?returnTo=%2Fleagues%2Fx%2Fregister');
      await fill();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      await submit();
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/leagues/x/register', {
        replaceUrl: true,
      });
    });

    it.each([
      ['/sign-in?returnTo=%2Fapp', '/app'],
      ['/sign-in?returnTo=%2F', '/app'],
      ['/sign-in?returnTo=%2F%3Fx%3D1', '/app'],
      ['/sign-in?returnTo=%2Fleagues%2Fx%2Fregister', '/leagues/x/register'],
      ['/sign-in?returnTo=%2F%2Fevil.example%2Fx', '/app'],
      ['/sign-in?returnTo=%2F%5Cevil.example', '/app'],
      ['/sign-in?returnTo=https%3A%2F%2Fevil.example', '/app'],
      ['/sign-in?returnTo=%2F..%2F%2Fevil.example%2Fx', '/app'],
    ])('from %s goes to %s', async (from, to) => {
      await open(from);
      await fill();
      await submit();
      expect(url()).toBe(to);
    });

    it('shows "Signing in…", is aria-disabled, ignores a second press, and hides the password', async () => {
      await open();
      await fill();
      showButton().click();
      await harness.fixture.whenStable();
      client.holdSignIn = true;
      await submit();
      expect(input('password').type).toBe('password');
      expect(submitButton().textContent?.trim()).toBe('Signing in…');
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().disabled).toBe(false);
      expectPendingSpinner(submitButton());
      expect(page.querySelector('form > p[role="status"]')?.textContent?.trim()).toBe(
        'Signing in.',
      );
      await submit();
      expect(client.signIns).toHaveLength(1);
      client.releaseSignIn();
      await submit();
      expect(url()).toBe('/app');
    });
  });

  describe('server answers', () => {
    beforeEach(() => open());

    it('401: "Email or password is incorrect." in the form alert, which takes focus', async () => {
      await fill();
      client.nextSignInError = { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' };
      await submit();
      expect(alert()?.getAttribute('role')).toBe('alert');
      expect(alert()?.getAttribute('tabindex')).toBe('-1');
      expect(alertTitle()).toBe('Email or password is incorrect.');
      expect(alertDescription()).toBe('Check both and try again.');
      expectAlertSlots(alert());
      expectAlertClasses(alert(), 'destructive', 'mb-5');
      expect(document.activeElement).toBe(alert());
      expect(url()).toBe('/sign-in');
      for (const id of ['email', 'password']) {
        expect(input(id).hasAttribute('aria-invalid'), id).toBe(false);
        expect(error(id), id).toBeNull();
      }
    });

    it('keeps both entered values after a wrong password, and Show still reveals the password', async () => {
      await fill();
      client.nextSignInError = { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' };
      await submit();
      expect(input('email').value).toBe(EMAIL);
      expect(input('password').value).toBe(PASSWORD);
      showButton().click();
      await harness.fixture.whenStable();
      expect(input('password').type).toBe('text');
      expect(input('password').value).toBe(PASSWORD);
    });

    it('a later successful press clears the alert and goes on', async () => {
      await fill();
      client.nextSignInError = { status: 401 };
      await submit();
      expect(alert()).not.toBeNull();
      client.nextSignInError = null;
      await submit();
      expect(url()).toBe('/app');
    });

    it.each([
      [60, 'Too many attempts. Try again in 1 minute.'],
      [61, 'Too many attempts. Try again in 2 minutes.'],
      [240, 'Too many attempts. Try again in 4 minutes.'],
      [3600, 'Too many attempts. Try again in 60 minutes.'],
    ])('429 with %i seconds left: %j', async (retryAfterSeconds, title) => {
      await fill();
      client.nextSignInError = { status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds };
      await submit();
      expect(alertTitle()).toBe(title);
      expect(alertDescription()).toBe(
        'Sign-in for this email address is paused after several incorrect passwords.',
      );
      expect(document.activeElement).toBe(alert());
      expect(submitButton().getAttribute('aria-disabled')).toBeNull();
      expect(input('email').value).toBe(EMAIL);
    });

    it('429 at the hard limit: the lock text, and the values stay', async () => {
      await fill();
      client.nextSignInError = { status: 429, code: 'SIGN_IN_LOCKED' };
      await submit();
      expect(alertTitle()).toBe('Password sign-in is locked for this email address.');
      expect(alertDescription()).toBe(
        'There have been too many incorrect attempts. Contact the Omni League team to unlock it.',
      );
      expect(document.activeElement).toBe(alert());
      expect(input('password').value).toBe(PASSWORD);
    });

    describe('429 from the per-IP limit (no code)', () => {
      const LIMITED = { status: 429, message: 'Too many requests. Please try again later.' };

      it('shows the network alert, which takes focus, and keeps the form as it was', async () => {
        await fill();
        client.nextSignInError = LIMITED;
        await submit();
        expect(alertTitle()).toBe('Too many attempts. Try again in 10 seconds.');
        expect(alertDescription()).toBe('Several sign-ins came from this network in a short time.');
        expect(document.activeElement).toBe(alert());
        expect(input('email').value).toBe(EMAIL);
        expect(input('password').value).toBe(PASSWORD);
        for (const id of ['email', 'password']) {
          expect(input(id).hasAttribute('aria-invalid'), id).toBe(false);
          expect(error(id), id).toBeNull();
        }
        expect(submitButton().textContent?.trim()).toBe('Sign in');
        expect(submitButton().getAttribute('aria-disabled')).toBeNull();
        await new Promise((resolve) => setTimeout(resolve, 50));
        await harness.fixture.whenStable();
        expect(client.signIns).toHaveLength(1);
      });

      it('a new press clears the alert, shows "Signing in…", and sends one request', async () => {
        await fill();
        client.nextSignInError = LIMITED;
        await submit();
        expect(alert()).not.toBeNull();
        client.nextSignInError = null;
        client.holdSignIn = true;
        await submit();
        expect(alert()).toBeNull();
        expect(submitButton().textContent?.trim()).toBe('Signing in…');
        expect(client.signIns).toHaveLength(2);
        client.releaseSignIn();
        await submit();
        expect(client.signIns).toHaveLength(2);
        expect(url()).toBe('/app');
      });
    });

    it('400 invalid email: on the Email field, which takes focus', async () => {
      await fill();
      client.nextSignInError = { status: 400, code: 'INVALID_EMAIL' };
      await submit();
      expect(error('email')).toBe(MESSAGES.emailMalformed);
      expect(document.activeElement).toBe(input('email'));
      await type('email', 'other@example.com');
      expect(error('email')).toBeNull();
    });

    it('any other failure: the generic alert', async () => {
      await fill();
      client.signInThrows = new TypeError('Failed to fetch');
      await submit();
      expect(alertTitle()).toBe('Sign-in could not be completed.');
      expect(alertDescription()).toBe('Check your connection and try again.');
      expect(document.activeElement).toBe(alert());
    });
  });

  describe('offline', () => {
    beforeEach(() => open());
    afterEach(() => vi.restoreAllMocks());

    const goOffline = async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await harness.fixture.whenStable();
    };

    it('while offline the submit button looks disabled but stays focusable', async () => {
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      expect(submitButton().classList.contains('opacity-50')).toBe(false);
      await goOffline();
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().classList.contains('opacity-50')).toBe(true);
      expect(submitButton().hasAttribute('disabled')).toBe(false);
      expect(submitButton().textContent?.trim()).toBe('Sign in');
      submitButton().focus();
      expect(document.activeElement).toBe(submitButton());
    });

    it('pressing it shows the offline alert with focus, sends nothing, and keeps the values', async () => {
      await fill();
      await goOffline();
      await submit();
      expect(client.signIns).toEqual([]);
      const box = alert();
      expect(box?.querySelector('[data-slot="alert-title"]')?.textContent?.trim()).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(box?.querySelector('[data-slot="alert-description"]')?.textContent?.trim()).toBe(
        "Your details are still here. Try again when you're connected.",
      );
      expect(document.activeElement).toBe(box);
      expect(input('email').value).toBe(EMAIL);
      expect(input('password').value).toBe(PASSWORD);
      expect(page.querySelector('[aria-invalid="true"]')).toBeNull();
    });

    it('back online, the next press sends the form', async () => {
      await fill();
      await goOffline();
      await submit();
      vi.restoreAllMocks();
      window.dispatchEvent(new Event('online'));
      TestBed.tick();
      await harness.fixture.whenStable();
      expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
      await submit();
      expect(client.signIns).toHaveLength(1);
    });

    it('validation comes first: an empty form offline shows the field errors, not the alert', async () => {
      await goOffline();
      await submit();
      expect(error('email')).not.toBeNull();
      expect(alert()).toBeNull();
    });
  });

  describe('a stored session that a later check confirms', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['/sign-in?returnTo=%2Fapp%2Faccount', '/app/account'],
      ['/sign-in?returnTo=%2Fleagues%2Fx%2Fregister', '/leagues/x/register'],
      ['/sign-in?returnTo=%2F%2Fevil.example', '/app'],
      ['/sign-in?returnTo=https%3A%2F%2Fevil.example', '/app'],
      ['/sign-in', '/app'],
    ])('from %s, goes to %s with no press, replacing the entry', async (from, to) => {
      const { navigate } = await openRefused(from);
      confirmByCheck();
      await settle();
      expect(url()).toBe(to);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(to, { replaceUrl: true });
      expect(client.signIns).toEqual([]);
    });

    it('on field wifi, the online signal with no browser online event re-checks once and goes to returnTo', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { auth, navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
      vi.setSystemTime(Date.now() + SESSION_CHECK_LIMIT_MS);
      auth.onOnline();
      auth.onOnline();
      expect(client.refetches).toBe(1);
      client.emitSession({ id: 's1' });
      await settle();
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
    });

    it.each([
      ['a 503', { status: 503, statusText: 'Service Unavailable' }],
      ['a 401', { status: 401, statusText: 'Unauthorized' }],
    ])(
      'a re-check that answers %s keeps the page on the form, with what the user typed',
      async (_, refusal) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { auth, navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
        await fill();
        vi.setSystemTime(Date.now() + SESSION_CHECK_LIMIT_MS);
        auth.onOnline();
        expect(client.refetches).toBe(1);
        client.emitChecking();
        client.emitError(refusal);
        await settle();
        expect(auth.signedIn()).toBe(false);
        expect(url()).toBe('/sign-in?returnTo=%2Fapp%2Faccount');
        expect(navigate).not.toHaveBeenCalled();
        expect(input('email').value).toBe(EMAIL);
        expect(input('password').value).toBe(PASSWORD);
      },
    );

    it('a check that confirms while the user has typed but not submitted goes to returnTo with no press', async () => {
      const { navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
      await fill();
      confirmByCheck();
      await settle();
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
      expect(client.signIns).toEqual([]);
    });

    it("the form's own sign-in still navigates once", async () => {
      const { navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
      await fill();
      await submit();
      client.emitSession({ id: 's1' });
      await settle();
      expect(client.signIns).toHaveLength(1);
      expect(url()).toBe('/app/account');
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
    });

    it.each([
      ['succeeds', null],
      ['is refused', { status: 401 }],
    ])(
      'a check that confirms while the submit is pending navigates once, and a submit that then %s does not navigate again',
      async (_, signInError) => {
        const { navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
        await fill();
        client.holdSignIn = true;
        client.nextSignInError = signInError;
        await submit();
        expect(submitButton().textContent?.trim()).toBe('Signing in…');
        confirmByCheck();
        await settle();
        expect(url()).toBe('/app/account');
        client.releaseSignIn();
        await settle();
        expect(url()).toBe('/app/account');
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/app/account', { replaceUrl: true });
      },
    );

    it('a check that confirms while the page file loads still goes to returnTo once the page is built', async () => {
      client = new FakeAuthClient();
      let releasePage: () => void = () => undefined;
      const pageFile = new Promise<typeof SignInPage>(
        (resolve) => (releasePage = () => resolve(SignInPage)),
      );
      const loadComponent = vi.fn(() => pageFile);
      TestBed.configureTestingModule({
        providers: [
          provideFakeAuthClient(client),
          { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
          provideRouter([
            { path: 'sign-in', loadComponent, canActivate: [redirectSignedIn] },
            ...ROUTES.filter((route) => route.path !== 'sign-in'),
          ]),
        ],
      });
      const auth = TestBed.inject(AuthService);
      await expect(auth.isSignedIn()).resolves.toBe(true);
      client.emitError({ status: 503, statusText: 'Service Unavailable' });
      harness = await RouterTestingHarness.create();
      const router = TestBed.inject(Router);
      const opening = router.navigateByUrl('/sign-in?returnTo=%2Fapp%2Faccount');
      await vi.waitFor(() => expect(loadComponent).toHaveBeenCalled());
      confirmByCheck();
      releasePage();
      await opening;
      await settle();
      expect(url()).toBe('/app/account');
    });

    it.each([
      ['is cancelled', (navigate: NavigateSpy) => navigate.mockResolvedValueOnce(false)],
      [
        'fails',
        (navigate: NavigateSpy) =>
          navigate.mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module')),
      ],
    ])(
      'when the navigation a check started %s, the form still goes to returnTo on its own success',
      async (_, failNavigation) => {
        const { navigate } = await openRefused('/sign-in?returnTo=%2Fapp%2Faccount');
        failNavigation(navigate);
        confirmByCheck();
        await settle();
        expect(navigate).toHaveBeenCalledTimes(1);
        await fill();
        await submit();
        await settle();
        expect(navigate).toHaveBeenCalledTimes(2);
        expect(url()).toBe('/app/account');
      },
    );
  });

  describe('the field markup the helm directives draw', () => {
    const emailField = (error: boolean) => [
      fieldShape(error),
      shapeOf('field-label', { for: 'email' }),
      inputShape(
        'email',
        {
          type: 'email',
          autocomplete: 'email',
          ...(error ? { 'aria-describedby': 'email-error' } : {}),
        },
        error,
      ),
      ...(error ? [shapeOf('field-error', { id: 'email-error' })] : []),
    ];
    const passwordField = (error: boolean) => [
      fieldShape(error),
      shapeOf('field-label', { for: 'password' }),
      inputShape(
        'password',
        {
          type: 'password',
          autocomplete: 'current-password',
          ...(error ? { 'aria-describedby': 'password-error' } : {}),
        },
        error,
        'flex-1',
      ),
      ...(error ? [shapeOf('field-error', { id: 'password-error' })] : []),
    ];
    const form = (emailError: boolean, passwordError: boolean) => [
      shapeOf('field-group'),
      ...emailField(emailError),
      ...passwordField(passwordError),
    ];

    it('draws the same elements, class sets, and attributes when valid', async () => {
      await open();
      expect(formShapes(page)).toEqual(form(false, false));
    });

    it('marks both fields invalid and ties each error to its input after an empty submit', async () => {
      await open();
      await submit();
      expect(formShapes(page)).toEqual(form(true, true));
    });

    it('marks only the Email field when the server refuses the address', async () => {
      await open();
      await fill();
      client.nextSignInError = { status: 400, code: 'INVALID_EMAIL' };
      await submit();
      expect(formShapes(page)).toEqual(form(true, false));
    });
  });

  describe('an account whose email is not verified', () => {
    const UNVERIFIED = { status: 403, code: 'EMAIL_NOT_VERIFIED' };
    const resendButton = () =>
      [...page.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent?.trim() === 'Resend email',
      );

    it('shows "Verify your email to sign in", which takes focus, and keeps both fields', async () => {
      await open();
      await fill();
      client.nextSignInError = UNVERIFIED;
      await submit();
      expect(alertTitle()).toBe('Verify your email to sign in');
      expect(alertDescription()).toBe(
        `We sent a link to ${EMAIL} when you signed up. It can take a minute; check spam. Links work for 1 hour. Choose Resend email for a new one. Verify within 7 days of signing up, or the account is removed and you can sign up again.`,
      );
      expect(document.activeElement).toBe(alert());
      expect(input('email').value).toBe(EMAIL);
      expect(input('password').value).toBe(PASSWORD);
      expect(url()).toBe('/sign-in');
      expect(page.querySelector('a[href="mailto:support@example.com"]')).not.toBeNull();
    });

    it('Resend email sends the address with the page’s returnTo as callbackURL', async () => {
      await open('/sign-in?returnTo=%2Fleagues%2Fx%2Fregister');
      await fill();
      client.nextSignInError = UNVERIFIED;
      await submit();
      resendButton()!.click();
      await settle();
      expect(fetches).toHaveLength(1);
      expect(JSON.parse(fetches[0]?.init?.body as string)).toEqual({
        email: EMAIL,
        callbackURL: '/leagues/x/register',
      });
    });

    it('while email is paused, adds the paused text and keeps Resend email disabled', async () => {
      await open();
      await fill();
      client.nextSignInError = UNVERIFIED;
      await submit();
      convex.activeSubscriptions
        .find((s) => s.name === 'authEmail:sendingStatus')
        ?.emit({ enabled: true, paused: true, resumesAt: Date.now() + 3_600_000 });
      await settle();
      expect(page.querySelector('[data-testid="email-paused"]')?.textContent).toContain(
        'email is paused until',
      );
      expect(resendButton()?.getAttribute('aria-disabled')).toBe('true');
    });
  });

  describe('opened from Check your email', () => {
    it('fills the email from navigation state', async () => {
      await open('/sign-in?returnTo=%2Finvites%2Faccept', { email: EMAIL });
      expect(input('email').value).toBe(EMAIL);
      expect(input('password').value).toBe('');
    });
  });

  describe('password reset links', () => {
    const SENDING_ON = { enabled: true, paused: false, resumesAt: null };
    const SENDING_OFF = { enabled: false, paused: false, resumesAt: null };
    const forgotLink = () =>
      [...page.querySelectorAll<HTMLAnchorElement>('a')].find(
        (link) => link.textContent?.trim() === 'Forgot password?',
      ) ?? null;
    const resetLink = () => alert()?.querySelector<HTMLAnchorElement>('a') ?? null;

    async function sending(value: unknown) {
      convex.activeSubscriptions.find((s) => s.name === 'authEmail:sendingStatus')?.emit(value);
      await settle();
    }

    it('with sending on, shows "Forgot password?" after the Show password button and before Sign in', async () => {
      await open();
      await sending(SENDING_ON);
      const link = forgotLink();
      expect(link).not.toBeNull();
      const show = page.querySelector('button[aria-controls="password"]')!;
      const submitButton = page.querySelector('button[type="submit"]')!;
      expect(show.compareDocumentPosition(link!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(
        link!.compareDocumentPosition(submitButton) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(link?.getAttribute('href')).toBe('/forgot-password?returnTo=%2Fapp');
    });

    it('keeps the link row while the email status loads and drops it once sending is off', async () => {
      await open();
      const row = () => page.querySelector('form p.min-h-5');
      expect(row()).not.toBeNull();
      expect(forgotLink()).toBeNull();
      await sending(SENDING_OFF);
      expect(row()).toBeNull();
    });

    it('opens /forgot-password with the typed email in navigation state, not in the URL', async () => {
      await open('/sign-in?returnTo=%2Fapp%2Faccount');
      await sending(SENDING_ON);
      await type('email', ` ${EMAIL} `);
      forgotLink()!.click();
      await settle();
      const router = TestBed.inject(Router);
      expect(url()).toBe('/forgot-password?returnTo=%2Fapp%2Faccount');
      expect(url()).not.toContain('maya');
      expect(router.lastSuccessfulNavigation()?.extras.state).toEqual({ email: EMAIL });
    });

    it('with sending off, hides "Forgot password?"', async () => {
      await open();
      await sending(SENDING_OFF);
      expect(forgotLink()).toBeNull();
    });

    it('with sending on, the locked alert links "Reset your password" in place of the contact line', async () => {
      await open();
      await sending(SENDING_ON);
      await fill();
      client.nextSignInError = { status: 429, code: 'SIGN_IN_LOCKED' };
      await submit();
      expect(alertTitle()).toBe('Password sign-in is locked for this email address.');
      expect(alertDescription()).toBe(
        'There have been too many incorrect attempts. Reset your password to unlock it.',
      );
      expect(alertDescription()).not.toContain('Contact');
      expect(resetLink()?.textContent?.trim()).toBe('Reset your password');
      expect(resetLink()?.getAttribute('href')).toBe('/forgot-password?returnTo=%2Fapp');
      expect(document.activeElement).toBe(alert());
    });

    it('with sending on, the throttled alert links "Reset your password"', async () => {
      await open();
      await sending(SENDING_ON);
      await fill();
      client.nextSignInError = { status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 240 };
      await submit();
      expect(alertTitle()).toBe('Too many attempts. Try again in 4 minutes.');
      expect(alertDescription()).toBe(
        'Sign-in for this email address is paused after several incorrect passwords. Reset your password to sign in now.',
      );
      resetLink()!.click();
      await settle();
      expect(url()).toBe('/forgot-password?returnTo=%2Fapp');
      expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state).toEqual({
        email: EMAIL,
      });
    });

    it.each([
      [
        'locked',
        { status: 429, code: 'SIGN_IN_LOCKED' },
        'There have been too many incorrect attempts. Contact the Omni League team to unlock it.',
      ],
      [
        'throttled',
        { status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 240 },
        'Sign-in for this email address is paused after several incorrect passwords.',
      ],
    ])('with sending off, the %s alert keeps its text and has no link', async (_, error, text) => {
      await open();
      await sending(SENDING_OFF);
      await fill();
      client.nextSignInError = error;
      await submit();
      expect(alertDescription()).toBe(text);
      expect(resetLink()).toBeNull();
    });

    it('the per-IP alert never links to reset', async () => {
      await open();
      await sending(SENDING_ON);
      await fill();
      client.nextSignInError = { status: 429, message: 'Too many requests.' };
      await submit();
      expect(resetLink()).toBeNull();
    });
  });
});
