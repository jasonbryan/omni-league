import type { Page } from '@playwright/test';
import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated } from './support/hydrated';
import { holdServiceWorkerRegistration } from './support/no-service-worker';
import { seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';
import { screenshot } from './support/screenshot';

const LOCAL_ONLY = 'seeds a tenant or a user on the local Convex backend';

const signInLink = (page: Page) => page.locator('header a[href^="/sign-in"]');
const accountLink = (page: Page) => page.locator('header a[href="/app"]');

async function signInAs(page: Page, user: { email: string; password: string }): Promise<void> {
  const tokens = tokensSettled(page);
  await page.goto('/sign-in?returnTo=%2Fapp');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`${baseURL}/app`);
  await tokens;
}

test.describe('top bar', () => {
  test.beforeEach(async ({ context }) => {
    if (remoteBaseUrl) await holdServiceWorkerRegistration(context);
  });

  test.describe('signed in', () => {
    test('a public page renders "Sign in", then the account link replaces it after hydration', async ({
      page,
      consoleGuard,
    }, testInfo) => {
      test.skip(!!remoteBaseUrl, LOCAL_ONLY);
      const user = { ...newUser(), name: 'Maya Okafor' };
      await seedUser(user);
      const tenant = await seedTenant();
      await signInAs(page, user);

      const raw = await page.request.get(tenant.path);
      expect(await raw.text()).toMatch(/>Sign in<\/a>/);

      await gotoHydrated(page, consoleGuard, tenant.path);
      const link = accountLink(page);
      await expect(link).toBeVisible();
      await expect(link).toHaveAccessibleName(`Account: ${user.name}`);
      await expect(link.locator('[aria-hidden="true"]')).toHaveText('MO');
      await expect(link.locator('.truncate')).toHaveText(user.name);
      await expect(signInLink(page)).toHaveCount(0);
      await screenshot(page, testInfo, '63-top-bar-signed-in');

      await link.click();
      await expect(page).toHaveURL(`${baseURL}/app`);
      const settingsLink = page.getByRole('link', { name: /^Account settings: / });
      await expect(settingsLink).toHaveAccessibleName(
        new RegExp(`^Account settings: ${user.name}`),
      );
      await expect(settingsLink).not.toHaveAttribute('aria-current');

      await settingsLink.click();
      await expect(page).toHaveURL(`${baseURL}/app/account`);
      await expect(settingsLink).toHaveAttribute('aria-current', 'page');
    });
  });
});
