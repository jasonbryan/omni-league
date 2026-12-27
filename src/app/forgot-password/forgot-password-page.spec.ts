import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { PAGE_LOAD_WAIT_MS } from '../public-layout/page-load-wait-ms';
import { expectBareCard } from '../ui/testing/card';
import { SUPPORT_CONTACT } from '../verify-email/support-contact';
import { FORGOT_MESSAGES, ForgotPasswordPage, RESEND_WAIT_MS } from './forgot-password-page';

const EMAIL = 'maya.okafor@example.com';
const BASE = 'https://example.convex.site';
const STATUS = 'authEmail:sendingStatus';
const ON = { enabled: true, paused: false, resumesAt: null };
const OFF = { enabled: false, paused: false, resumesAt: null };
const SENT_TEXT = `If an account exists for ${EMAIL}, we sent a link to reset its password. It expires in 1 hour. It can take a minute; check spam.`;

@Component({ template: 'elsewhere' })
class Elsewhere {}

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function open({
  url = '/forgot-password',
  state,
  support = '',
}: { url?: string; state?: Record<string, unknown>; support?: string } = {}) {
  const convex = new FakeConvexClient();
  const calls: FetchCall[] = [];
  const answers: (() => Promise<Response>)[] = [];
  TestBed.configureTestingModule({
    providers: [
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
        { path: 'forgot-password', component: ForgotPasswordPage },
        { path: '**', component: Elsewhere },
      ]),
    ],
  });
  const harness = await RouterTestingHarness.create();
  await TestBed.inject(Router).navigateByUrl(url, state ? { state } : {});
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
  const status = async (value: unknown = ON) => {
    convex.activeSubscriptions.find((s) => s.name === STATUS)?.emit(value);
    await flush();
  };
  const json = (code: number, body: unknown) => () =>
    Promise.resolve(new Response(JSON.stringify(body), { status: code }));
  const email = () => page.querySelector<HTMLInputElement>('#email');
  const type = async (value: string) => {
    email()!.value = value;
    email()!.dispatchEvent(new Event('input'));
    await flush();
  };
  const submit = async () => {
    page.querySelector<HTMLButtonElement>('main form button[type="submit"]')!.click();
    await flush();
  };
  const resendButton = () =>
    [...page.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => text(button) === FORGOT_MESSAGES.resend,
    );
  await flush();
  return {
    convex,
    harness,
    page,
    flush,
    status,
    json,
    answers,
    calls,
    email,
    type,
    submit,
    resendButton,
  };
}

const heading = (page: HTMLElement) => text(page.querySelector('h1'));
const alert = (page: HTMLElement) => page.querySelector<HTMLElement>('main [role="alert"]');

