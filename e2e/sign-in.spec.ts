import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, failedRequests, test } from './support/fixtures';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { accountByEmail, newUser, seedUser, type TestUser } from './support/users';
import { screenshot } from './support/screenshot';
import { topBarFind } from './support/top-bar-find';
import { homeHeading } from './support/home';

const LOCAL_ONLY = 'seeds a user or the throttle on the local Convex backend';
const SIGN_IN_PATH = '/api/auth/sign-in/email';

// Local runs have sending on, so the page offers reset; deployed previews have it off.
const sendingOn = remoteBaseUrl === undefined;
const FORGOT_LINK = '#forgot-password-link';
const ALERT_RESET_LINK = '#form-error a[href^="/forgot-password"]';

const signInOrder = (page: Page, { alertResetLink = false } = {}) => [
  'a[href$="#main"]',
  'header a[href="/"]',
  topBarFind(page),
  ...(alertResetLink && sendingOn ? [ALERT_RESET_LINK] : []),
  '#email',
  '#password',
  'button[aria-controls="password"]',
  ...(sendingOn ? [FORGOT_LINK] : []),
  'button[type="submit"]',
  'main p a[href^="/sign-up"]',
  'footer a[href="/"]',
  'footer a[href="/programs"]',
  'footer a[href="/app"]',
  'footer a[href="/app/organizations/new"]',
  'footer a[href^="/sign-in"]',
];

const field = (page: Page, id: string) => page.locator(`#${id}`);
const fieldError = (page: Page, id: string) => page.locator(`#${id}-error`);
const alert = (page: Page) => page.locator('#form-error');
const submit = (page: Page) => page.getByRole('button', { name: /^Sign in|Signing in/ });
const heading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Sign in' });

async function fillForm(page: Page, email: string, password: string): Promise<void> {
  await field(page, 'email').fill(email);
  await field(page, 'password').fill(password);
}

async function press(page: Page): Promise<number> {
  const answered = page.waitForResponse((response) => response.url().endsWith(SIGN_IN_PATH));
  await submit(page).click();
  return (await answered).status();
}

async function signInAs(page: Page, user: TestUser, path = '/sign-in'): Promise<void> {
  await page.goto(path);
  await expect(heading(page)).toBeVisible();
  await fillForm(page, user.email, user.password);
  await submit(page).click();
}

test.describe('sign-in', () => {
  // Remote runs: the production build's service worker would hide the auth requests these tests
  // intercept and count.
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test('a seeded user signs in at /sign-in?returnTo=/app and lands on /app signed in', async ({
    page,
  }) => {
    test.skip(!!remoteBaseUrl, LOCAL_ONLY);
    const user = await seedUser();
    const tokens = tokensSettled(page);
    await signInAs(page, user, '/sign-in?returnTo=%2Fapp');
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(homeHeading(page)).toBeVisible();
    await expect(page.getByRole('link', { name: `Account settings: ${user.name}` })).toBeVisible();
    await tokens;
    expect((await accountByEmail(user.email))?.sessions).toBeGreaterThanOrEqual(1);

    await page.goto('/sign-in');
    await expect(page).toHaveURL(`${baseURL}/app`);
  });

  for (const raw of ['//evil.example/x', '/\\evil.example', 'https://evil.example']) {
    test(`returnTo=${JSON.stringify(raw)} lands on /app after sign-in`, async ({
      page,
      context,
    }) => {
      test.skip(!!remoteBaseUrl, LOCAL_ONLY);
      const offSite: string[] = [];
      context.on('request', (request) => {
        if (new URL(request.url()).hostname.includes('evil')) offSite.push(request.url());
      });
      const user = await seedUser();
      const tokens = tokensSettled(page);
      await signInAs(page, user, `/sign-in?returnTo=${encodeURIComponent(raw)}`);
      await expect(page).toHaveURL(`${baseURL}/app`);
      await expect(homeHeading(page)).toBeVisible();
      await tokens;
      expect(offSite).toEqual([]);
    });
  }

  test.describe('a wrong password', () => {
    test.use({ expectedFailedRequests: [{ status: 401, path: SIGN_IN_PATH }] });

    test('a wrong password and an unknown email get the same answer; the values stay', async ({
      page,
    }, testInfo) => {
      test.skip(!!remoteBaseUrl, LOCAL_ONLY);
      const user = await seedUser();
      const wrong = 'not the right password';
      const answers: { status: number; text: string }[] = [];
      for (const email of [user.email, newUser('Nobody').email]) {
        await page.goto('/sign-in');
        await expect(heading(page)).toBeVisible();
        await fillForm(page, email, wrong);
        const status = await press(page);
        await expect(alert(page)).toBeVisible();
        answers.push({ status, text: (await alert(page).innerText()).replace(/\s+/g, ' ') });
        await expect(alert(page)).toBeFocused();
        for (const id of ['email', 'password']) {
          await expect(field(page, id)).not.toHaveAttribute('aria-invalid', 'true');
          await expect(fieldError(page, id)).toHaveCount(0);
        }
        await expect(field(page, 'email')).toHaveValue(email);
        await expect(field(page, 'password')).toHaveValue(wrong);
        await page.getByRole('button', { name: 'Show password' }).click();
        await expect(field(page, 'password')).toHaveValue(wrong);
        await expect(field(page, 'password')).toHaveAttribute('type', 'text');
      }
      expect(answers[0]?.status).toBe(401);
      expect(answers[1]).toEqual(answers[0]);
      expect(answers[0]?.text).toBe('Email or password is incorrect. Check both and try again.');
      await screenshot(page, testInfo, '63-sign-in-incorrect');
      await expectAccessible(page, { expectedOrder: signInOrder(page) });
      expect((await accountByEmail(user.email))?.sessions).toBe(0);
    });
  });

  test.describe('too many attempts', () => {
    test.use({
      expectedFailedRequests: failedRequests(
        { status: 401, path: SIGN_IN_PATH },
        { status: 429, path: SIGN_IN_PATH },
      ),
    });

    async function fiveWrongThenCorrect(page: Page, known: boolean): Promise<TestUser> {
      const user = await seedUser();
      const email = known ? user.email : newUser('Ghost').email;
      await page.goto('/sign-in');
      await expect(heading(page)).toBeVisible();
      await fillForm(page, email, 'wrong password number one');
      for (let attempt = 1; attempt <= 5; attempt++) {
        expect(await press(page), `attempt ${attempt}`).toBe(401);
      }
      await field(page, 'password').fill(user.password);
      expect(await press(page)).toBe(429);
      await expect(alert(page)).toContainText('Too many attempts. Try again in 1 minute.');
      await expect(alert(page)).toContainText(
        'Sign-in for this email address is paused after several incorrect passwords.',
      );
      await expect(page).toHaveURL(`${baseURL}/sign-in`);
      await expect(field(page, 'email')).toHaveValue(email);
      await expect(submit(page)).not.toHaveAttribute('aria-disabled', 'true');
      return user;
    }

    // The unknown address gets the same answer and needs no screenshot, focus or accessibility
    // check, so it runs in one project; the known address runs at both widths with those checks.
    test('an unknown address: five 401s, then 429 with the wait, even for the correct password', async ({
      page,
    }) => {
      test.skip(!!remoteBaseUrl, LOCAL_ONLY);
      await fiveWrongThenCorrect(page, false);
    });
  });
});
