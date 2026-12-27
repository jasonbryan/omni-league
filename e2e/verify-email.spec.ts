import type { Browser, Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import type { ConsoleGuard } from './support/console-guard';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { verificationLink } from './support/session';
import { accountByEmail, newUser, type TestUser } from './support/users';

test.skip(
  remoteBaseUrl !== undefined,
  'E2E_BASE_URL is set: deployed previews have sending off and no outbox to read',
);

const ACCOUNT_PATH = '/app/account';
const VERIFY_PATH = '/api/auth/verify-email';
const SIGN_IN_PATH = '/api/auth/sign-in/email';
const TOKEN_KEY = 'omni.verify-email-token';

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const checkEmailHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Check your email' });
const verifyButton = (page: Page) => page.getByRole('button', { name: 'Verify and sign in' });
const panel = (page: Page) => page.getByRole('region', { name: 'Your details' });
const passwordError = (page: Page) => page.locator('#password-error');

async function fillSignUp(page: Page, user: TestUser, returnTo = ACCOUNT_PATH): Promise<void> {
  await page.goto(`/sign-up?returnTo=${encodeURIComponent(returnTo)}`);
  await submitSignUp(page, user);
}

async function submitSignUp(page: Page, user: TestUser): Promise<void> {
  await page.locator('#name').fill(user.name);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
  await page.getByRole('button', { name: /Create account/ }).click();
  await expect(checkEmailHeading(page)).toBeVisible({ timeout: 20_000 });
}

async function guardedPage(
  browser: Browser,
  guard: ConsoleGuard,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  guard.attach(page);
  return { page, close: () => context.close() };
}

function verifyRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === VERIFY_PATH) seen.push(request.url());
  });
  return seen;
}

async function openLink(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL((url) => url.pathname === '/verify-email' && url.hash === '');
}

async function enterPassword(page: Page, password: string): Promise<void> {
  await page.locator('#password').fill(password);
  await verifyButton(page).click();
}

const isVerified = async (user: TestUser) => (await accountByEmail(user.email))?.emailVerified;

test.describe('verify email by link', () => {
  test.use({ expectedFailedRequests: [{ status: 401, path: SIGN_IN_PATH }] });

  test('the link opened in another browser verifies only after the right password, then lands on returnTo', async ({
    page,
    browser,
    consoleGuard,
  }, testInfo) => {
    const user = newUser('Verify');
    await fillSignUp(page, user);
    await expect(checkEmailHeading(page)).toBeFocused();
    await expect(main(page)).toContainText(
      `We sent a link to ${user.email}. Open it within 1 hour and enter your password to finish creating your account.`,
    );
    await screenshot(page, testInfo, '218-check-your-email');
    await expectAccessible(page);

    const link = await verificationLink(user.email);
    const token = new URL(link).hash.slice(1);
    expect(new URL(link).searchParams.get('returnTo')).toBe(ACCOUNT_PATH);

    const other = await guardedPage(browser, consoleGuard);
    const requests: string[] = [];
    other.page.on('request', (request) => {
      requests.push(request.url());
      const referer = request.headers()['referer'];
      if (referer) requests.push(referer);
    });
    const verifies = verifyRequests(other.page);
    const response = await other.page.goto(link);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    await expect(heading(other.page)).toHaveText('Finish verifying your email');
    expect(other.page.url()).not.toContain(token);
    expect(new URL(other.page.url()).searchParams.get('returnTo')).toBe(ACCOUNT_PATH);
    await expect(other.page.locator('#email')).toHaveValue(user.email);
    await expect(other.page.locator('#email')).toHaveAttribute('readonly', '');
    expect(verifies).toEqual([]);
    await screenshot(other.page, testInfo, '218-verify-form');
    await expectAccessible(other.page);

    await enterPassword(other.page, `${user.password}-wrong`);
    await expect(passwordError(other.page)).toHaveText("That password doesn't match this account.");
    await expect(other.page.locator('#password')).toBeFocused();
    await expect(other.page.locator('#password')).toHaveValue(`${user.password}-wrong`);
    expect(verifies).toEqual([]);
    expect(await isVerified(user)).toBe(false);
    await expectAccessible(other.page);

    const tokens = tokensSettled(other.page);
    await enterPassword(other.page, user.password);
    await expect(other.page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
    await expect(panel(other.page)).toContainText(user.name);
    await tokens;
    expect(verifies).toHaveLength(1);
    const verifyUrl = verifies[0] ?? '';
    expect(new URL(verifyUrl).searchParams.has('callbackURL')).toBe(false);
    expect(await isVerified(user)).toBe(true);
    expect(await other.page.evaluate((key) => sessionStorage.getItem(key), TOKEN_KEY)).toBeNull();
    expect(requests.filter((url) => (url.split('#')[0] ?? '').includes(token))).toEqual([
      verifyUrl,
    ]);

    await other.page.goBack();
    await expect(other.page).not.toHaveURL(/\/verify-email/);
    await other.close();

    const again = await guardedPage(browser, consoleGuard);
    const verifiesAgain = verifyRequests(again.page);
    await openLink(again.page, link);
    await enterPassword(again.page, user.password);
    await expect(again.page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
    await expect(panel(again.page)).toContainText(user.name);
    expect(verifiesAgain).toEqual([]);
    await again.close();
  });

  test('a duplicate sign-up from another browser cannot verify the first account with its own password', async ({
    page,
    browser,
    consoleGuard,
  }) => {
    const first = newUser('First');
    await fillSignUp(page, first);
    const link = await verificationLink(first.email);

    const squatter = await guardedPage(browser, consoleGuard);
    const duplicate = { ...newUser('Second'), email: first.email };
    await fillSignUp(squatter.page, duplicate);
    expect(
      await convexRun('testing:readOutbox', {
        to: first.email.toLowerCase(),
        kind: 'verify-email',
      }),
    ).toHaveLength(1);

    const verifies = verifyRequests(squatter.page);
    await openLink(squatter.page, link);
    await enterPassword(squatter.page, duplicate.password);
    await expect(passwordError(squatter.page)).toHaveText(
      "That password doesn't match this account.",
    );
    expect(verifies).toEqual([]);
    expect(await isVerified(first)).toBe(false);
    await squatter.close();
  });
});
