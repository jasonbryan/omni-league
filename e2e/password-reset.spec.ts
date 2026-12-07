import type { Locator, Page } from '@playwright/test';
import { expectAccessible, tabKey } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { newUser, seedUser, type TestUser } from './support/users';

test.skip(
  remoteBaseUrl !== undefined,
  'E2E_BASE_URL is set: deployed previews have sending off and no outbox to read',
);

const ACCOUNT_PATH = '/app/account';
const REQUEST_PATH = '/api/auth/request-password-reset';
const RESET_PATH = '/api/auth/reset-password';
const TOKEN_KEY = 'omni.reset-password-token';

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const panel = (page: Page) => page.getByRole('region', { name: 'Your details' });
const forgotLink = (page: Page) => page.getByRole('link', { name: 'Forgot password?' });
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send reset link' });
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save password' });

interface OutboxRow {
  url: string;
}

/** The newest reset link sent to `email`, once it is queued. */
async function resetLink(email: string, count = 1): Promise<string> {
  const to = email.toLowerCase();
  let rows: OutboxRow[] = [];
  await expect
    .poll(
      async () => {
        rows = (await convexRun('testing:readOutbox', {
          to,
          kind: 'reset-password',
        })) as OutboxRow[];
        return rows.length;
      },
      { timeout: 20_000 },
    )
    .toBe(count);
  return rows[0]?.url ?? '';
}

/** Every request URL and Referer the page sends, so a test can look for the token in them. */
function sentUrls(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    seen.push(request.url());
    const referer = request.headers()['referer'];
    if (referer) seen.push(referer);
  });
  return seen;
}

async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let press = 0; press < 40; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(tabKey(page));
  }
  await expect(target).toBeFocused();
}

