import { test as base, type Page } from '@playwright/test';
import { TOKEN_PATH as TOKEN, tokensSettled } from './support/auth-tokens';
import { NOT_CROSS_ORIGIN_ISOLATED_WARNING } from './support/console-guard';
import { baseURL, LOCAL_BUILD_ONLY, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { stubNetlifyDrawer } from './support/netlify-drawer';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { newUser, type TestUser } from './support/users';
import { allowsSocketReset } from './support/webkit-socket-reset';
import { finishSignUp } from './support/session';

const STORE_KEY = 'better-auth_cookie';
const GET_SESSION = '/api/auth/get-session';

function authRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/auth/')) seen.push(pathname);
  });
  return seen;
}

const count = (seen: readonly string[], path: string) => seen.filter((p) => p === path).length;

async function storesSessionToken(page: Page): Promise<boolean> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), STORE_KEY);
  const parsed = JSON.parse(raw ?? '{}') as Record<string, { value?: string } | null>;
  return Object.entries(parsed).some(
    ([key, entry]) => key.includes('session_token') && !!entry?.value,
  );
}

const ACCOUNT_PATH = '/app/account';

async function signUp(page: Page, user: TestUser): Promise<void> {
  await page.goto(`/sign-up?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await page.locator('#name').fill(user.name);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
  await page.getByRole('button', { name: /Create account/ }).click();
  await finishSignUp(page, user);
}

const panel = (page: Page) => page.getByRole('region', { name: 'Your details' });

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
}

test.describe('auth session store', () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('signed in, a reload asks get-session and stays signed in; after sign-out no request is made', async ({
    page,
  }) => {
    const user = newUser('Reload');
    const firstTokens = tokensSettled(page);
    await signUp(page, user);
    await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
    await expect(panel(page)).toContainText(user.name);
    await firstTokens;

    const seen = authRequests(page);
    const reloadTokens = tokensSettled(page);
    await page.reload();
    await expect(panel(page)).toContainText(user.name);
    await reloadTokens;
    expect(count(seen, GET_SESSION)).toBe(1);
    // Two token requests: the first, and the fresh one the Convex client asks for once the server
    // confirms it.
    expect(count(seen, TOKEN)).toBe(2);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${baseURL}/`);
    expect(await storesSessionToken(page)).toBe(false);
    // The sign-out response stores an empty session token; the session store's refetch removes it.
    await settle(page);
    // The key may still be present after sign-out, so its presence is not the test.
    expect(await page.evaluate((key) => localStorage.getItem(key) !== null, STORE_KEY)).toBe(true);

    seen.length = 0;
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Find your next game' }),
    ).toBeVisible();
    await settle(page);
    await page.goto('/app');
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    await settle(page);
    expect(seen).toEqual([]);
  });
});

/**
 * Failure injection: an aborted request logs a resource error that the console fixture would
 * report, so these use the plain `test` and check page and console errors themselves.
 */
