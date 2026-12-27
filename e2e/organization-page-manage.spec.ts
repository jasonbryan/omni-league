import type { Page } from '@playwright/test';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { signUp } from './support/session';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

type Role = 'orgAdmin' | 'leagueOrganizer';

async function tenantWithoutOpenSeason(): Promise<Tenant> {
  return seedTenant({
    name: 'E2E Hero',
    locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [{ name: 'Alpha League', sport: 'soccer', locations: ['Alpha Field'] }],
  });
}

async function tenantWithOpenSeason(): Promise<Tenant> {
  const tenant = await tenantWithoutOpenSeason();
  await seedSeasons(tenant, 'alpha-league', [
    {
      name: 'Open Season',
      slug: 'open-season',
      startDate: dateFromToday(30),
      endDate: dateFromToday(90),
      registrationDeadline: dateFromToday(10),
    },
  ]);
  return tenant;
}

async function signedInAs(page: Page, role: Role | null, tenant: Tenant): Promise<void> {
  const user = newUser('Manager');
  await signUp(page, user);
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
}

const manage = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Manage' });

test.describe('organization page: Manage', () => {
  test('an org admin sees Manage after hydration, and it opens the admin Overview', async ({
    page,
  }) => {
    const tenant = await tenantWithoutOpenSeason();
    await signedInAs(page, 'orgAdmin', tenant);
    await page.goto(tenant.path);
    await expect(manage(page)).toBeVisible();
    await expect(manage(page)).toHaveAttribute('href', `/app/organizations/${tenant.slug}`);
    await manage(page).click();
    await expect(page).toHaveURL(`${baseURL}/app/organizations/${tenant.slug}`);
    await expect(
      page.getByRole('main').getByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeVisible();
  });

  test('the document a signed-in org admin loads holds no Manage and has the anonymous caching headers', async ({
    page,
    request,
  }) => {
    const tenant = await tenantWithOpenSeason();
    await signedInAs(page, 'orgAdmin', tenant);
    const anonymous = await fetchRawHtml(request, tenant.path);
    const response = await page.goto(tenant.path);
    await expect(manage(page)).toBeVisible();
    expect(response?.status()).toBe(200);
    const html = (await response?.text()) ?? '';
    expect(html).not.toMatch(/>\s*Manage\s*</);
    expect(html).not.toContain(`/app/organizations/${tenant.slug}`);
    const headers = response?.headers() ?? {};
    expect(headers['cache-control']).toBe(anonymous.headers['cache-control']);
    expect(headers['netlify-vary']).toBe(anonymous.headers['netlify-vary']);
    expect(headers['set-cookie']).toBeUndefined();
  });
});
