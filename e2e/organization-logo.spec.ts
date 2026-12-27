import type { Page } from '@playwright/test';
import { demoLogoBytes } from '../convex/seedAssets';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const SIZE_100_KB = 100 * 1024;

/** Decoders ignore bytes after the end chunk. */
const paddedPng = (size = SIZE_100_KB) =>
  Buffer.concat([Buffer.from(demoLogoBytes()), Buffer.alloc(size - demoLogoBytes().length)]);

const pngFile = (name = 'logo.png', size = SIZE_100_KB) => ({
  name,
  mimeType: 'image/png',
  buffer: paddedPng(size),
});

const fileInput = (page: Page) => page.locator('#logo-file');
const logoSection = (page: Page) => page.locator('section[aria-labelledby="logo-heading"]');
const preview = (page: Page) => logoSection(page).locator('app-organization-mark');
const previewImage = (page: Page) => preview(page).locator('img');
const status = (page: Page) => logoSection(page).getByRole('status').filter({ hasText: /Logo/ });

async function openDetails(page: Page): Promise<{ tenant: Tenant; base: string }> {
  const user = newUser('Logo');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Logo',
    locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [
      { name: 'Alpha League', sport: 'soccer', locations: ['Alpha Field'] },
      { name: 'Beta League', sport: 'softball', locations: ['Alpha Field'] },
    ],
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  const base = `/app/organizations/${tenant.slug}`;
  await page.goto(`${base}/details`);
  return { tenant, base };
}

async function upload(page: Page, file = pngFile()): Promise<void> {
  await fileInput(page).setInputFiles(file);
  await expect(status(page)).toContainText('Logo saved.');
}

async function markHtml(request: Parameters<typeof fetchRawHtml>[0], path: string) {
  const { status: code, html } = await fetchRawHtml(request, path);
  expect(code).toBe(200);
  const mark = /<app-organization-mark\b[^>]*>[\s\S]*?<\/app-organization-mark>/.exec(html)?.[0];
  expect(mark, 'the organization mark in the raw HTML').toBeDefined();
  return mark ?? '';
}

test.describe('the Details page: Logo', () => {
  test('uploads a 100 KB PNG, shows it, and the public page has it in the mark in its raw HTML', async ({
    page,
    request,
  }, testInfo) => {
    const { tenant } = await openDetails(page);
    await expect(logoSection(page).getByRole('heading', { name: 'Logo' })).toBeVisible();
    await expect(previewImage(page)).toHaveCount(0);
    await upload(page);
    await expect(status(page)).toBeFocused();
    await expect(previewImage(page)).toHaveAttribute('src', /\/api\/storage\//);
    await expect
      .poll(() => previewImage(page).evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(64);
    const served = await request.get((await previewImage(page).getAttribute('src')) ?? '');
    expect(served.status()).toBe(200);
    expect(served.headers()['content-type']).toBe('image/png');
    await screenshot(page, testInfo, '251-logo-saved');

    const mark = await markHtml(request, tenant.path);
    expect(mark).toMatch(/<img\b[^>]*\bsrc="[^"]*\/api\/storage\/[^"]+"/);
    expect(mark).toMatch(/<img\b[^>]*\balt=""/);
    expect(mark).toMatch(/<img\b[^>]*\bwidth="48"/);
    expect(mark).toMatch(/<img\b[^>]*\bheight="48"/);
  });
});
