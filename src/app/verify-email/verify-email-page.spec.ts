import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { HomeShape } from '../account/home-shape';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AuthService } from '../core/auth/auth.service';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { INVITE_TOKEN_KEY, TEAM_INVITE_TOKEN_KEY } from '../invites/invite-token-store';
import { PAGE_LOAD_WAIT_MS } from '../public-layout/page-load-wait-ms';
import { MESSAGES as SIGN_IN_MESSAGES } from '../sign-in/sign-in-messages';
import { expectBareCard, MESSAGE_CARD_LAYOUT } from '../ui/testing/card';
import { captureVerificationToken } from './capture-verification-token';
import { SUPPORT_CONTACT } from './support-contact';
import { verificationToken } from './testing/token';
import { VERIFICATION_TOKEN_KEY } from './verification-token-store';
import { VERIFY_MESSAGES, VerifyEmailPage } from './verify-email-page';

const EMAIL = 'maya.okafor@example.com';
const OTHER = 'jordan.reyes@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const BASE = 'https://example.convex.site';
const STATUS = 'authEmail:sendingStatus';
const ME = 'users:me';
const ON = { enabled: true, paused: false, resumesAt: null };
const OFF = { enabled: false, paused: false, resumesAt: null };

@Component({ template: 'elsewhere' })
class Elsewhere {}

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function open(
  options: {
    token?: string | null;
    url?: string;
    session?: 'signedOut' | 'signedIn' | 'pending';
    support?: string;
  } = {},
) {
  const {
    token = verificationToken(EMAIL, inAnHour()),
    url = '/verify-email',
    session = 'signedOut',
    support = '',
  } = options;
  if (token !== null) sessionStorage.setItem(VERIFICATION_TOKEN_KEY, token);
  const convex = new FakeConvexClient();
  const auth = new FakeAuthClient();
  const calls: FetchCall[] = [];
  const answers: (() => Promise<Response>)[] = [];
  TestBed.configureTestingModule({
    providers: [
      provideFakeAuthClient(auth),
      { provide: CONVEX_CLIENT, useValue: convex },
      { provide: AUTH_BASE_URL, useValue: BASE },
      { provide: SUPPORT_CONTACT, useValue: support },
      {
        provide: AUTH_FETCH,
        useValue: (input: string, init?: RequestInit) => {
          calls.push({ url: input, init });
          const next = answers.shift();
          return next ? next() : Promise.resolve(new Response('{"status":true}'));
        },
      },
      provideRouter([
        {
          path: 'verify-email',
          component: VerifyEmailPage,
          canActivate: [captureVerificationToken],
          runGuardsAndResolvers: 'always',
        },
        { path: '**', component: Elsewhere },
      ]),
    ],
  });
  if (session === 'signedOut') auth.storedCookie = '';
  if (session === 'signedIn') auth.emitSession({ id: 's1' }, 'other');
  const harness = await RouterTestingHarness.create(url);
  const page = harness.routeNativeElement!;
  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await harness.fixture.whenStable();
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
    await harness.fixture.whenStable();
  };
  const sub = (name: string) => convex.activeSubscriptions.find((s) => s.name === name);
  const status = async (value: unknown = ON) => {
    sub(STATUS)?.emit(value);
    await flush();
  };
  const me = async (email: string) => {
    TestBed.inject(AuthService).onChange(true);
    TestBed.tick();
    sub(ME)?.emit({ name: 'Someone', email });
    await flush();
  };
  const json = (status: number, body: unknown) => () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  const type = async (value: string) => {
    const input = page.querySelector<HTMLInputElement>('#password')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await flush();
  };
  const submit = async () => {
    page.querySelector<HTMLButtonElement>('form button[type="submit"]:last-of-type')!.click();
    await flush();
  };
  const verifyCalls = () => calls.filter((call) => call.url.includes('/verify-email'));
  const url_ = () => TestBed.inject(Router).url;
  await flush();
  return {
    auth,
    convex,
    harness,
    page,
    flush,
    sub,
    status,
    me,
    json,
    answers,
    calls,
    type,
    submit,
    verifyCalls,
    url: url_,
  };
}

const heading = (page: HTMLElement) => text(page.querySelector('h1'));
const submitButton = (page: HTMLElement) =>
  [...page.querySelectorAll<HTMLButtonElement>('form button[type="submit"]')].at(-1);

