import type { Page, Request } from '@playwright/test';
import {
  GOOGLE_SIGN_IN_NONCE_PARAM,
  GOOGLE_SIGN_IN_STARTED_KEY,
  type GoogleSignInStart,
} from '../src/app/core/auth/one-time-token';
import { expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { baseURL } from './support/env';
import { expect, failedRequests, test } from './support/fixtures';
import { signUp } from './support/session';
import { newUser } from './support/users';

// No deployment the e2e run reaches has a Google client (local e2e and previews alike), so these
// cover the pages without Google and the app's handling of a return's one-time token.
const GOOGLE_BLOCK = '[data-testid="continue-with-google"]';
const ONE_TIME_TOKEN_VERIFY = '/api/auth/cross-domain/one-time-token/verify';
const NONCE = '7b0f1c1e-58a4-4f6d-9d0a-3c2b6c1f4e11';
const ANOTHER_NONCE = 'c41d7a0b-2f39-4b8e-8a67-9e5d0f3a2b6c';
const ACCOUNT_PATH = '/app/account';

const withNonce = (nonce: string) => `${GOOGLE_SIGN_IN_NONCE_PARAM}=${nonce}`;
const signInHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Sign in' });

function oneTimeTokenRequests(page: Page): Request[] {
  const requests: Request[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith(ONE_TIME_TOKEN_VERIFY)) requests.push(request);
  });
  return requests;
}

// No Google client means no button to press, so the record is written as the press writes it.
async function recordGoogleSignInStart(page: Page, nonce: string): Promise<void> {
  await page.evaluate(
    ([key, tabNonce]) => {
      const start: GoogleSignInStart = { nonce: tabNonce, startedAt: Date.now() };
      sessionStorage.setItem(key, JSON.stringify(start));
    },
    [GOOGLE_SIGN_IN_STARTED_KEY, nonce] as const,
  );
}

const recordedGoogleSignInStart = (page: Page) =>
  page.evaluate((key) => sessionStorage.getItem(key), GOOGLE_SIGN_IN_STARTED_KEY);

async function expectNoGoogle(page: Page): Promise<void> {
  await expect(page.locator(GOOGLE_BLOCK)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0);
  await expect(page.getByText(/Google/)).toHaveCount(0);
}

test.describe('Google sign-in on a deployment without a Google client', () => {
  test('neither sign-in nor sign-up shows Continue with Google', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expectNoGoogle(page);
    await expectAccessible(page);

    await page.goto('/sign-up');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await expectNoGoogle(page);
    await expectAccessible(page);
  });
});

test.describe('a one-time token in the URL', () => {
  test('in a tab that started no Google sign-in, the token is removed by a replace and never sent', async ({
    page,
  }) => {
    const requests = oneTimeTokenRequests(page);
    await page.goto('/sign-in');
    await expect(signInHeading(page)).toBeVisible();

    await page.goto('/app?ott=someone-elses-token');
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
    expect(page.url()).not.toContain('ott');

    await page.goBack();
    await expect(signInHeading(page)).toBeVisible();
    expect(page.url()).not.toContain('ott');
    expect(requests).toEqual([]);
  });

  test.describe('after this tab started a Google sign-in', () => {
    test('signed in, a token that comes with no nonce or with another nonce is never sent, and the user stays signed in', async ({
      page,
    }) => {
      const user = newUser('Google');
      await signUp(page, user);
      const requests = oneTimeTokenRequests(page);

      for (const search of [
        '?ott=another-accounts-token',
        `?${withNonce(ANOTHER_NONCE)}&ott=another-accounts-token`,
      ]) {
        await recordGoogleSignInStart(page, NONCE);
        const tokens = tokensSettled(page);
        await page.goto(`${ACCOUNT_PATH}${search}`);
        await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`);
        await expect(page.getByRole('region', { name: 'Your details' })).toContainText(user.name);
        await tokens;
        expect(await recordedGoogleSignInStart(page)).toBeNull();
      }
      expect(requests).toEqual([]);
    });

    test('a nonce that comes with no token is removed by a replace, and nothing is sent', async ({
      page,
    }) => {
      const requests = oneTimeTokenRequests(page);
      await page.goto('/sign-in');
      await expect(signInHeading(page)).toBeVisible();
      await recordGoogleSignInStart(page, NONCE);

      await page.goto(`/app?${withNonce(NONCE)}`);
      await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
      await expect(signInHeading(page)).toBeVisible();
      expect(await recordedGoogleSignInStart(page)).toBeNull();

      await page.goBack();
      await expect(signInHeading(page)).toBeVisible();
      expect(page.url()).not.toContain(GOOGLE_SIGN_IN_NONCE_PARAM);
      expect(requests).toEqual([]);
    });

    test.describe('and the return carries the nonce this tab recorded', () => {
      test.use({
        expectedFailedRequests: failedRequests({ status: 400, path: ONE_TIME_TOKEN_VERIFY }),
      });

      test('an invalid token on /app is exchanged once, removed with the nonce by a replace, and the user stays signed out', async ({
        page,
      }) => {
        const requests = oneTimeTokenRequests(page);
        await page.goto('/sign-in');
        await expect(signInHeading(page)).toBeVisible();
        await recordGoogleSignInStart(page, NONCE);

        const verified = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith(ONE_TIME_TOKEN_VERIFY),
        );
        await page.goto(`/app?${withNonce(NONCE)}&ott=not-a-real-token`);
        expect((await verified).status()).toBe(400);
        await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
        await expect(signInHeading(page)).toBeVisible();
        expect(await recordedGoogleSignInStart(page)).toBeNull();

        // Back reaches the page before, never the address that carried the token.
        await page.goBack();
        await expect(signInHeading(page)).toBeVisible();
        expect(page.url()).not.toContain('ott');
        expect(page.url()).not.toContain(GOOGLE_SIGN_IN_NONCE_PARAM);

        await page.reload();
        await expect(signInHeading(page)).toBeVisible();
        await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
        const sent = requests.filter((request) => request.method() === 'POST');
        expect(sent.map((request): unknown => request.postDataJSON())).toEqual([
          { token: 'not-a-real-token' },
        ]);
      });
    });
  });
});
