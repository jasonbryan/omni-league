import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { convexRun } from './support/convex';
import { finishSignUp } from './support/session';
import { accountByEmail, newUser, seedUser, type TestUser } from './support/users';
import { screenshot } from './support/screenshot';
import { homeHeading } from './support/home';

const LOCAL_ONLY = 'reads or seeds the local Convex backend';

const password = (page: Page) => page.locator('#password');
const field = (page: Page, id: string) => page.locator(`#${id}`);
const adult = (page: Page) => page.getByRole('checkbox', { name: 'I am 18 or older' });
const createAccount = (page: Page) => page.getByRole('button', { name: /Create account/ });

async function fillForm(page: Page, user: TestUser, { confirm = true } = {}): Promise<void> {
  await field(page, 'name').fill(user.name);
  await field(page, 'email').fill(user.email);
  await password(page).fill(user.password);
  if (confirm) await adult(page).click();
}

async function signUp(page: Page, user: TestUser, path = '/sign-up'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await fillForm(page, user);
  await createAccount(page).click();
}

test.describe('sign-up', () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('signs up, lands on /app, and Sign out on Account settings goes to /', async ({
    page,
  }, testInfo) => {
    // The mockup's name, so the screenshot compares with the mockup; the email is unique.
    const user = { ...newUser(), name: 'Maya Okafor' };
    const before = Date.now();
    await signUp(page, user);
    await finishSignUp(page, user);

    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(page).toHaveTitle('Home | Omni League');
    await expect(homeHeading(page)).toBeVisible();
    await expect(page.getByRole('link', { name: `Account settings: ${user.name}` })).toBeVisible();
    if (!remoteBaseUrl) {
      const account = await accountByEmail(user.email);
      expect(account).toMatchObject({ name: user.name, sessions: 1 });
      expect(account?.adultConfirmedAt).toBeGreaterThanOrEqual(before - 60_000);
    }
    await screenshot(page, testInfo, '62-app-signed-in');
    await expectAccessible(page, {
      expectedOrder: [
        'a[href$="#main"]',
        'button[aria-label="Open navigation"]',
        'header a[href="/app/account"]',
        'main a[href="/programs"]',
        'main a[href="/app/organizations/new"]',
        'main a[href="/app/notifications"]',
      ],
    });

    await page.goto('/sign-up');
    await expect(page).toHaveURL(`${baseURL}/app`);

    await page.getByRole('link', { name: `Account settings: ${user.name}` }).click();
    const panel = page.getByRole('region', { name: 'Your details' });
    await expect(page).toHaveURL(`${baseURL}/app/account`);
    await expect(panel).toContainText(user.name);
    await expect(panel).toContainText(user.email);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${baseURL}/`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Find your next game' }),
    ).toBeVisible();
    if (!remoteBaseUrl)
      await expect.poll(async () => (await accountByEmail(user.email))?.sessions).toBe(0);

    await page.goto('/app');
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
  });

  for (const raw of [
    'https://evil.example/x',
    '/\\evil.example/x',
    '%2F%2Fevil.example%2Fx',
    '/..//evil.example/x',
    '/.//evil.example/x',
    '/%2e%2e//evil.example/x',
  ]) {
    test(`returnTo=${JSON.stringify(raw)} lands on /app after sign-up and when signed in`, async ({
      page,
    }) => {
      const query = `?returnTo=${encodeURIComponent(raw)}`;
      const tokens = tokensSettled(page);
      const user = newUser('Variant');
      await signUp(page, user, `/sign-up${query}`);
      await finishSignUp(page, user);
      await expect(page).toHaveURL(`${baseURL}/app`);
      await expect(homeHeading(page)).toBeVisible();
      await tokens;

      await page.goto(`/sign-up${query}`);
      await expect(page).toHaveURL(`${baseURL}/app`);
      await expect(homeHeading(page)).toBeVisible();
    });
  }

  // Sending is on in local runs, so a duplicate answers as a new address does; with sending off
  // the 422 message is covered by the page's unit tests.
  test('an email that already has an account gets Check your email, and nothing is sent', async ({
    page,
  }, testInfo) => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);
    const existing = await seedUser(newUser('Existing'));
    await page.goto('/sign-up');
    await fillForm(page, { ...newUser('Again'), email: existing.email });
    await createAccount(page).click();
    const checkEmail = page.getByRole('heading', { level: 1, name: 'Check your email' });
    await expect(checkEmail).toBeVisible();
    await expect(checkEmail).toBeFocused();
    await expect(page.getByText(`We sent a link to ${existing.email}.`)).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/sign-up`);
    expect(await convexRun('testing:readOutbox', { to: existing.email.toLowerCase() })).toEqual([]);
    expect((await accountByEmail(existing.email))?.name).toBe(existing.name);
    await screenshot(page, testInfo, '62-sign-up-exists');
    await expectAccessible(page);
  });
});
