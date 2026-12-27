import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { baseURL } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import { newUser } from './support/users';
import { screenshot } from './support/screenshot';
import { randomBytes } from 'node:crypto';

const field = (page: Page, id: string) => page.locator(`#${id}`);
const createButton = (page: Page) => page.getByRole('button', { name: /Create organization/ });
// The home sidebar's group, which a phone keeps in its closed menu.
const organizations = (page: Page) =>
  page.getByRole('list', { name: 'Your organizations', includeHidden: true });
const organizationLinks = (page: Page) =>
  organizations(page).getByRole('link', { includeHidden: true });

function newOrganization(label = 'Org') {
  const id = randomBytes(4).toString('hex');
  return { name: `E2E ${label} ${id}`, slug: `e2e-${label.toLowerCase()}-${id}` };
}

async function openForm(page: Page): Promise<void> {
  await page.goto('/app/organizations/new');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Create an organization' }),
  ).toBeVisible();
}

test.describe('create an organization', () => {
  test('creates the organization, lands on its admin Overview, and lists it on /app', async ({
    page,
  }, testInfo) => {
    const org = newOrganization('Create');
    await signUp(page, newUser('Creator'));
    await openForm(page);
    await field(page, 'name').fill(org.name);
    await field(page, 'slug').fill(org.slug);
    await createButton(page).click();

    await expect(page).toHaveURL(`${baseURL}/app/organizations/${org.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Get set up' })).toBeVisible();

    await page.goto(`/organizations/${org.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: org.name })).toBeVisible();
    await expect(page.getByText('No leagues yet').first()).toBeVisible();

    await page.goto('/app');
    await expect(organizationLinks(page)).toHaveText([org.name]);
    await expect(organizationLinks(page)).toHaveAttribute('href', `/app/organizations/${org.slug}`);
    const main = page.getByRole('main');
    await expect(main).not.toContainText(org.name);
    await expect(main).not.toContainText('Run a league?');
    await screenshot(page, testInfo, '64-app-one');
    await expectAccessible(page);
  });
});
