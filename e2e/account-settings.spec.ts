import type { Page } from '@playwright/test';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { refuseSocket } from './support/refuse-socket';
import { signUp } from './support/session';
import { newUser, seedUser } from './support/users';

const LOCAL_ONLY = 'seeds a tenant or a user on the local Convex backend';
const ACCOUNT_PATH = '/app/account';
const STORE_KEY = 'better-auth_cookie';
const SESSION_TOKEN = 'better-auth.session_token';
const OFFLINE_LINE = "Your details show when you're connected.";
const SOCKET_WAIT_MS = 5_000;

// Rewrites the server's answers to users.me, so the page sees a failed query or a missing users row.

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
