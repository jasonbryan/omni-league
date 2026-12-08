import type { Page } from '@playwright/test';
import { GOOGLE_SIGN_IN_STARTED_KEY } from '../src/app/core/auth/one-time-token';
import { expectAccessible } from './support/a11y';
import { expect, failedRequests, test } from './support/fixtures';

// No deployment the e2e run reaches has a Google client (local e2e and previews alike), so these
// cover the pages without Google and the app's handling of a return's one-time token.
const GOOGLE_BLOCK = '[data-testid="continue-with-google"]';
const ONE_TIME_TOKEN_VERIFY = '/api/auth/cross-domain/one-time-token/verify';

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
    const verifyRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith(ONE_TIME_TOKEN_VERIFY)) verifyRequests.push(request.url());
    });
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.goto('/app?ott=someone-elses-token');
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
    expect(page.url()).not.toContain('ott');

    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(page.url()).not.toContain('ott');
    expect(verifyRequests).toEqual([]);
  });

  test.describe('after this tab started a Google sign-in', () => {
    test.use({
      expectedFailedRequests: failedRequests({ status: 400, path: ONE_TIME_TOKEN_VERIFY }),
    });

    test('an invalid token on /app is exchanged once, removed by a replace, and the user stays signed out', async ({
      page,
    }) => {
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await page.evaluate(
        (key) => sessionStorage.setItem(key, String(Date.now())),
        GOOGLE_SIGN_IN_STARTED_KEY,
      );

      const verified = page.waitForResponse((response) =>
        response.url().endsWith(ONE_TIME_TOKEN_VERIFY),
      );
      await page.goto('/app?ott=not-a-real-token');
      expect((await verified).status()).toBe(400);
      await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      expect(page.url()).not.toContain('ott');
      expect(
        await page.evaluate((key) => sessionStorage.getItem(key), GOOGLE_SIGN_IN_STARTED_KEY),
      ).toBeNull();

      // Back reaches the page before, never the address that carried the token.
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      expect(page.url()).not.toContain('ott');

      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
    });
  });
});
