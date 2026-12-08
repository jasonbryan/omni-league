import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { AUTH_FETCH } from '../core/auth/email-verification-requests';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { RESEND_WAIT_MS, ResendEmail } from './resend-email';

const EMAIL = 'maya.okafor@example.com';
const NOW = Date.UTC(2026, 11, 6, 20, 0, 0);
const MIDNIGHT = Date.UTC(2026, 11, 7);

@Component({
  imports: [ResendEmail],
  template: `<app-resend-email
    [email]="email"
    [callbackURL]="callbackURL"
    [sentAt]="sentAt()"
    [label]="label"
  />`,
})
class Host {
  email = EMAIL;
  callbackURL: string | undefined = '/invites/accept';
  label = 'Resend email';
  readonly sentAt = signal<number | null>(null);
}

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

describe('ResendEmail', () => {
  let convex: FakeConvexClient;
  let calls: { url: string; init: RequestInit | undefined }[];
  let answer: () => Promise<Response>;
  let release: (() => void) | null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
    convex = new FakeConvexClient();
    calls = [];
    release = null;
    answer = () => Promise.resolve(new Response('{"status":true}'));
    TestBed.configureTestingModule({
      providers: [
        { provide: CONVEX_CLIENT, useValue: convex },
        { provide: AUTH_BASE_URL, useValue: 'https://example.convex.site' },
        {
          provide: AUTH_FETCH,
          useValue: (url: string, init?: RequestInit) => {
            calls.push({ url, init });
            return answer();
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function render(sentAt: number | null = null) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.sentAt.set(sentAt);
    await settle(fixture);
    const element = fixture.nativeElement as HTMLElement;
    const status = async (value: unknown) => {
      convex.activeSubscriptions.find((s) => s.name === 'authEmail:sendingStatus')?.emit(value);
      await settle(fixture);
    };
    const button = () => element.querySelector<HTMLButtonElement>('button')!;
    const press = async () => {
      button().click();
      await settle(fixture);
    };
    return { fixture, element, status, button, press };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  it('sends the address and callbackURL without the session, shows "Sending…", then the sent status', async () => {
    const { element, status, button, press, fixture } = await render();
    await status({ enabled: true, paused: false, resumesAt: null });
    answer = () =>
      new Promise((resolve) => (release = () => resolve(new Response('{"status":true}'))));
    await press();
    expect(text(button())).toBe('Sending…');
    expect(button().getAttribute('aria-disabled')).toBe('true');
    release?.();
    await settle(fixture);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.credentials).toBe('omit');
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      email: EMAIL,
      callbackURL: '/invites/accept',
    });
    expect(text(element.querySelector('[role="status"]'))).toBe(
      `We sent another link to ${EMAIL}.`,
    );
  });

  it('waits 60 s after the last send, then is enabled again', async () => {
    const { button, press, fixture } = await render(NOW);
    expect(button().getAttribute('aria-disabled')).toBe('true');
    await press();
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(RESEND_WAIT_MS - 1);
    await settle(fixture);
    expect(button().getAttribute('aria-disabled')).toBe('true');
    await vi.advanceTimersByTimeAsync(1);
    await settle(fixture);
    expect(button().getAttribute('aria-disabled')).toBeNull();
    await press();
    expect(calls).toHaveLength(1);
    expect(button().getAttribute('aria-disabled')).toBe('true');
  });

  it('a code-less 429 shows the network alert, which takes focus', async () => {
    const { element, press } = await render();
    answer = () => Promise.resolve(new Response('{}', { status: 429 }));
    await press();
    const alert = element.querySelector('[role="alert"]');
    expect(text(alert)).toBe('Too many requests from this network. Try again in an hour.');
    expect(document.activeElement).toBe(alert);
  });

  it('any other failure shows "The email could not be sent. Try again.", takes focus, and leaves the button enabled', async () => {
    const { element, press, button } = await render();
    answer = () => Promise.resolve(new Response('{"code":"EMAIL_MISMATCH"}', { status: 400 }));
    await press();
    const alert = element.querySelector('[role="alert"]');
    expect(text(alert)).toBe('The email could not be sent. Try again.');
    expect(document.activeElement).toBe(alert);
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });

  it('offline, says so and sends nothing', async () => {
    const { element, press, fixture } = await render();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await settle(fixture);
    await press();
    expect(calls).toEqual([]);
    expect(text(element.querySelector('app-invite-offline-alert'))).toContain(
      "Resend once you're back online.",
    );
  });

  it('while email is paused, says until when and stays disabled until then', async () => {
    const { element, status, button, press, fixture } = await render();
    await status({ enabled: true, paused: true, resumesAt: MIDNIGHT });
    const until = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(
      MIDNIGHT,
    );
    expect(text(element.querySelector('[data-testid="email-paused"]'))).toBe(
      `Your account is created, but email is paused until ${until}. Come back after then and choose Resend email.`,
    );
    expect(button().getAttribute('aria-disabled')).toBe('true');
    await press();
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(MIDNIGHT - NOW);
    await settle(fixture);
    expect(element.querySelector('[data-testid="email-paused"]')).toBeNull();
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });
});
