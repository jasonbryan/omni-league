import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { expectBareCard } from '../ui/testing/card';
import { captureResetToken } from './capture-reset-token';
import { RESET_TOKEN_KEY } from './reset-token-store';
import { RESET_MESSAGES, ResetPasswordPage } from './reset-password-page';

const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8t';
const PASSWORD = 'harbor lights volley 2027';
const BASE = 'https://example.convex.site';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

async function open({ url = `/reset-password#${TOKEN}` }: { url?: string } = {}) {
  const calls: FetchCall[] = [];
  const answers: (() => Promise<Response>)[] = [];
  TestBed.configureTestingModule({
    providers: [
      { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
      { provide: AUTH_BASE_URL, useValue: BASE },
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
          path: 'reset-password',
          component: ResetPasswordPage,
          canActivate: [captureResetToken],
          runGuardsAndResolvers: 'always',
        },
        { path: '**', component: Elsewhere },
      ]),
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const page = harness.routeNativeElement!;
  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    TestBed.tick();
    await harness.fixture.whenStable();
  };
  const json = (code: number, body: unknown) => () =>
    Promise.resolve(new Response(JSON.stringify(body), { status: code }));
  const password = () => page.querySelector<HTMLInputElement>('#password');
  const type = async (value: string) => {
    password()!.value = value;
    password()!.dispatchEvent(new Event('input'));
    await flush();
  };
  const submit = async () => {
    page.querySelector<HTMLButtonElement>('main form button[type="submit"]')!.click();
    await flush();
  };
  await flush();
  return { harness, page, flush, json, answers, calls, password, type, submit };
}

const heading = (page: HTMLElement) => text(page.querySelector('main h1'));
const alert = (page: HTMLElement) => page.querySelector<HTMLElement>('main [role="alert"]');
const fieldError = (page: HTMLElement) => text(page.querySelector('#password-error')) ?? null;