describe('ForgotPasswordPage', () => {
  it('renders in the public layout with a bare card', async () => {
    const { page, status } = await open();
    await status();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expect(page.querySelector('main#main')).not.toBeNull();
    expectBareCard(
      page.querySelector('[data-slot="card"]'),
      'mx-auto w-full max-w-md overflow-hidden',
    );
  });

  describe('before sendingStatus answers', () => {
    it('shows a skeleton with an sr-only status and no form', async () => {
      const { page } = await open();
      expect(page.querySelector('[data-testid="forgot-skeleton"]')).not.toBeNull();
      expect(text(page.querySelector('[data-testid="forgot-skeleton"] [role="status"]'))).toBe(
        'Loading…',
      );
      expect(page.querySelector('main form')).toBeNull();
    });

    it('gives way to the server-error view after the page-load wait', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { page, flush } = await open({ url: '/forgot-password?returnTo=%2Fapp%2Faccount' });
      await vi.advanceTimersByTimeAsync(PAGE_LOAD_WAIT_MS);
      await flush();
      const view = page.querySelector('app-server-error-view');
      expect(view).not.toBeNull();
      expect(view?.querySelector('a')?.getAttribute('href')).toBe(
        '/forgot-password?returnTo=%2Fapp%2Faccount',
      );
    });
  });

  describe('with sending off', () => {
    it('says password reset is not available, with a link to sign in, and sends nothing', async () => {
      const { page, status, calls } = await open({
        url: '/forgot-password?returnTo=%2Fapp%2Faccount',
      });
      await status(OFF);
      expect(heading(page)).toBe('Password reset is not available on this site.');
      const link = page.querySelector<HTMLAnchorElement>('main a[href^="/sign-in"]');
      expect(link?.getAttribute('href')).toBe('/sign-in?returnTo=%2Fapp%2Faccount');
      expect(page.querySelector('main form')).toBeNull();
      expect(calls).toEqual([]);
    });
  });

  describe('the form', () => {
    it('fills the email from navigation state; the URL never holds it', async () => {
      const { email, status } = await open({ state: { email: EMAIL } });
      await status();
      expect(email()?.value).toBe(EMAIL);
      expect(TestBed.inject(Router).url).toBe('/forgot-password');
    });

    it('has the heading, an email field, and Send reset link', async () => {
      const { page, email, status } = await open();
      await status();
      expect(heading(page)).toBe('Reset your password');
      expect(email()?.getAttribute('type')).toBe('email');
      expect(email()?.getAttribute('autocomplete')).toBe('email');
      expect(text(page.querySelector('label[for="email"]'))).toBe('Email');
      expect(text(page.querySelector('main form button[type="submit"]'))).toBe('Send reset link');
    });

    it('checks the email on leaving it, not on the first keystroke', async () => {
      const { page, email, type, flush, status } = await open();
      await status();
      await type('maya');
      expect(page.querySelector('#email-error')).toBeNull();
      email()!.dispatchEvent(new Event('blur'));
      await flush();
      expect(text(page.querySelector('#email-error'))).toBe(
        'Enter an email address like name@example.com.',
      );
      await type(EMAIL);
      expect(page.querySelector('#email-error')).toBeNull();
    });

    it('an empty submit focuses the field and sends nothing', async () => {
      const { page, email, submit, calls, status } = await open();
      await status();
      await submit();
      expect(text(page.querySelector('#email-error'))).toBe('Enter your email address.');
      expect(document.activeElement).toBe(email());
      expect(calls).toEqual([]);
    });

    it('sends the trimmed address and the validated returnTo as redirectTo', async () => {
      const { type, submit, calls, status } = await open({
        url: '/forgot-password?returnTo=%2Finvites%2Faccept',
      });
      await status();
      await type(` ${EMAIL} `);
      await submit();
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(`${BASE}/api/auth/request-password-reset`);
      expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
        email: EMAIL,
        redirectTo: '/invites/accept',
      });
    });

    it('an unsafe returnTo becomes /app', async () => {
      const { type, submit, calls, status } = await open({
        url: '/forgot-password?returnTo=%2F%2Fevil.example',
      });
      await status();
      await type(EMAIL);
      await submit();
      expect(JSON.parse(calls[0]?.init?.body as string)).toMatchObject({ redirectTo: '/app' });
    });

    it('shows "Sending…" while the request is out and sends one request for two presses', async () => {
      const { page, type, flush, status, answers, calls } = await open();
      await status();
      await type(EMAIL);
      let release!: (response: Response) => void;
      answers.push(() => new Promise<Response>((resolve) => (release = resolve)));
      const button = page.querySelector<HTMLButtonElement>('main form button[type="submit"]')!;
      button.click();
      await flush();
      expect(text(button)).toBe('Sending…');
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      await flush();
      expect(calls).toHaveLength(1);
      release(new Response('{"status":true}'));
      await flush();
      expect(heading(page)).toBe('Check your email');
    });

    it('a code-less 429 shows the network alert, which takes focus, and keeps the email', async () => {
      const { page, type, submit, status, answers, json, email } = await open();
      await status();
      await type(EMAIL);
      answers.push(json(429, { message: 'Too many requests' }));
      await submit();
      expect(text(alert(page))).toBe(
        'Too many reset requests from this network. Try again in an hour.',
      );
      expect(document.activeElement).toBe(alert(page));
      expect(email()?.value).toBe(EMAIL);
      expect(page.querySelector('#email-error')).toBeNull();
    });

    it('a server error shows the failure alert, which takes focus, and keeps the email', async () => {
      const { page, type, submit, status, answers, json, email } = await open();
      await status();
      await type(EMAIL);
      answers.push(json(500, {}));
      await submit();
      expect(text(alert(page))).toContain(FORGOT_MESSAGES.unexpectedTitle);
      expect(document.activeElement).toBe(alert(page));
      expect(email()?.value).toBe(EMAIL);
    });

    it('a server validation error goes under the field, which takes focus', async () => {
      const { page, type, submit, status, answers, json, email } = await open();
      await status();
      await type(EMAIL);
      answers.push(json(400, { code: 'VALIDATION_ERROR', message: '[body.email] Invalid email' }));
      await submit();
      expect(text(page.querySelector('#email-error'))).toBe(
        'Enter an email address like name@example.com.',
      );
      expect(document.activeElement).toBe(email());
    });

    it('400 RESET_PASSWORD_DISABLED shows the not-available view', async () => {
      const { page, type, submit, status, answers, json } = await open();
      await status();
      await type(EMAIL);
      answers.push(json(400, { code: 'RESET_PASSWORD_DISABLED' }));
      await submit();
      expect(heading(page)).toBe('Password reset is not available on this site.');
    });

    it('offline: the offline alert takes focus and nothing is sent', async () => {
      const { page, type, submit, status, calls, flush } = await open();
      await status();
      await type(EMAIL);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await flush();
      await submit();
      expect(calls).toEqual([]);
      expect(text(alert(page))).toContain("You're offline. Nothing was sent.");
      expect(document.activeElement).toBe(alert(page));
    });
  });

  describe('sent', () => {
    async function sent(options: Parameters<typeof open>[0] = {}) {
      const opened = await open(options);
      await opened.status();
      await opened.type(EMAIL);
      await opened.submit();
      return opened;
    }

    it('says an account may not exist, names the address and the 1-hour expiry, and the heading takes focus', async () => {
      const { page } = await sent();
      expect(heading(page)).toBe('Check your email');
      expect(text(page.querySelector('[data-testid="reset-sent"]'))).toBe(SENT_TEXT);
      expect(document.activeElement).toBe(page.querySelector('h1'));
    });

    it('Resend link is disabled for 60 s after the send, then sends again', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const { page, resendButton, calls, flush } = await sent();
      expect(resendButton()?.getAttribute('aria-disabled')).toBe('true');
      expect(text(page.querySelector('[data-testid="resend-hint"]'))).toBe(FORGOT_MESSAGES.waiting);
      resendButton()!.click();
      await flush();
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(RESEND_WAIT_MS);
      await flush();
      expect(resendButton()?.getAttribute('aria-disabled')).toBeNull();
      resendButton()!.click();
      await flush();
      expect(calls).toHaveLength(2);
      expect(text(page.querySelector('[data-testid="resend-status"]'))).toBe(
        `If an account exists for ${EMAIL}, we sent another link.`,
      );
      expect(resendButton()?.getAttribute('aria-disabled')).toBe('true');
    });

    it('a refused resend shows the network alert, which takes focus', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const { page, resendButton, answers, json, flush } = await sent();
      await vi.advanceTimersByTimeAsync(RESEND_WAIT_MS);
      await flush();
      answers.push(json(429, {}));
      resendButton()!.click();
      await flush();
      expect(text(alert(page))).toBe(
        'Too many reset requests from this network. Try again in an hour.',
      );
      expect(document.activeElement).toBe(alert(page));
    });

    it('shows the support contact when the build sets one, and hides it when empty', async () => {
      const withContact = await sent({ support: 'support@example.com' });
      expect(withContact.page.querySelector('a[href="mailto:support@example.com"]')).not.toBeNull();
      TestBed.resetTestingModule();
      const without = await sent();
      expect(without.page.querySelector('[data-testid="support-contact"]')).toBeNull();
    });

    it('while email is paused, adds the paused line and keeps Resend link disabled', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const { page, status, resendButton, flush } = await sent();
      const resumesAt = Date.now() + 3 * 3_600_000;
      await status({ enabled: true, paused: true, resumesAt });
      const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(
        resumesAt,
      );
      expect(text(page.querySelector('[data-testid="reset-paused"]'))).toBe(
        `Email is paused until ${time}; reset links cannot be sent until then.`,
      );
      await vi.advanceTimersByTimeAsync(RESEND_WAIT_MS);
      await flush();
      expect(resendButton()?.getAttribute('aria-disabled')).toBe('true');
    });

    it('links back to sign in with the returnTo and the address in navigation state', async () => {
      const { page, flush } = await sent({ url: '/forgot-password?returnTo=%2Fapp%2Faccount' });
      const link = page.querySelector<HTMLAnchorElement>('main a[href^="/sign-in"]')!;
      expect(link.getAttribute('href')).toBe('/sign-in?returnTo=%2Fapp%2Faccount');
      link.click();
      await flush();
      expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state).toEqual({
        email: EMAIL,
      });
    });
  });
});
