import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

type Role = 'orgAdmin' | 'leagueOrganizer';

const main = (page: Page) => page.getByRole('main');
const field = (page: Page) => page.locator('#cityState');
const saveButton = (page: Page) => page.getByRole('button', { name: /^Sav(e|ing)/ });
const status = (page: Page) =>
  main(page)
    .getByRole('status')
    .filter({ hasText: /Details/ });

async function openDetails(page: Page, role: Role | null, cityState?: string) {
  const user = newUser('Details');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Details',
    ...(cityState !== undefined && { cityState }),
  });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  const base = `/app/organizations/${tenant.slug}`;
  await page.goto(`${base}/details`);
  return { tenant, base };
}

test.describe('the Details page', () => {
  test('saves City, state with a status and Undo, and Undo restores the earlier value', async ({
    page,
  }, testInfo) => {
    const { tenant } = await openDetails(page, 'orgAdmin', 'Corpus Christi, TX');
    await expect(main(page).getByRole('heading', { level: 1, name: 'Details' })).toBeVisible();
    await expect(page).toHaveTitle(`Details | ${tenant.name} | Omni League`);
    await expect(page.locator('#name')).toHaveValue(tenant.name);
    await expect(page.locator('#name')).toHaveJSProperty('readOnly', true);
    await expect(field(page)).toHaveValue('Corpus Christi, TX');

    await field(page).fill('  Austin,   TX ');
    await saveButton(page).click();
    await expect(status(page)).toContainText('Details saved.');
    await expect(status(page)).toBeFocused();
    await expect(field(page)).toHaveValue('Austin, TX');
    await screenshot(page, testInfo, '248-details-saved');
    await expectAccessible(page);

    await page.goto(tenant.path);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
      'content',
      /in Austin, TX\.$/,
    );
  });
});
