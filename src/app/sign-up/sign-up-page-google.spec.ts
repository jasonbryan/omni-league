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
import { CONTINUE_WITH_GOOGLE } from '../sign-in/continue-with-google';
import { MESSAGES, SignUpPage } from './sign-up-page';

@Component({ template: 'elsewhere' })
class Elsewhere {}

const INVITE_TOKEN = 'inviteToken_0123456789';
const NAME = 'Maya Okafor';
const EMAIL = 'maya.okafor@example.com';
const PASSWORD = 'sandbar sunset spike 2026';

const ROUTES: Routes = [
  { path: 'sign-up', component: SignUpPage, canActivate: [redirectSignedIn] },
  { path: 'sign-in', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: '', component: Elsewhere },
];

describe('SignUpPage with Google', () => {
  let client: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(
    url = '/sign-up?returnTo=%2Fleagues%2Fx%2Fregister',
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

  const checkbox = () => page.querySelector<HTMLButtonElement>('#adult')!;
  const googleButton = () =>
    [...page.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('Google'),
    ) ?? null;
  const alert = () => page.querySelector<HTMLElement>('#form-error');
  const slot = (name: string) =>
    alert()?.querySelector(`[data-slot="alert-${name}"]`)?.textContent?.trim() ?? '';
  const alertText = () => (alert() ? `${slot('title')} ${slot('description')}` : null);
  const error = (id: string) => page.querySelector(`#${id}-error`)?.textContent?.trim() ?? null;

  async function tickAdult() {
    checkbox().click();
    await settle();
  }

  async function press() {
    googleButton()!.click();
    await settle();
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows no Google button when the deployment has no Google client', async () => {
    await open();
    await google(false);
    expect(googleButton()).toBeNull();
  });

  it('shows Continue with Google below Create account when it has one', async () => {
    await open();
    await google(true);
    expect(googleButton()?.textContent?.trim()).toBe(CONTINUE_WITH_GOOGLE);
    const submit = page.querySelector('button[type="submit"]')!;
    expect(
      submit.compareDocumentPosition(googleButton()!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('without the 18+ box ticked: no redirect, the box shows the adult error and takes focus', async () => {
    await open();
    await google(true);
    await press();
    expect(client.socialSignIns).toEqual([]);
    expect(error('adult')).toBe(MESSAGES.adult);
    expect(checkbox().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(checkbox());
    expect(error('name')).toBeNull();
    expect(error('email')).toBeNull();
    expect(error('password')).toBeNull();
  });

  it('with the box ticked: asks for a Google sign-up with the 18+ confirmation, and the returnTo with this tab’s nonce', async () => {
    await open();
    await google(true);
    await tickAdult();
    await press();
    expect(client.socialSignIns).toEqual([
      {
        provider: 'google',
        callbackURL: withRecordedNonce('/leagues/x/register'),
        errorCallbackURL: '/sign-in?returnTo=%2Fleagues%2Fx%2Fregister',
        requestSignUp: true,
        additionalData: { adultConfirmed: true },
      },
    ]);
    expect(alert()).toBeNull();
  });

  it('offline: the offline alert takes focus and nothing is sent', async () => {
    await open();
    await google(true);
    await tickAdult();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    TestBed.tick();
    await settle();
    await press();
    expect(client.socialSignIns).toEqual([]);
    expect(alertText()).toContain(MESSAGES.offlineDescription);
    expect(document.activeElement).toBe(alert());
  });

  it('the per-IP limit says Google sign-ins came from this network', async () => {
    await open();
    await google(true);
    await tickAdult();
    client.nextSocialError = { status: 429 };
    await press();
    expect(alertText()).toBe(
      `${MESSAGES.rateLimitedTitle} ${MESSAGES.googleRateLimitedDescription}`,
    );
    expect(document.activeElement).toBe(alert());
  });

  it('any other refusal shows the sign-up alert', async () => {
    await open();
    await google(true);
    await tickAdult();
    client.nextSocialError = { status: 500 };
    await press();
    expect(alertText()).toBe(`${MESSAGES.unexpectedTitle} ${MESSAGES.unexpectedDescription}`);
  });

  it('a press that throws shows the sign-up alert with focus, reaches no ErrorHandler, and leaves the form usable', async () => {
    const handleError = vi.fn();
    await open(undefined, [
      provideBrowserGlobalErrorListeners(),
      { provide: ErrorHandler, useValue: { handleError } },
    ]);
    await google(true);
    await tickAdult();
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
    expect(alertText()).toBe(`${MESSAGES.unexpectedTitle} ${MESSAGES.unexpectedDescription}`);
    expect(document.activeElement).toBe(alert());
    expect(googleButton()?.textContent?.trim()).toBe(CONTINUE_WITH_GOOGLE);
    expect(googleButton()?.hasAttribute('aria-disabled')).toBe(false);
    const fields = ['name', 'email', 'password'].map((id) =>
      page.querySelector<HTMLInputElement>(`#${id}`)!,
    );
    const submit = page.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    for (const field of [...fields, submit]) {
      expect(field.disabled, field.id || field.type).toBe(false);
      expect(field.hasAttribute('aria-disabled'), field.id || field.type).toBe(false);
    }
    for (const [field, value] of fields.map(
      (field, i) => [field, [NAME, EMAIL, PASSWORD][i]] as const,
    )) {
      field.value = value;
      field.dispatchEvent(new Event('input'));
    }
    submit.click();
    await settle();
    expect(client.signUps).toEqual([
      expect.objectContaining({
        name: NAME,
        email: EMAIL,
        password: PASSWORD,
        adultConfirmed: true,
      }),
    ]);
    expect(handleError).not.toHaveBeenCalled();
  });

  it('from an invite, keeps the token in sessionStorage and out of callbackURL and the page URL', async () => {
    await open('/sign-up?returnTo=%2Finvites%2Faccept');
    TestBed.inject(InviteTokenStore).save(INVITE_TOKEN);
    await google(true);
    await tickAdult();
    await press();
    expect(client.socialSignIns[0]).toMatchObject({
      callbackURL: withRecordedNonce('/invites/accept'),
      errorCallbackURL: '/sign-in?returnTo=%2Finvites%2Faccept',
    });
    expect(JSON.stringify(client.socialSignIns)).not.toContain(INVITE_TOKEN);
    expect(TestBed.inject(Router).url).not.toContain(INVITE_TOKEN);
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBe(INVITE_TOKEN);
  });
});