describe('ResetPasswordPage', () => {
  it('renders in the public layout with a bare card', async () => {
    const { page } = await open();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expectBareCard(
      page.querySelector('[data-slot="card"]'),
      'mx-auto w-full max-w-md overflow-hidden',
    );
  });

  describe('the form', () => {
    it('asks for a new password with the sign-up rules, and the URL has no token', async () => {
      const { page, password } = await open({ url: `/reset-password?returnTo=%2Fapp#${TOKEN}` });
      expect(heading(page)).toBe('Choose a new password');
      expect(password()?.getAttribute('type')).toBe('password');
      expect(password()?.getAttribute('autocomplete')).toBe('new-password');
      expect(password()?.hasAttribute('maxlength')).toBe(false);
      expect(text(page.querySelector('#password-description'))).toBe(
        'At least 15 characters; a phrase of several words works.',
      );
      expect(TestBed.inject(Router).url).toBe('/reset-password?returnTo=%2Fapp');
    });

    it('Show reveals the password and Hide hides it again', async () => {
      const { page, password, flush } = await open();
      const toggle = page.querySelector<HTMLButtonElement>('button[aria-controls="password"]')!;
      toggle.click();
      await flush();
      expect(password()?.getAttribute('type')).toBe('text');
      toggle.click();
      await flush();
      expect(password()?.getAttribute('type')).toBe('password');
    });

    it('checks the length on leaving the field, not while typing the first time', async () => {
      const { page, password, type, flush } = await open();
      await type('short');
      expect(fieldError(page)).toBeNull();
      password()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await flush();
      expect(fieldError(page)).toBe('Use at least 15 characters. This password has 5.');
      await type('a'.repeat(129));
      expect(fieldError(page)).toBe('Use 128 characters or fewer. This password has 129.');
      await type(PASSWORD);
      expect(fieldError(page)).toBeNull();
    });

    it('an empty submit focuses the field and sends nothing', async () => {
      const { page, password, submit, calls } = await open();
      await submit();
      expect(fieldError(page)).toBe('Enter a password.');
      expect(document.activeElement).toBe(password());
      expect(calls).toEqual([]);
    });

    it('sends the token and the password in the body, never in a URL', async () => {
      const { type, submit, calls } = await open();
      await type(PASSWORD);
      await submit();
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/reset-password`);
      expect(calls[0]?.url).not.toContain(TOKEN);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        token: TOKEN,
        newPassword: PASSWORD,
      });
    });

    it('shows "Saving…" while the request is out and sends once for two presses', async () => {
      const { page, type, flush, answers, calls } = await open();
      await type(PASSWORD);
      let release!: (response: Response) => void;
      answers.push(() => new Promise<Response>((resolve) => (release = resolve)));
      const button = page.querySelector<HTMLButtonElement>('main form button[type="submit"]')!;
      button.click();
      await flush();
      expect(text(button)).toBe('Saving…');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      await flush();
      expect(calls).toHaveLength(1);
      release(new Response('{"status":true}'));
      await flush();
      expect(heading(page)).toBe('Password changed.');
    });

    it('a breached password goes under the field, which takes focus, and keeps the value', async () => {
      const { page, type, submit, answers, json, password } = await open();
      await type(PASSWORD);
      answers.push(json(400, { code: 'PASSWORD_COMPROMISED' }));
      await submit();
      expect(fieldError(page)).toBe(RESET_MESSAGES.breached);
      expect(document.activeElement).toBe(password());
      expect(password()?.value).toBe(PASSWORD);
    });

    it.each([
      [
        'check-unavailable',
        { message: 'Failed to check password. Please try again later.' },
        500,
        'Failed to check password. Please try again later.',
      ],
      ['an unexpected failure', {}, 500, 'Your password could not be changed.'],
    ])('%s shows an alert that takes focus, and keeps the value', async (_, body, code, title) => {
      const { page, type, submit, answers, json, password } = await open();
      await type(PASSWORD);
      answers.push(json(code, body));
      await submit();
      expect(text(alert(page))).toContain(title);
      expect(document.activeElement).toBe(alert(page));
      expect(password()?.value).toBe(PASSWORD);
    });

    it('offline: the offline alert takes focus and nothing is sent', async () => {
      const { page, type, submit, calls, flush } = await open();
      await type(PASSWORD);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await flush();
      await submit();
      expect(calls).toEqual([]);
      expect(text(alert(page))).toContain("You're offline. Nothing was sent.");
      expect(document.activeElement).toBe(alert(page));
    });
  });

  describe('changed', () => {
    it('says "Password changed." with a Sign in link that keeps the validated returnTo, and forgets the token', async () => {
      const { page, type, submit } = await open({
        url: `/reset-password?returnTo=%2Finvites%2Faccept#${TOKEN}`,
      });
      await type(PASSWORD);
      await submit();
      expect(heading(page)).toBe('Password changed.');
      expect(document.activeElement).toBe(page.querySelector('main h1'));
      const link = page.querySelector<HTMLAnchorElement>('main a[href^="/sign-in"]');
      expect(text(link)).toBe('Sign in');
      expect(link?.getAttribute('href')).toBe('/sign-in?returnTo=%2Finvites%2Faccept');
      expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBeNull();
    });

    it('an unsafe returnTo becomes /app on the Sign in link', async () => {
      const { page, type, submit } = await open({
        url: `/reset-password?returnTo=%2F%2Fevil.example#${TOKEN}`,
      });
      await type(PASSWORD);
      await submit();
      expect(
        page.querySelector<HTMLAnchorElement>('main a[href^="/sign-in"]')?.getAttribute('href'),
      ).toBe('/sign-in?returnTo=%2Fapp');
    });
  });

  describe('a link that cannot be used', () => {
    const UNUSABLE = "This reset link can't be used. It may have expired or already been used.";

    it.each(['INVALID_TOKEN', 'USER_NOT_FOUND'])(
      'after %s, says so with Request a new link, and forgets the token',
      async (code) => {
        const { page, type, submit, answers, json } = await open({
          url: `/reset-password?returnTo=%2Fapp%2Faccount#${TOKEN}`,
        });
        await type(PASSWORD);
        answers.push(json(400, { code }));
        await submit();
        expect(text(page.querySelector('main [data-testid="reset-unusable"]'))).toBe(UNUSABLE);
        expect(document.activeElement).toBe(page.querySelector('main h1'));
        const link = page.querySelector<HTMLAnchorElement>('main a[href^="/forgot-password"]');
        expect(text(link)).toBe('Request a new link');
        expect(link?.getAttribute('href')).toBe('/forgot-password?returnTo=%2Fapp%2Faccount');
        expect(sessionStorage.getItem(RESET_TOKEN_KEY)).toBeNull();
      },
    );

    it('opened with no token, shows the same view and no form', async () => {
      const { page } = await open({ url: '/reset-password' });
      expect(text(page.querySelector('main [data-testid="reset-unusable"]'))).toBe(UNUSABLE);
      expect(page.querySelector('main form')).toBeNull();
    });

    it('the same link opened again after a reset shows the form again', async () => {
      const { page, harness, flush, type, submit } = await open();
      await type(PASSWORD);
      await submit();
      expect(heading(page)).toBe('Password changed.');
      await harness.navigateByUrl(`/reset-password#${TOKEN}`);
      await flush();
      expect(heading(page)).toBe('Choose a new password');
    });

    it('a second link opened on the open page shows the form again', async () => {
      const { page, harness, flush } = await open({ url: '/reset-password' });
      await harness.navigateByUrl(`/reset-password#${TOKEN}`);
      await flush();
      expect(heading(page)).toBe('Choose a new password');
    });
  });
});
