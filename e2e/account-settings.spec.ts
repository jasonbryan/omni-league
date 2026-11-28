import type { Page } from '@playwright/test';
import { checkReflow, expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { refuseSocket } from './support/refuse-socket';
import { signUp } from './support/session';
import { screenshot } from './support/screenshot';
import { seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';
import { homeHeading } from './support/home';

const LOCAL_ONLY = 'seeds a tenant or a user on the local Convex backend';
const ACCOUNT_PATH = '/app/account';
const SIGN_OUT_PATH = '/api/auth/sign-out';
const TOUCH_TARGET = 44;
const STORE_KEY = 'better-auth_cookie';
const SESSION_TOKEN = 'better-auth.session_token';
const OFFLINE_LINE = "Your details show when you're connected.";
const SOCKET_WAIT_MS = 5_000;
const RECONNECT_WAIT_MS = 10_000;
const NARROWEST_VIEWPORT = { width: 320, height: 640 };

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;
type Forced = 'failure' | 'no-row' | 'real';

interface Modification {
  type: string;
  queryId: number;
  udfPath?: string;
  errorMessage?: string;
  value?: unknown;
}

// Rewrites the server's answers to users.me, so the page sees a failed query or a missing users row.
async function forceMeAnswer(page: Page): Promise<(forced: Forced) => void> {
  let forced: Forced = 'failure';
  await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
    const server = ws.connectToServer();
    const meQueries = new Set<number>();
    ws.onMessage((message) => {
      const sent = JSON.parse(String(message)) as { modifications?: Modification[] };
      for (const change of sent.modifications ?? []) {
        if (change.type === 'Add' && change.udfPath === 'users:me') meQueries.add(change.queryId);
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const received = JSON.parse(String(message)) as { modifications?: Modification[] };
      if (forced === 'real' || !received.modifications) {
        ws.send(message);
        return;
      }
      received.modifications = received.modifications.map((change) => {
        if (change.type !== 'QueryUpdated' || !meQueries.has(change.queryId)) return change;
        return forced === 'failure'
          ? { ...change, type: 'QueryFailed', errorMessage: 'forced failure', value: undefined }
          : { ...change, value: null };
      });
      ws.send(JSON.stringify(received));
    });
  });
  return (next) => {
    forced = next;
  };
}

const signOutButton = (page: Page) => page.getByRole('button', { name: /^Sign out|Signing out/ });
const details = (page: Page) => page.getByRole('region', { name: 'Your details' });
// The slim bar below 1024px and the sidebar's account row from it: one is hidden at either width.
const accountLink = (page: Page) => page.getByRole('link', { name: /^Account settings: / });

async function openAccountSettings(page: Page, name: string): Promise<void> {
  await page.goto(ACCOUNT_PATH);
  await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();
  await expect(details(page)).toContainText(name);
}

test.describe('account settings', () => {
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('shows the title, the h1, the name and email, and Sign out', async ({ page }, testInfo) => {
    const user = { ...newUser(), name: 'Maya Okafor' };
    await signUp(page, user);
    await openAccountSettings(page, user.name);

    await expect(page).toHaveTitle('Account settings | Omni League');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(details(page)).toContainText(user.email);
    await expect(signOutButton(page)).toHaveText('Sign out');
    await screenshot(page, testInfo, 'account-settings');
  });

  test('passes axe at the viewport width, 44px Sign out on touch screens, and no horizontal scroll at 320px', async ({
    page,
  }) => {
    const user = newUser('Axe');
    await signUp(page, user);
    await openAccountSettings(page, user.name);
    await expectAccessible(page);

    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    if (coarse) {
      const box = await signOutButton(page).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_TARGET);
    }

    await page.setViewportSize(NARROWEST_VIEWPORT);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('the account link inside the app opens it, and on a public page the top bar link still opens /app', async ({
    page,
  }) => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);
    const user = newUser('Link');
    const tenant = await seedTenant();
    await signUp(page, user);
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(accountLink(page)).toHaveAccessibleName(
      new RegExp(`^Account settings: ${user.name}`),
    );
    await expect(accountLink(page)).not.toHaveAttribute('aria-current');

    await accountLink(page).click();
    await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
    await expect(page).toHaveTitle('Account settings | Omni League');
    await expect(accountLink(page)).toHaveAttribute('aria-current', 'page');

    await page.goto(tenant.path);
    await expect(page.locator('header a[href="/app"]')).toHaveAccessibleName(
      `Account: ${user.name}`,
    );
  });

  test('/app is Home, with no Sign out', async ({ page }) => {
    await signUp(page, newUser('Home'));
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(page).toHaveTitle('Home | Omni League');
    await expect(homeHeading(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  });

  test.describe('when users.me does not give the details', () => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);

    for (const [forced, title] of [
      ['failure', 'fails'],
      ['no-row', 'finds no users row'],
    ] as const) {
      test(`shows the alert when it ${title}, keeps Sign out, and Try again reloads and recovers`, async ({
        page,
      }, testInfo) => {
        const user = newUser('Retry');
        await signUp(page, user);
        const force = await forceMeAnswer(page);
        force(forced);
        await page.goto(ACCOUNT_PATH);

        const alert = page.getByRole('alert');
        await expect(alert).toContainText('Your account details could not be loaded.');
        await expect(details(page)).not.toContainText(user.email);
        await expect(signOutButton(page)).toBeVisible();
        const tryAgain = alert.getByRole('link', { name: 'Try again' });
        await expect(tryAgain).toHaveAttribute('href', ACCOUNT_PATH);
        await screenshot(page, testInfo, `account-settings-${forced}`);

        force('real');
        await page.evaluate(
          () => ((window as Window & { sameDocument?: boolean }).sameDocument = true),
        );
        await tryAgain.click();
        await expect(details(page)).toContainText(user.email);
        await expect(page.getByRole('alert')).toHaveCount(0);
        expect(
          await page.evaluate(() => (window as Window & { sameDocument?: boolean }).sameDocument),
        ).toBeUndefined();
      });
    }
  });

  test.describe('offline with no answer from users.me', () => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);

    const storedToken = (page: Page) =>
      page.evaluate(
        ([key, token]) => {
          const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
            string,
            { value?: string } | null
          >;
          return parsed[token]?.value ?? '';
        },
        [STORE_KEY, SESSION_TOKEN],
      );

    async function openOffline(
      page: Page,
      consoleGuard: { logMessages: readonly string[] },
    ): Promise<Awaited<ReturnType<typeof refuseSocket>>> {
      const socket = await refuseSocket(page);
      await page.goto(ACCOUNT_PATH);
      await expect
        .poll(() =>
          consoleGuard.logMessages.some((message) => message.startsWith('Attempting reconnect')),
        )
        .toBe(true);
      return socket;
    }

    test('shows the line in place of the details skeleton, keeps the page and Sign out, and shows the details when the socket returns', async ({
      page,
      consoleGuard,
    }, testInfo) => {
      const user = newUser('Offline');
      await signUp(page, user);
      await expect(page).toHaveURL(`${baseURL}/app`);
      const socket = await openOffline(page, consoleGuard);

      await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();
      await expect(details(page).getByText('Loading your account details.')).toBeAttached();

      await page.clock.fastForward(SOCKET_WAIT_MS);
      await expect(details(page).getByRole('heading', { name: 'Your details' })).toBeVisible();
      await expect(details(page).getByText(OFFLINE_LINE)).toBeVisible();
      await expect(details(page).locator('ng-icon[name="lucideWifiOff"]')).toBeVisible();
      await expect(details(page).locator('[data-slot="skeleton"], [hlmSkeleton]')).toHaveCount(0);
      await expect(page.getByText('Loading your account details.')).toHaveCount(0);
      await expect(signOutButton(page)).toBeVisible();
      await expectAccessible(page);
      await screenshot(page, testInfo, 'account-settings-offline');

      const viewport = page.viewportSize()!;
      await page.setViewportSize(NARROWEST_VIEWPORT);
      expect((await checkReflow(page)).passed, 'no horizontal scroll at 320px').toBe(true);
      await page.setViewportSize(viewport);

      socket.refuse = false;
      await page.clock.fastForward(RECONNECT_WAIT_MS);
      await expect(details(page)).toContainText(user.name);
      await expect(details(page)).toContainText(user.email);
      await expect(details(page).getByText(OFFLINE_LINE)).toHaveCount(0);
    });

    test('Sign out removes the stored token and goes to /, and a reload of /app lands on sign-in', async ({
      page,
      consoleGuard,
    }) => {
      await signUp(page, newUser('OfflineOut'));
      await expect(page).toHaveURL(`${baseURL}/app`);
      await openOffline(page, consoleGuard);
      await page.clock.fastForward(SOCKET_WAIT_MS);
      await expect(details(page).getByText(OFFLINE_LINE)).toBeVisible();
      expect(await storedToken(page)).not.toBe('');

      await signOutButton(page).click();
      await expect(page).toHaveURL(`${baseURL}/`);
      await expect.poll(() => storedToken(page)).toBe('');

      await page.goto('/app');
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    });
  });

  test.describe('signed out', VIEWPORT_AGNOSTIC, () => {
    test('opening it redirects to sign-in with returnTo', async ({ page }) => {
      await page.goto(ACCOUNT_PATH);
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp%2Faccount`);
    });
  });

  test.describe('Sign out', VIEWPORT_AGNOSTIC, () => {
    test('ends the session and goes to /; Back and a reload of /app land on sign-in', async ({
      page,
    }) => {
      const user = newUser('Out');
      await signUp(page, user);
      await openAccountSettings(page, user.name);

      const signedOut = page.waitForResponse((r) => r.url().endsWith(SIGN_OUT_PATH));
      await signOutButton(page).click();
      expect((await signedOut).ok()).toBe(true);
      await expect(page).toHaveURL(`${baseURL}/`);
      await expect(page.getByRole('heading', { level: 1, name: 'Omni League' })).toBeVisible();
      await expect(page.locator('header a[href^="/sign-in"]')).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp%2Faccount`);

      await page.goto('/app');
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    });

    test('reads "Signing out…" while the request is pending', async ({ page }) => {
      const user = newUser('Pending');
      await signUp(page, user);
      await openAccountSettings(page, user.name);

      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(
        (url) => url.pathname === SIGN_OUT_PATH,
        async (route) => {
          await held;
          await route.continue();
        },
      );
      await signOutButton(page).click();
      await expect(signOutButton(page)).toHaveText('Signing out…');
      await expect(signOutButton(page)).toHaveAttribute('aria-disabled', 'true');
      release();
      await expect(page).toHaveURL(`${baseURL}/`);
    });

    test.describe('when the request is refused', () => {
      test.use({ expectedFailedRequests: [{ status: 500, path: SIGN_OUT_PATH }] });

      test('still signs this browser out and goes to /', async ({ page }) => {
        const user = newUser('Failing');
        await signUp(page, user);
        await openAccountSettings(page, user.name);

        await page.route(
          (url) => url.pathname === SIGN_OUT_PATH,
          (route) =>
            route.fulfill({
              status: 500,
              headers: {
                'access-control-allow-origin': new URL(baseURL).origin,
                'access-control-allow-credentials': 'true',
                'content-type': 'application/json',
              },
              body: '{"message":"boom"}',
            }),
        );
        await signOutButton(page).click();
        await expect(page).toHaveURL(`${baseURL}/`);

        await page.goto('/app');
        await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
      });
    });
  });

  test('a second user who signs in right after sees their own name and email, never the first', async ({
    page,
  }) => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);
    const alice = newUser('Alice');
    const bob = await seedUser(newUser('Bob'));
    await signUp(page, alice);
    await openAccountSettings(page, alice.name);
    await expect(details(page)).toContainText(alice.email);

    await signOutButton(page).click();
    await expect(page).toHaveURL(`${baseURL}/`);

    // Client-side navigation from here keeps this document, so the observer sees every state the page shows.
    await page.evaluate(
      ([name, email]) => {
        const win = window as Window & { aliceShown?: boolean };
        win.aliceShown = false;
        new MutationObserver(() => {
          const text = document.body.textContent ?? '';
          if (text.includes(name) || text.includes(email)) win.aliceShown = true;
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
      },
      [alice.name, alice.email],
    );

    await page.locator('header a[href^="/sign-in"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    const tokens = tokensSettled(page);
    await page.locator('#email').fill(bob.email);
    await page.locator('#password').fill(bob.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(`${baseURL}/app`);
    await tokens;

    await accountLink(page).click();
    await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
    await expect(details(page)).toContainText(bob.name);
    await expect(details(page)).toContainText(bob.email);
    await expect(details(page)).not.toContainText(alice.name);
    expect(
      await page.evaluate(() => (window as Window & { aliceShown?: boolean }).aliceShown),
    ).toBe(false);
  });
});
