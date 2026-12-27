import type { Page, Request } from '@playwright/test';
import {
  GOOGLE_SIGN_IN_NONCE_PARAM,
  GOOGLE_SIGN_IN_STARTED_KEY,
  type GoogleSignInStart,
} from '../src/app/core/auth/one-time-token';
import { expect, failedRequests, test } from './support/fixtures';

// No deployment the e2e run reaches has a Google client (local e2e and previews alike), so these
// cover the pages without Google and the app's handling of a return's one-time token.
const ONE_TIME_TOKEN_VERIFY = '/api/auth/cross-domain/one-time-token/verify';
const NONCE = '7b0f1c1e-58a4-4f6d-9d0a-3c2b6c1f4e11';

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

test.describe('a one-time token in the URL', () => {
  test.describe('after this tab started a Google sign-in', () => {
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
