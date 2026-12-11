import { test as base, type Page } from '@playwright/test';
import { TOKEN_PATH as TOKEN, tokensSettled } from './support/auth-tokens';
import { NOT_CROSS_ORIGIN_ISOLATED_WARNING } from './support/console-guard';
import { baseURL, LOCAL_BUILD_ONLY, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { stubNetlifyDrawer } from './support/netlify-drawer';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { keysHoldingPersonalData } from './support/stored-personal-data';
import { seedTenant } from './support/tenant';
import { newUser, type TestUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';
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

test.describe('auth session store', VIEWPORT_AGNOSTIC, () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('an anonymous visitor makes no get-session or token request on any page', async ({
    page,
  }) => {
    const seen = authRequests(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Omni League' })).toBeVisible();
    await settle(page);
    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await settle(page);
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await settle(page);
    await page.goto('/app');
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    await settle(page);
    expect(seen).toEqual([]);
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
    await expect(page.getByRole('heading', { level: 1, name: 'Omni League' })).toBeVisible();
    await settle(page);
    await page.goto('/app');
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    await settle(page);
    expect(seen).toEqual([]);
  });

  test('a signed-in account leaves no name or email in localStorage, only the session token', async ({
    page,
  }) => {
    const user = newUser('NoPersonalData');
    const firstTokens = tokensSettled(page);
    await signUp(page, user);
    await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
    await expect(panel(page)).toContainText(user.name);
    await firstTokens;
    await settle(page);

    const reloadTokens = tokensSettled(page);
    await page.reload();
    await expect(panel(page)).toContainText(user.name);
    await reloadTokens;
    await settle(page);

    expect(await keysHoldingPersonalData(page, user)).toEqual([]);
    expect(await storesSessionToken(page)).toBe(true);
  });

  test('an expired stored session token is signed out with no request', async ({ page }) => {
    await page.goto('/');
    await page.evaluate((key) => {
      const expired = { value: 'expired.token', expires: '2000-01-01T00:00:00.000Z' };
      localStorage.setItem(key, JSON.stringify({ 'better-auth.session_token': expired }));
    }, STORE_KEY);
    const seen = authRequests(page);
    await page.goto('/app');
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    await settle(page);
    expect(seen).toEqual([]);
  });

  test('an unknown stored session token is asked about, ends signed out, and is removed', async ({
    page,
  }) => {
    await page.goto('/');
    await page.evaluate((key) => {
      const forged = { value: 'forged-token.forged-signature', expires: null };
      localStorage.setItem(key, JSON.stringify({ 'better-auth.session_token': forged }));
    }, STORE_KEY);
    const seen = authRequests(page);
    await page.goto('/app');
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
    await settle(page);
    // The server clears the unknown token, which changes the stored value; the crossDomain plugin
    // then notifies the session signal, so a second get-session may follow.
    expect(count(seen, GET_SESSION)).toBeGreaterThanOrEqual(1);
    expect(count(seen, GET_SESSION)).toBeLessThanOrEqual(2);
    expect(count(seen, TOKEN)).toBe(0);
    expect(await storesSessionToken(page)).toBe(false);
  });

  for (const raw of [
    'not json',
    '[]',
    '"text"',
    '{}',
    '{"better-auth.session_token":{}}',
    'null',
    '{"better-auth.session_token":null}',
  ]) {
    test(`a malformed store value ${raw} is signed out and the guard answers`, async ({ page }) => {
      await page.goto('/');
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [STORE_KEY, raw]);
      await page.goto('/app');
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
      await settle(page);
    });
  }
});

/**
 * Failure injection: an aborted request logs a resource error that the console fixture would
 * report, so these use the plain `test` and check page and console errors themselves.
 */
base.describe('auth token failures', VIEWPORT_AGNOSTIC, () => {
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

test.describe('auth session store: edge cases', VIEWPORT_AGNOSTIC, () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  for (const raw of [
    '',
    'true',
    '0',
    '{"better-auth.session_token":"text"}',
    '{"better-auth.session_token":[]}',
    '{"better-auth.session_token":{"value":null}}',
    '{"better-auth.session_token":{"value":""}}',
    '{"better-auth.session_token":{"value":123,"expires":null}}',
    '{"better-auth.session_token":{"value":"forged","expires":"not a date"}}',
    '{"other":null,"better-auth.session_token":{"value":"forged","expires":null}}',
    `"${'x'.repeat(100_000)}"`,
  ]) {
    test(`a corrupt store value ${raw.slice(0, 80)} is signed out and the guard answers`, async ({
      page,
    }) => {
      await page.goto('/');
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [STORE_KEY, raw]);
      const seen = authRequests(page);
      await page.goto('/app');
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp`);
      await settle(page);
      expect(count(seen, TOKEN)).toBe(0);
      expect(count(seen, GET_SESSION)).toBeLessThanOrEqual(2);
    });
  }

  for (const raw of ['null', '{"better-auth.session_token":null}', '{"a":null}']) {
    test(`with the store value ${raw}, a public live query still gets its data`, async ({
      page,
    }) => {
      test.skip(!!remoteBaseUrl, LOCAL_BUILD_ONLY);
      const tenant = await seedTenant({ name: 'Corrupt Store' });
      const answers: string[] = [];
      page.on('websocket', (socket) => {
        socket.on('framereceived', ({ payload }) => {
          const text = typeof payload === 'string' ? payload : payload.toString();
          if (text.includes('"Transition"') && text.includes(tenant.name)) answers.push(text);
        });
      });
      await page.goto('/');
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [STORE_KEY, raw]);
      await page.goto(tenant.path);
      await expect(page.getByRole('heading', { level: 1, name: tenant.name })).toBeVisible();
      await expect.poll(() => answers.length, { timeout: 8_000 }).toBeGreaterThan(0);
    });
  }

  test('every signed-in load makes exactly 2 token requests, one after the other', async ({
    page,
  }) => {
    const user = newUser('TwoTokens');
    const first = tokensSettled(page);
    await signUp(page, user);
    await expect(panel(page)).toContainText(user.name);
    await first;

    const events: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === TOKEN) events.push('start');
    });
    page.on('requestfinished', (r) => {
      if (new URL(r.url()).pathname === TOKEN) events.push('end');
    });
    page.on('requestfailed', (r) => {
      if (new URL(r.url()).pathname === TOKEN) events.push('failed');
    });
    for (const load of [
      () => page.reload(),
      () => page.goto('/'),
      () => page.goto(ACCOUNT_PATH),
      () => page.reload(),
      () => page.goto(`/sign-up?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`),
    ]) {
      events.length = 0;
      await load();
      // Waits for a spell in which a third request would show: on a preview, the server's
      // confirmation of the first token can take more than a second.
      await expect.poll(() => events.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(4);
      await page.waitForTimeout(1_500);
      expect(events).toEqual(['start', 'end', 'start', 'end']);
    }
  });

  test('several tabs that load at once each make exactly 2 token requests', async ({
    context,
    page,
  }) => {
    const user = newUser('Tabs');
    const first = tokensSettled(page);
    await signUp(page, user);
    await expect(panel(page)).toContainText(user.name);
    await first;

    const tabs = await Promise.all(Array.from({ length: 4 }, () => context.newPage()));
    const perTab = tabs.map((tab) => ({ tab, seen: authRequests(tab) }));
    await Promise.all(perTab.map(({ tab }) => tab.goto(ACCOUNT_PATH)));
    await Promise.all(perTab.map(({ tab }) => expect(panel(tab)).toContainText(user.name)));
    for (const { seen } of perTab) {
      await expect.poll(() => count(seen, TOKEN), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    }
    await page.waitForTimeout(1_500);
    for (const { seen } of perTab) expect(count(seen, TOKEN)).toBe(2);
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

base.describe('auth token failures: a slow token request', VIEWPORT_AGNOSTIC, () => {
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

test.describe('auth token refresh', VIEWPORT_AGNOSTIC, () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  // The second token request of a signed-in load is the Convex client's forced refresh
  // (forceRefreshToken: true). A cache that answered it would make one request, and the client
  // would never authenticate with a fresh token.
  test('the forced refresh makes its own request, and Convex authenticates with its token', async ({
    page,
  }) => {
    const user = newUser('Refresh');
    const first = tokensSettled(page);
    await signUp(page, user);
    await expect(panel(page)).toContainText(user.name);
    await first;

    const tokens: string[] = [];
    page.on('response', async (response) => {
      if (new URL(response.url()).pathname !== TOKEN || response.status() !== 200) return;
      tokens.push(((await response.json()) as { token: string }).token);
    });
    const authenticated: string[] = [];
    page.on('websocket', (socket) => {
      socket.on('framesent', ({ payload }) => {
        const text = typeof payload === 'string' ? payload : payload.toString();
        if (!text.includes('"Authenticate"')) return;
        const message = JSON.parse(text) as { value?: string };
        if (message.value) authenticated.push(message.value);
      });
    });
    const settled = tokensSettled(page);
    await page.reload();
    await expect(panel(page)).toContainText(user.name);
    await settled;
    await expect.poll(() => tokens.length).toBe(2);
    await expect.poll(() => authenticated.at(-1)).toBe(tokens[1]);
  });
});
