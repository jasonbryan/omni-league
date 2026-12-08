import {
  Component,
  ErrorHandler,
  provideBrowserGlobalErrorListeners,
  type EnvironmentProviders,
  type Provider,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { redirectSignedIn } from '../core/auth/guards';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { removeRandomUUID, withRecordedNonce } from '../core/auth/testing/google-sign-in-start';
import { AUTH_BASE_URL } from '../core/auth/auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { INVITE_TOKEN_KEY, InviteTokenStore } from '../invites/invite-token-store';
import { expectPendingSpinner } from '../ui/testing/spinner';
import { CONTINUE_WITH_GOOGLE } from './continue-with-google';
import { MESSAGES, SignInPage } from './sign-in-page';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const EMAIL = 'maya.okafor@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const INVITE_TOKEN = 'inviteToken_0123456789';

const ROUTES: Routes = [
  { path: 'sign-in', component: SignInPage, canActivate: [redirectSignedIn] },
  { path: 'sign-up', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'leagues/x/register', component: Elsewhere },
  { path: '', component: Elsewhere },
];

describe('SignInPage with Google', () => {
  let client: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(
    url = '/sign-in?returnTo=%2Fleagues%2Fx%2Fregister',
    providers: (Provider | EnvironmentProviders)[] = [],
  ) {
    client = new FakeAuthClient();
    client.storedCookie = '';
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(client),
        { provide: CONVEX_CLIENT, useValue: convex },
        { provide: AUTH_BASE_URL, useValue: 'https://example.convex.site' },
        provideRouter(ROUTES),
        ...providers,
      ],
    });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    client.emitSession(null);
    page = harness.routeNativeElement!;
  }

  async function settle() {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
  }

  async function google(enabled: boolean) {
    convex.activeSubscriptions.find((s) => s.name === 'auth:googleSignInEnabled')?.emit(enabled);
    await settle();
  }

  const block = () => page.querySelector<HTMLElement>('[data-testid="continue-with-google"]');
  const googleButton = () =>
    [...page.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('Google'),
    ) ?? null;
  const alert = () => page.querySelector<HTMLElement>('#form-error');
  const alertTitle = () =>
    alert()?.querySelector('[data-slot="alert-title"]')?.textContent?.trim() ?? null;
  const alertDescription = () =>
    alert()?.querySelector('[data-slot="alert-description"]')?.textContent?.trim() ?? null;

  async function press() {
    googleButton()!.click();
    await settle();
  }

  const input = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const submitButton = () => page.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  function typeCredentials() {
    for (const [id, value] of [
      ['email', EMAIL],
      ['password', PASSWORD],
    ] as const) {
      input(id).value = value;
      input(id).dispatchEvent(new Event('input'));
    }
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('availability', () => {
    it('keeps the space hidden and inert while the answer loads, then shows the button below Sign in', async () => {
      await open();
      expect(block()?.classList.contains('invisible')).toBe(true);
      expect(block()?.hasAttribute('inert')).toBe(true);
      await google(true);
      expect(block()?.classList.contains('invisible')).toBe(false);
      expect(block()?.hasAttribute('inert')).toBe(false);
      expect(googleButton()?.textContent?.trim()).toBe(CONTINUE_WITH_GOOGLE);
      expect(googleButton()?.getAttribute('type')).toBe('button');
      const submit = page.querySelector('button[type="submit"]')!;
      expect(
        submit.compareDocumentPosition(googleButton()!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('shows no Google button when the deployment has no Google client', async () => {
      await open();
      await google(false);
      expect(block()).toBeNull();
      expect(googleButton()).toBeNull();
    });
  });

  describe('Continue with Google', () => {
    it('asks for Google with the validated returnTo and this tab’s nonce as callbackURL, sign-in with the returnTo as the error URL, and no sign-up request', async () => {
      await open();
      await google(true);
      await press();
      expect(client.socialSignIns).toEqual([
        {
          provider: 'google',
          callbackURL: withRecordedNonce('/leagues/x/register'),
          errorCallbackURL: '/sign-in?returnTo=%2Fleagues%2Fx%2Fregister',
        },
      ]);
      expect(alert()).toBeNull();
    });

    it('with an unsafe returnTo, returns to /app', async () => {
      await open('/sign-in?returnTo=%2F%2Fevil.example%2Fsteal');
      await google(true);
      await press();
      expect(client.socialSignIns[0]).toMatchObject({
        callbackURL: withRecordedNonce('/app'),
        errorCallbackURL: '/sign-in?returnTo=%2Fapp',
      });
    });

    it('shows its pending state at once and ignores a second press', async () => {
      await open();
      await google(true);
      client.holdSocial = true;
      googleButton()!.click();
      await harness.fixture.whenStable();
      expect(googleButton()?.textContent?.trim()).toBe('Opening Google…');
      expect(googleButton()?.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(googleButton());
      expect(
        page
          .querySelector('[data-testid="continue-with-google"] [role="status"]')
          ?.textContent?.trim(),
      ).toBe('Opening Google.');
      googleButton()!.click();
      await harness.fixture.whenStable();
      expect(client.socialSignIns).toHaveLength(1);
      client.releaseSocial();
      await settle();
    });

    it('offline, shows the offline alert with focus and sends nothing', async () => {
      await open();
      await google(true);
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      await settle();
      expect(googleButton()?.getAttribute('aria-disabled')).toBe('true');
      await press();
      expect(client.socialSignIns).toEqual([]);
      expect(alertDescription()).toBe(MESSAGES.offlineDescription);
      expect(document.activeElement).toBe(alert());
    });

    it('a refused request shows "Google sign-in didn\'t work. Try again." with focus', async () => {
      await open();
      await google(true);
      client.nextSocialError = { status: 500 };
      await press();
      expect(alertTitle()).toBe("Google sign-in didn't work.");
      expect(alertDescription()).toBe('Try again.');
      expect(document.activeElement).toBe(alert());
      expect(googleButton()?.textContent?.trim()).toBe(CONTINUE_WITH_GOOGLE);
    });

    it('a press that throws shows "Google sign-in didn\'t work. Try again." with focus, reaches no ErrorHandler, and leaves the form usable', async () => {
      const handleError = vi.fn();
      await open(undefined, [
        provideBrowserGlobalErrorListeners(),
        { provide: ErrorHandler, useValue: { handleError } },
      ]);
      await google(true);
      const pressed = vi.spyOn(
        harness.routeDebugElement!.componentInstance as { continueWithGoogle(): Promise<void> },
        'continueWithGoogle',
      );
      const restoreRandomUUID = removeRandomUUID();
      try {
        await press();
      } finally {
        restoreRandomUUID();
      }
      await expect(pressed.mock.results[0].value).resolves.toBeUndefined();
      expect(client.socialSignIns).toEqual([]);
      expect(alertTitle()).toBe("Google sign-in didn't work.");
      expect(alertDescription()).toBe('Try again.');
      expect(document.activeElement).toBe(alert());
      expect(googleButton()?.textContent?.trim()).toBe(CONTINUE_WITH_GOOGLE);
      expect(googleButton()?.hasAttribute('aria-disabled')).toBe(false);
      for (const field of [input('email'), input('password'), submitButton()]) {
        expect(field.disabled, field.id || field.type).toBe(false);
        expect(field.hasAttribute('aria-disabled'), field.id || field.type).toBe(false);
      }
      typeCredentials();
      submitButton().click();
      await settle();
      expect(client.signIns).toEqual([
        expect.objectContaining({ email: EMAIL, password: PASSWORD }),
      ]);
      expect(handleError).not.toHaveBeenCalled();
    });

    it('the per-IP limit shows the network alert', async () => {
      await open();
      await google(true);
      client.nextSocialError = { status: 429 };
      await press();
      expect(alertTitle()).toBe(MESSAGES.rateLimitedTitle);
      expect(alertDescription()).toBe(MESSAGES.rateLimitedDescription);
    });
  });

  describe('the return from Google with an error', () => {
    it('signup_disabled: "No account uses this Google address. Create one first." links to sign-up with returnTo', async () => {
      await open('/sign-in?returnTo=%2Fleagues%2Fx%2Fregister&error=signup_disabled');
      await google(true);
      expect(alert()?.getAttribute('role')).toBe('alert');
      expect(alertTitle()).toBe('No account uses this Google address.');
      expect(alertDescription()).toBe('Create one first.');
      const link = alert()!.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
      link.click();
      await settle();
      expect(TestBed.inject(Router).url).toBe('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
    });

    it('account_not_linked: "This email already has a password account. Sign in with your password."', async () => {
      await open('/sign-in?returnTo=%2Fapp&error=account_not_linked');
      expect(`${alertTitle()} ${alertDescription()}`).toBe(
        'This email already has a password account. Sign in with your password.',
      );
    });

    it('GOOGLE_EMAIL_NOT_VERIFIED: "Google has not verified this email address." offers another Google account or a password account', async () => {
      await open('/sign-in?returnTo=%2Fleagues%2Fx%2Fregister&error=GOOGLE_EMAIL_NOT_VERIFIED');
      await google(true);
      expect(alert()?.getAttribute('role')).toBe('alert');
      expect(alertTitle()).toBe('Google has not verified this email address.');
      expect(alertDescription()?.replace(/\s+/g, ' ')).toBe(
        'Use another Google account, or create an account with a password.',
      );
      const link = alert()!.querySelector('a')!;
      expect(link.textContent?.trim()).toBe('create an account with a password');
      expect(link.getAttribute('href')).toBe('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
      link.click();
      await settle();
      expect(TestBed.inject(Router).url).toBe('/sign-up?returnTo=%2Fleagues%2Fx%2Fregister');
    });

    it.each(['access_denied', 'ADULT_CONFIRMATION_REQUIRED', 'internal_server_error'])(
      '%s: "Google sign-in didn\'t work. Try again." and the next try keeps returnTo',
      async (error) => {
        await open(`/sign-in?returnTo=%2Fleagues%2Fx%2Fregister&error=${error}`);
        await google(true);
        expect(`${alertTitle()} ${alertDescription()}`).toBe(
          "Google sign-in didn't work. Try again.",
        );
        await press();
        expect(client.socialSignIns[0]).toMatchObject({
          callbackURL: withRecordedNonce('/leagues/x/register'),
          errorCallbackURL: '/sign-in?returnTo=%2Fleagues%2Fx%2Fregister',
        });
      },
    );

    it('with no error parameter shows no alert', async () => {
      await open();
      expect(alert()).toBeNull();
    });
  });

  describe('a wrong password', () => {
    async function wrongPassword() {
      typeCredentials();
      client.nextSignInError = { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' };
      submitButton().click();
      await settle();
    }

    it('with Google on, adds the Google hint to every incorrect answer', async () => {
      await open();
      await google(true);
      await wrongPassword();
      expect(alertTitle()).toBe(MESSAGES.incorrectTitle);
      expect(alertDescription()).toBe(
        'Check both and try again. If you signed up with Google, use Continue with Google.',
      );
    });

    it('with Google off, has no hint', async () => {
      await open();
      await google(false);
      await wrongPassword();
      expect(alertDescription()).toBe(MESSAGES.incorrectDescription);
    });
  });

  describe('opened from an invite', () => {
    it('keeps the invite token in sessionStorage, out of callbackURL, the request, and the page URL', async () => {
      await open('/sign-in?returnTo=%2Finvites%2Faccept');
      TestBed.inject(InviteTokenStore).save(INVITE_TOKEN);
      await google(true);
      await press();
      expect(client.socialSignIns).toEqual([
        {
          provider: 'google',
          callbackURL: withRecordedNonce('/invites/accept'),
          errorCallbackURL: '/sign-in?returnTo=%2Finvites%2Faccept',
        },
      ]);
      expect(JSON.stringify(client.socialSignIns)).not.toContain(INVITE_TOKEN);
      expect(TestBed.inject(Router).url).not.toContain(INVITE_TOKEN);
      expect(location.href).not.toContain(INVITE_TOKEN);
      expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBe(INVITE_TOKEN);
    });
  });
});