async function requestFromSignIn(page: Page, user: TestUser): Promise<void> {
  await page.goto(`/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await page.locator('#email').fill(user.email);
  await forgotLink(page).click();
  await expect(page).toHaveURL(
    `${baseURL}/forgot-password?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`,
  );
  await expect(page.locator('#email')).toHaveValue(user.email);
  await sendButton(page).click();
  await expect(heading(page)).toHaveText('Check your email');
}

async function signInWith(page: Page, user: TestUser, password: string): Promise<void> {
  const tokens = tokensSettled(page);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
  await expect(panel(page)).toContainText(user.name);
  await tokens;
}

test('request a link from sign-in, follow it, set a new password, and sign in with it', async ({
  page,
}, testInfo) => {
  const user = await seedUser(newUser('Reset'));
  await page.goto(`/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await page.locator('#email').fill(user.email);
  await expect(forgotLink(page)).toBeVisible();
  await forgotLink(page).click();
  await expect(page).toHaveURL(
    `${baseURL}/forgot-password?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`,
  );
  expect(page.url()).not.toContain(encodeURIComponent(user.email));
  await expect(heading(page)).toHaveText('Reset your password');
  await expect(page.locator('#email')).toHaveValue(user.email);
  await screenshot(page, testInfo, '214-forgot-password');
  await expectAccessible(page);

  await sendButton(page).click();
  await expect(heading(page)).toHaveText('Check your email');
  await expect(heading(page)).toBeFocused();
  await expect(main(page)).toContainText(
    `If an account exists for ${user.email}, we sent a link to reset its password. It expires in 1 hour. It can take a minute; check spam.`,
  );
  await expect(page.getByRole('button', { name: 'Resend link' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await screenshot(page, testInfo, '214-reset-sent');
  await expectAccessible(page);

  const link = await resetLink(user.email);
  const token = new URL(link).hash.slice(1);
  expect(new URL(link).searchParams.get('returnTo')).toBe(ACCOUNT_PATH);
  expect(link.split('#')[0]).not.toContain(token);

  const urls = sentUrls(page);
  const resetBodies: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === RESET_PATH) resetBodies.push(request.postData() ?? '');
  });
  const response = await page.goto(link);
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(heading(page)).toHaveText('Choose a new password');
  expect(page.url()).toBe(`${baseURL}/reset-password?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await screenshot(page, testInfo, '214-reset-form');
  await expectAccessible(page);

  const newPassword = `${user.password} renewed`;
  await page.locator('#password').fill(newPassword);
  await saveButton(page).click();
  await expect(heading(page)).toHaveText('Password changed.');
  await expect(heading(page)).toBeFocused();
  expect(resetBodies).toHaveLength(1);
  expect(JSON.parse(resetBodies[0] ?? '{}')).toMatchObject({ token });
  expect(urls.filter((url) => url.includes(token))).toEqual([]);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_KEY)).toBeNull();
  await screenshot(page, testInfo, '214-password-changed');
  await expectAccessible(page);

  await main(page).getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await signInWith(page, user, newPassword);
});

test('the whole path works by keyboard alone', async ({ page }) => {
  const user = await seedUser(newUser('Keyboard'));
  await page.goto(`/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await tabTo(page, page.locator('#email'));
  await page.keyboard.type(user.email);
  await tabTo(page, forgotLink(page));
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Reset your password');
  await tabTo(page, sendButton(page));
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Check your email');

  await page.goto(await resetLink(user.email));
  await expect(heading(page)).toHaveText('Choose a new password');
  const newPassword = `${user.password} by keys`;
  await tabTo(page, page.locator('#password'));
  await page.keyboard.type(newPassword);
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Password changed.');

  const signIn = main(page).getByRole('link', { name: 'Sign in' });
  await tabTo(page, signIn);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  const tokens = tokensSettled(page);
  await tabTo(page, page.locator('#email'));
  await page.keyboard.type(user.email);
  await tabTo(page, page.locator('#password'));
  await page.keyboard.type(newPassword);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
  await expect(panel(page)).toContainText(user.name);
  await tokens;
});

test.describe('a used link', () => {
  test.use({ expectedFailedRequests: [{ status: 400, path: RESET_PATH }] });

  test('says it cannot be used and offers Request a new link', async ({ page }, testInfo) => {
    const user = await seedUser(newUser('Twice'));
    await requestFromSignIn(page, user);
    const link = await resetLink(user.email);

    await page.goto(link);
    await page.locator('#password').fill(`${user.password} first`);
    await saveButton(page).click();
    await expect(heading(page)).toHaveText('Password changed.');

    await page.goto(link);
    await expect(heading(page)).toHaveText('Choose a new password');
    await page.locator('#password').fill(`${user.password} second`);
    await saveButton(page).click();
    await expect(heading(page)).toHaveText("This reset link can't be used.");
    await expect(heading(page)).toBeFocused();
    await expect(main(page)).toContainText('It may have expired or already been used.');
    await screenshot(page, testInfo, '214-reset-unusable');
    await expectAccessible(page);

    await page.getByRole('link', { name: 'Request a new link' }).click();
    await expect(page).toHaveURL(
      `${baseURL}/forgot-password?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`,
    );
    await expect(heading(page)).toHaveText('Reset your password');
  });
});

test.describe('the per-IP limit', () => {
  test.use({ expectedFailedRequests: [{ status: 429, path: REQUEST_PATH }] });

  // The e2e backend runs under IS_TEST, where the limit is off, so its answer is replayed here.
  test('a code-less 429 shows the network alert, which takes focus, and keeps the email', async ({
    page,
  }, testInfo) => {
    let requests = 0;
    await page.route(
      (url) => url.pathname === REQUEST_PATH,
      (route) => {
        requests += 1;
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': new URL(baseURL).origin },
          body: JSON.stringify({ message: 'Too many requests. Please try again later.' }),
        });
      },
    );
    await page.goto('/forgot-password');
    await page.locator('#email').fill('maya.okafor@example.com');
    await sendButton(page).click();
    const alert = page.locator('#form-error');
    await expect(alert).toHaveText(
      'Too many reset requests from this network. Try again in an hour.',
    );
    await expect(alert).toBeFocused();
    await expect(page.locator('#email')).toHaveValue('maya.okafor@example.com');
    expect(requests).toBe(1);
    await screenshot(page, testInfo, '214-reset-rate-limited');
    await expectAccessible(page);
  });
});