describe('VerifyEmailPage', () => {
  it('renders in the public layout', async () => {
    const { page } = await open();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expect(page.querySelector('main#main')).not.toBeNull();
  });

  describe('checking', () => {
    it('shows a skeleton with an sr-only status and sends nothing until sendingStatus answers', async () => {
      const { page, calls, auth } = await open();
      const skeleton = page.querySelector('[data-testid="verify-skeleton"]');
      expect(skeleton).not.toBeNull();
      expect(skeleton?.hasAttribute('data-page-loading')).toBe(true);
      const live = skeleton?.querySelector('[role="status"]');
      expect(text(live)).toBe('Checking your link…');
      expect(live?.classList).toContain('sr-only');
      expect(calls).toEqual([]);
      expect(auth.signIns).toEqual([]);
    });

    it('waits for the signed-in account to be known before it picks a view', async () => {
      const { page, status } = await open({ session: 'signedIn' });
      await status();
      expect(page.querySelector('[data-testid="verify-skeleton"]')).not.toBeNull();
      expect(page.querySelector('#password')).toBeNull();
    });

    it('gives way to the server error view with Try again after the page-load wait, online', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { page, flush } = await open({ url: '/verify-email?returnTo=%2Fapp%2Faccount' });
      await vi.advanceTimersByTimeAsync(PAGE_LOAD_WAIT_MS);
      await flush();
      const view = page.querySelector('app-server-error-view');
      expect(view).not.toBeNull();
      expect(view?.querySelector('a')?.getAttribute('href')).toBe(
        '/verify-email?returnTo=%2Fapp%2Faccount',
      );
      expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).not.toBeNull();
    });
  });

  describe('sending off', () => {
    it('says verification is not available, links to sign in, and sends nothing', async () => {
      const { page, status, calls, auth } = await open();
      await status(OFF);
      expect(heading(page)).toBe(VERIFY_MESSAGES.unavailable);
      expect(page.querySelector('[data-slot="card"] a[href="/sign-in"]')).not.toBeNull();
      expect(page.querySelector('#password')).toBeNull();
      expect(calls).toEqual([]);
      expect(auth.signIns).toEqual([]);
    });
  });

  describe('the password form', () => {
    it('asks for the password of the token’s address and sends no request', async () => {
      const { page, status, calls, auth } = await open();
      await status();
      expect(heading(page)).toBe('Finish verifying your email');
      expect(text(page.querySelector('h1 + p'))).toBe(
        `Enter the password for ${EMAIL} to verify it and sign in.`,
      );
      const email = page.querySelector<HTMLInputElement>('#email')!;
      expect(email.value).toBe(EMAIL);
      expect(email.readOnly).toBe(true);
      expect(email.getAttribute('autocomplete')).toBe('username');
      expect(page.querySelector('#password')?.getAttribute('autocomplete')).toBe(
        'current-password',
      );
      expect(text(submitButton(page))).toBe('Verify and sign in');
      expect(calls).toEqual([]);
      expect(auth.signIns).toEqual([]);
    });

    it('shows "Enter your password." on leaving the field empty', async () => {
      const { page, status, flush } = await open();
      await status();
      page.querySelector('#password')!.dispatchEvent(new Event('blur'));
      await flush();
      expect(text(page.querySelector('#password-error'))).toBe('Enter your password.');
    });

    it('refuses an empty submit with the field error, focus on the field, and no request', async () => {
      const { page, status, submit, auth } = await open();
      await status();
      await submit();
      expect(text(page.querySelector('#password-error'))).toBe('Enter your password.');
      expect(document.activeElement?.id).toBe('password');
      expect(auth.signIns).toEqual([]);
    });

    it('on 403 EMAIL_NOT_VERIFIED, verifies, signs in again, and replaces itself with returnTo', async () => {
      const { status, type, submit, auth, verifyCalls, url, page } = await open({
        url: '/verify-email?returnTo=%2Fapp%2Faccount',
      });
      await status();
      await type(PASSWORD);
      auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, null);
      await submit();
      expect(auth.signIns).toEqual([
        { email: EMAIL, password: PASSWORD },
        { email: EMAIL, password: PASSWORD },
      ]);
      expect(verifyCalls()).toHaveLength(1);
      const [call] = verifyCalls();
      expect(call?.url).toContain('token=');
      expect(call?.url).not.toContain('callbackURL');
      expect(call?.init).toMatchObject({ credentials: 'omit' });
      expect(url()).toBe('/app/account');
      expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).toBeNull();
      expect(page.isConnected).toBe(false);
    });

    it('goes to /app when the link has no returnTo', async () => {
      const { status, type, submit, auth, url } = await open();
      await status();
      await type(PASSWORD);
      auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, null);
      await submit();
      expect(url()).toBe('/app');
    });

    describe('the home shape it leaves for the next visit', () => {
      const remembered = () => TestBed.inject(HomeShape).current();

      it('is new when the account it verified goes on to /app', async () => {
        const { status, type, submit, auth, url } = await open();
        await status();
        await type(PASSWORD);
        auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, null);
        await submit();
        expect(url()).toBe('/app');
        expect(remembered()).toBe('new');
      });

      it('is left alone when the account was verified already', async () => {
        const { status, type, submit, url } = await open();
        await status();
        await type(PASSWORD);
        await submit();
        expect(url()).toBe('/app');
        expect(remembered()).toBeNull();
      });

      it('is left alone when the verified account goes on to another page', async () => {
        const { status, type, submit, auth, url } = await open({
          url: '/verify-email?returnTo=%2Fleagues%2Fx%2Fregister',
        });
        await status();
        await type(PASSWORD);
        auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, null);
        await submit();
        expect(url()).toBe('/leagues/x/register');
        expect(remembered()).toBeNull();
      });
    });

    it('shows "Verifying…" while the requests run', async () => {
      const { page, status, type, auth, flush } = await open();
      await status();
      await type(PASSWORD);
      auth.holdSignIn = true;
      submitButton(page)!.click();
      await flush();
      expect(text(submitButton(page))).toBe('Verifying…');
      expect(submitButton(page)?.getAttribute('aria-disabled')).toBe('true');
      auth.releaseSignIn();
      await flush();
    });

    it('a wrong password shows the field error, keeps the value, focuses the field, and sends no verify request', async () => {
      const { page, status, type, submit, auth, verifyCalls } = await open();
      await status();
      await type('not the password');
      auth.nextSignInError = { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' };
      await submit();
      expect(text(page.querySelector('#password-error'))).toBe(
        "That password doesn't match this account.",
      );
      expect(page.querySelector<HTMLInputElement>('#password')?.value).toBe('not the password');
      expect(document.activeElement?.id).toBe('password');
      expect(verifyCalls()).toEqual([]);
    });

    it.each([
      [
        'TOO_MANY_ATTEMPTS',
        { status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 120 },
        SIGN_IN_MESSAGES.throttledDescription,
      ],
      ['SIGN_IN_LOCKED', { status: 429, code: 'SIGN_IN_LOCKED' }, SIGN_IN_MESSAGES.lockedTitle],
      ['the per-IP limit', { status: 429 }, SIGN_IN_MESSAGES.rateLimitedTitle],
    ])(
      'the throttle answer %s shows the sign-in page’s text and sends no verify request',
      async (_, error, expected) => {
        const { page, status, type, submit, auth, verifyCalls } = await open();
        await status();
        await type(PASSWORD);
        auth.nextSignInError = error;
        await submit();
        const alert = page.querySelector('#form-error');
        expect(text(alert)).toContain(expected);
        expect(document.activeElement).toBe(alert);
        expect(verifyCalls()).toEqual([]);
      },
    );

    it('an already verified account signs in, sends no verify request, and goes to returnTo', async () => {
      const { status, type, submit, auth, verifyCalls, url } = await open({
        url: '/verify-email?returnTo=%2Fapp%2Fnotifications',
      });
      await status();
      await type(PASSWORD);
      await submit();
      expect(auth.signIns).toHaveLength(1);
      expect(verifyCalls()).toEqual([]);
      expect(url()).toBe('/app/notifications');
    });

    it('offline, it says so with Try again, keeps the password, and sends nothing', async () => {
      const { page, status, type, flush, auth } = await open();
      await status();
      await type(PASSWORD);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await flush();
      submitButton(page)!.click();
      await flush();
      expect(text(page.querySelector('app-invite-offline-alert'))).toContain(
        'Connect and try again.',
      );
      expect(page.querySelector('form button[type="submit"]')?.textContent).toContain('Try again');
      expect(page.querySelector<HTMLInputElement>('#password')?.value).toBe(PASSWORD);
      expect(auth.signIns).toEqual([]);
      expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).not.toBeNull();
    });

    it('an unexpected failure says so with Try again, which sends again', async () => {
      const { page, status, type, submit, auth, flush } = await open();
      await status();
      await type(PASSWORD);
      auth.nextSignInError = { status: 500 };
      await submit();
      expect(text(page.querySelector('#form-error'))).toBe('Something went wrong. Try again.');
      auth.nextSignInError = null;
      page.querySelector<HTMLButtonElement>('form button[type="submit"]')!.click();
      await flush();
      expect(auth.signIns).toHaveLength(2);
    });

    it('a failed verify request is an unexpected failure that keeps the token', async () => {
      const { page, status, type, submit, auth, answers, json } = await open();
      await status();
      await type(PASSWORD);
      auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' });
      answers.push(json(500, {}));
      await submit();
      expect(text(page.querySelector('#form-error'))).toBe('Something went wrong. Try again.');
      expect(sessionStorage.getItem(VERIFICATION_TOKEN_KEY)).not.toBeNull();
    });
  });

  describe('a session in this browser', () => {
    it('signed in as the token’s address, goes to returnTo with no form and no request', async () => {
      const { status, me, url, auth, calls } = await open({
        session: 'signedIn',
        url: '/verify-email?returnTo=%2Fapp%2Faccount',
      });
      await status();
      await me('Maya.Okafor@example.com');
      expect(url()).toBe('/app/account');
      expect(auth.signIns).toEqual([]);
      expect(calls).toEqual([]);
    });

    it('signed in to another account, names it and keeps that session until the password is accepted', async () => {
      const { page, status, me, type, submit, auth } = await open({ session: 'signedIn' });
      await status();
      await me(OTHER);
      expect(text(page.querySelector('[data-testid="other-account"]'))).toBe(
        `You're signed in as ${OTHER}. Continuing signs you in as ${EMAIL} instead.`,
      );
      await type('wrong password here');
      auth.nextSignInError = { status: 401 };
      await submit();
      expect(auth.signOuts).toBe(0);
      expect(TestBed.inject(AuthService).signedIn()).toBe(true);
    });
  });

  describe('an invite returnTo', () => {
    it.each([
      ['/invites/accept', '%2Finvites%2Faccept'],
      ['/teams/join', '%2Fteams%2Fjoin'],
    ])(
      'to %s with no token in this tab, says to go back to the sign-up tab and links to /app',
      async (_, encoded) => {
        const { page, status, type, submit, auth, url } = await open({
          url: `/verify-email?returnTo=${encoded}`,
        });
        await status();
        await type(PASSWORD);
        auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, null);
        await submit();
        expect(url().startsWith('/verify-email')).toBe(true);
        expect(heading(page)).toBe('Email verified');
        expect(text(page.querySelector('h1 + p'))).toBe(
          'To accept your invite, go back to the tab where you signed up, or open your invite link again.',
        );
        expect(page.querySelector('[data-slot="card"] a[href="/app"]')).not.toBeNull();
        expect(document.activeElement).toBe(page.querySelector('h1'));
      },
    );

    it('goes to the invite page when this tab holds that kind of token', async () => {
      sessionStorage.setItem(
        INVITE_TOKEN_KEY,
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP-_0123456',
      );
      const { status, type, submit, url } = await open({
        url: '/verify-email?returnTo=%2Finvites%2Faccept',
      });
      await status();
      await type(PASSWORD);
      await submit();
      expect(url()).toBe('/invites/accept');
    });

    it('a team invite token does not count for a staff invite returnTo', async () => {
      sessionStorage.setItem(
        TEAM_INVITE_TOKEN_KEY,
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP-_0123456',
      );
      const { page, status, type, submit } = await open({
        url: '/verify-email?returnTo=%2Finvites%2Faccept',
      });
      await status();
      await type(PASSWORD);
      await submit();
      expect(heading(page)).toBe('Email verified');
    });

    it('applies when this browser is already signed in as the token’s address', async () => {
      const { page, status, me, url } = await open({
        session: 'signedIn',
        url: '/verify-email?returnTo=%2Fteams%2Fjoin',
      });
      await status();
      await me(EMAIL);
      expect(url().startsWith('/verify-email')).toBe(true);
      expect(heading(page)).toBe('Email verified');
    });
  });

  describe('an expired link', () => {
    it('past its exp, offers Send a new link for the token’s address and asks for no password', async () => {
      const token = verificationToken(EMAIL, Math.floor(Date.now() / 1000) - 1);
      const { page, status, calls, flush } = await open({
        token,
        url: '/verify-email?returnTo=%2Finvites%2Faccept',
      });
      await status();
      expect(heading(page)).toBe('This link has expired');
      expect(text(page.querySelector('h1 + p'))).toBe('Links work for 1 hour.');
      expect(page.querySelector('#password')).toBeNull();
      expectBareCard(page.querySelector('[data-slot="card"]'), MESSAGE_CARD_LAYOUT);
      const send = [...page.querySelectorAll('button')].find(
        (button) => text(button) === 'Send a new link',
      );
      send!.click();
      await flush();
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        email: EMAIL,
        callbackURL: '/invites/accept',
      });
      expect(text(page.querySelector('app-resend-email [role="status"]'))).toBe(
        `We sent another link to ${EMAIL}.`,
      );
    });

    it('answered TOKEN_EXPIRED, shows the expired view and focuses its heading', async () => {
      const { page, status, type, submit, auth, answers, json } = await open();
      await status();
      await type(PASSWORD);
      auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' });
      answers.push(json(401, { code: 'TOKEN_EXPIRED' }));
      await submit();
      expect(heading(page)).toBe('This link has expired');
      expect(document.activeElement).toBe(page.querySelector('h1'));
    });

    it('shows the support contact when the build sets one', async () => {
      const token = verificationToken(EMAIL, 1);
      const { page, status } = await open({ token, support: 'support@example.com' });
      await status();
      expect(page.querySelector('a[href="mailto:support@example.com"]')).not.toBeNull();
    });
  });

  describe('a link that cannot be used', () => {
    it.each([
      ['no token', null],
      ['an unreadable token', 'aaa.bbb.ccc'],
    ])('with %s, offers sign up and sign in', async (_, token) => {
      const { page, status, calls } = await open({ token });
      await status();
      expect(heading(page)).toBe("This link can't be used");
      expect(text(page.querySelector('h1 + p'))).toBe(
        "Sign up again, or sign in if you've already verified your email.",
      );
      expect(
        page.querySelector('[data-slot="card"] a[href="/sign-up?returnTo=%2Fapp"]'),
      ).not.toBeNull();
      expect(
        page.querySelector('[data-slot="card"] a[href="/sign-in?returnTo=%2Fapp"]'),
      ).not.toBeNull();
      expect(calls).toEqual([]);
    });

    it.each(['INVALID_TOKEN', 'USER_NOT_FOUND'])(
      'answered %s, shows the same view',
      async (code) => {
        const { page, status, type, submit, auth, answers, json } = await open();
        await status();
        await type(PASSWORD);
        auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' });
        answers.push(json(401, { code }));
        await submit();
        expect(heading(page)).toBe("This link can't be used");
      },
    );
  });

  describe('verified but the second sign-in fails', () => {
    it('says the email is verified and links to sign in with returnTo and the email', async () => {
      const { page, status, type, submit, auth, flush, url } = await open({
        url: '/verify-email?returnTo=%2Fapp%2Faccount',
      });
      await status();
      await type(PASSWORD);
      auth.queuedSignIns.push({ status: 403, code: 'EMAIL_NOT_VERIFIED' }, { status: 500 });
      await submit();
      expect(heading(page)).toBe('Your email is verified');
      expect(text(page.querySelector('h1 + p'))).toBe('Sign in to continue.');
      const link = page.querySelector<HTMLAnchorElement>('[data-slot="card"] a[href^="/sign-in"]')!;
      expect(link.getAttribute('href')).toBe('/sign-in?returnTo=%2Fapp%2Faccount');
      link.click();
      await flush();
      expect(url()).toBe('/sign-in?returnTo=%2Fapp%2Faccount');
      expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state).toEqual({
        email: EMAIL,
      });
    });
  });
});