base.describe('auth token failures', () => {
  base.beforeEach(async ({ context }) => {
    if (!remoteBaseUrl) return;
    await stubNetlifyDrawer(context);
    await holdServiceWorkerRegistration(context);
  });

  for (const failure of ['network', 'http-500', 'forged-token'] as const) {
    base(
      `a ${failure} token request never authenticates Convex and raises no page error`,
      async ({ page, browserName }, testInfo) => {
        const pageErrors: string[] = [];
        const consoleErrors: { type: string; text: string }[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        page.on('console', (message) => {
          if (message.type() === 'error' || message.type() === 'warning') {
            consoleErrors.push({ type: message.type(), text: message.text() });
          }
        });
        const user = newUser('TokenFail');
        const meAnswers: unknown[] = [];
        page.on('websocket', (socket) => {
          socket.on('framereceived', ({ payload }) => {
            const text = typeof payload === 'string' ? payload : payload.toString();
            if (text.includes('"Transition"') && text.includes(user.name)) meAnswers.push(text);
          });
        });

        const firstTokens = tokensSettled(page);
        await signUp(page, user);
        await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
        await expect(panel(page)).toContainText(user.name);
        await firstTokens;
        meAnswers.length = 0;
        consoleErrors.length = 0;

        let tokenRequests = 0;
        await page.route(
          (url) => url.pathname === TOKEN,
          async (route) => {
            tokenRequests += 1;
            if (failure === 'network') return route.abort('failed');
            const headers = {
              'access-control-allow-origin': new URL(baseURL).origin,
              'access-control-allow-credentials': 'true',
              'content-type': 'application/json',
            };
            if (failure === 'http-500') {
              return route.fulfill({ status: 500, headers, body: '{"message":"boom"}' });
            }
            const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
            const token = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ sub: 'x', iss: 'x', aud: 'convex', exp: 4102444800 })}.c2ln`;
            return route.fulfill({ status: 200, headers, body: JSON.stringify({ token }) });
          },
        );

        await page.reload();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Account settings' }),
        ).toBeVisible();
        await expect.poll(() => tokenRequests).toBeGreaterThanOrEqual(1);
        // Give the Convex client time to authenticate if it were going to.
        await page.waitForTimeout(3_000);
        await expect(page.getByRole('main')).not.toContainText(user.name);
        expect(meAnswers).toEqual([]);
        expect(pageErrors).toEqual([]);
        const socketResets = consoleErrors.filter((message) =>
          allowsSocketReset({ failure, browserName, ...message }),
        );
        if (socketResets.length > 0) {
          testInfo.annotations.push({
            type: 'webkit-socket-reset',
            description: String(socketResets.length),
          });
          console.log(`webkit-socket-reset: dropped ${socketResets.length}`);
        }
        const unexpected = consoleErrors
          .filter((message) => !socketResets.includes(message))
          .map(({ type, text }) => `${type}: ${text}`)
          .filter(
            (text) =>
              text !== `warning: ${NOT_CROSS_ORIGIN_ISOLATED_WARNING}` &&
              !text.includes('Failed to load resource') &&
              !(failure === 'forged-token' && /authentication|auth token|Auth/i.test(text)),
          );
        expect(unexpected).toEqual([]);
      },
    );
  }
});

test.describe('auth session store: edge cases', () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('a token request in flight at sign-out never authenticates Convex, even after another user signs in', async ({
    page,
  }) => {
    test.skip(!!remoteBaseUrl, LOCAL_BUILD_ONLY);
    const alice = newUser('HeldAlice');
    const bob = newUser('HeldBob');
    const first = tokensSettled(page);
    await signUp(page, alice);
    await expect(panel(page)).toContainText(alice.name);
    await first;

    // Holds the Convex client's forced refresh, with Alice's real token in it, until Bob has signed
    // in.
    let intercepted = 0;
    let heldToken = '';
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    let markHeld: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (markHeld = resolve));
    let markDone: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (markDone = resolve));
    await page.route(
      (url) => url.pathname === TOKEN,
      async (route) => {
        intercepted += 1;
        if (intercepted !== 2) return route.continue();
        const response = await route.fetch();
        heldToken = ((await response.json()) as { token: string }).token;
        markHeld();
        await released;
        await route.fulfill({ response });
        markDone();
      },
    );
    const authFramesAfterRelease: string[] = [];
    let afterRelease = false;
    const aliceAnswers: string[] = [];
    let afterSignOut = false;
    page.on('websocket', (socket) => {
      socket.on('framesent', ({ payload }) => {
        const text = typeof payload === 'string' ? payload : payload.toString();
        if (afterRelease && text.includes('"Authenticate"')) authFramesAfterRelease.push(text);
      });
      socket.on('framereceived', ({ payload }) => {
        const text = typeof payload === 'string' ? payload : payload.toString();
        if (afterSignOut && text.includes(alice.name)) aliceAnswers.push(text);
      });
    });

    await page.reload();
    await expect(panel(page)).toContainText(alice.name);
    await held;
    expect(heldToken).not.toBe('');

    afterSignOut = true;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${baseURL}/`);

    // Client-side navigation keeps this document, so the held request stays in flight.
    await page.evaluate(() => {
      history.pushState(null, '', '/sign-up?returnTo=%2Fapp%2Faccount');
      dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await page.locator('#name').fill(bob.name);
    await page.locator('#email').fill(bob.email);
    await page.locator('#password').fill(bob.password);
    await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
    await page.getByRole('button', { name: /Create account/ }).click();
    await finishSignUp(page, bob);
    await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
    await expect(panel(page)).toContainText(bob.name);
    expect(intercepted).toBeGreaterThanOrEqual(3);

    afterRelease = true;
    release();
    await done;
    await page.waitForTimeout(3_000);
    await expect(panel(page)).toContainText(bob.name);
    expect(aliceAnswers).toEqual([]);
    expect(authFramesAfterRelease.filter((frame) => frame.includes(heldToken))).toEqual([]);
  });
});

base.describe('auth token failures: a slow token request', () => {
  base.beforeEach(async ({ context }) => {
    if (!remoteBaseUrl) return;
    await stubNetlifyDrawer(context);
    await holdServiceWorkerRegistration(context);
  });

  for (const failure of ['network', 'http-500'] as const) {
    base(
      `a slow ${failure} token request is shared by both setAuth calls and never authenticates Convex`,
      async ({ page }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        const user = newUser('SlowFail');
        const first = tokensSettled(page);
        await signUp(page, user);
        await expect(panel(page)).toContainText(user.name);
        await first;

        const starts: number[] = [];
        await page.route(
          (url) => url.pathname === TOKEN,
          async (route) => {
            starts.push(Date.now());
            // Slow enough that the Convex client's second setAuth call starts while it waits.
            await new Promise((resolve) => setTimeout(resolve, 1_500));
            if (failure === 'network') return route.abort('failed');
            return route.fulfill({
              status: 500,
              headers: {
                'access-control-allow-origin': new URL(baseURL).origin,
                'access-control-allow-credentials': 'true',
                'content-type': 'application/json',
              },
              body: '{"message":"boom"}',
            });
          },
        );
        await page.reload();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Account settings' }),
        ).toBeVisible();
        await page.waitForTimeout(5_000);
        await expect(page.getByRole('main')).not.toContainText(user.name);
        // Both setAuth calls share the first (slow) request; the forced refetch after a null token
        // is the second. Unshared, the first two would start together.
        expect(starts).toHaveLength(2);
        expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1_400);
        expect(pageErrors).toEqual([]);
      },
    );
  }
});
