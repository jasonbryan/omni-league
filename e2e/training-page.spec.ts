import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { connectAccount, dateFromToday, seedTenant, type Tenant } from './support/tenant';
import {
  seedPublishedTraining,
  seedTraining,
  seedTrainingClasses,
  setTrainingClassRegistered,
  type PublishedTrainingSeed,
} from './support/training';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');
const textOf = (html: string | undefined) =>
  (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const PLACE = 'North Beach Sand Courts';
const ADDRESS = '3500 Sandcourt Ln, Corpus Christi, TX 78402';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const FIRST_IN_DAYS = 7;
const FIRST_DATE = dateFromToday(FIRST_IN_DAYS);
const WEEKDAY = weekdayOf(FIRST_DATE);
const PATTERN_TEXT = `${WEEKDAYS[WEEKDAY]}s, 6 to 7 pm, 3 weeks`;

const classes = (firstInDays: number, weeks = 3) => ({
  weekday: weekdayOf(dateFromToday(firstInDays)),
  startTime: '18:00',
  endTime: '19:00',
  firstDate: dateFromToday(firstInDays),
  weeks,
  placesPerClass: 12,
  registrationDeadline: dateFromToday(firstInDays - 2),
});

function clinic(overrides: Partial<PublishedTrainingSeed> = {}): PublishedTrainingSeed {
  const token = randomBytes(3).toString('hex');
  return {
    name: `Serving Clinic ${token}`,
    slug: `serving-clinic-${token}`,
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    minimumAge: 16,
    classes: classes(FIRST_IN_DAYS),
    ...overrides,
  };
}

async function seedTenantWithPlace(name: string): Promise<Tenant> {
  return seedTenant({ name, locations: [{ name: PLACE, address: ADDRESS }] });
}

async function seed(overrides: Partial<PublishedTrainingSeed> = {}) {
  const tenant = await seedTenantWithPlace('E2E Training Page');
  const program = clinic(overrides);
  const published = await seedPublishedTraining(tenant, program);
  await setTrainingClassRegistered(tenant, program.slug, dateFromToday(FIRST_IN_DAYS + 7), 5);
  await setTrainingClassRegistered(tenant, program.slug, dateFromToday(FIRST_IN_DAYS + 14), 12);
  const draft = await seedPublishedTraining(
    tenant,
    clinic({ name: 'Secret Draft Clinic', slug: 'secret-draft-clinic', status: 'draft' }),
  );
  return { tenant, program, published, draft };
}

test.describe('public training page: raw server HTML', () => {
  test('a published program: 200, the public Cache-Control, the coach, the pattern, and each upcoming class with its places left before the details, the title, and the link-preview tags', async ({
    request,
  }) => {
    const { tenant, program, published } = await seed();
    for (const query of ['', '?ott=SECRETtoken&page=2']) {
      const { status, headers, html } = await fetchRawHtml(request, `${published}${query}`);
      expect(status, query).toBe(200);
      expect(noSpaces(headers['cache-control']), query).toBe(noSpaces(PUBLIC_PAGE_CACHE));
      expect(headers['content-type'], query).toContain('text/html');
      expect(headers['netlify-vary'], query).toBe('query');
      expect(html.match(/<h1\b/g), query).toHaveLength(1);
      expect(textOf(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1]), query).toBe(program.name);
      expect(textOf(html), query).toContain('Dana Ruiz');
      expect(textOf(html), query).toContain(PATTERN_TEXT);
      expect(textOf(html), query).toContain('16 or older');
      expect(html, query).toContain(ADDRESS);

      const markup = html.slice(html.indexOf('<body'));
      const order = [
        '<h1',
        PATTERN_TEXT,
        'id="classes"',
        '12 places left',
        'id="details-heading"',
        'Dana Ruiz',
        ADDRESS,
      ].map((marker) => markup.indexOf(marker));
      expect(
        order.every((position) => position > 0),
        query,
      ).toBe(true);
      expect(order, query).toEqual([...order].sort((a, b) => a - b));

      const rows = [...html.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/g)]
        .map(([row]) => textOf(row))
        .filter((row) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat),/.test(row));
      expect(rows, query).toHaveLength(3);
      expect(rows[0], query).toContain('12 places left');
      expect(rows[1], query).toContain('7 places left');
      expect(rows[2], query).toContain('Full');
      expect(textOf(html), query).not.toMatch(/This training has ended/);

      expect(html, query).toContain(
        `<title>${program.name} | ${tenant.name} | Omni League</title>`,
      );
      expect(html, query).toContain(
        `<meta property="og:title" content="${program.name} | ${tenant.name} | Omni League"`,
      );
      expect(html, query).toMatch(/<meta property="og:description" content="Beach volleyball/);
      expect(html, query).toContain('property="og:type" content="website"');
      expect(html, query).toMatch(/<meta property="og:url" content="[^"]+\/training\//);
      expect(html, query).toContain('<link rel="canonical" href="');
      expect(html, query).toContain(`${published}"`);
      expect(html, query).toContain(`href="${tenant.path}"`);
      expect(html, query).not.toContain('SECRETtoken');
      expect(html, query).not.toContain('ott=');
    }
  });
});

const main = (page: Page) => page.getByRole('main');
const publishDialog = (page: Page) => page.getByRole('alertdialog');
const publishButton = (page: Page) => main(page).getByRole('button', { name: 'Publish' });
const stateBadge = (page: Page) => main(page).locator('h1 + div [data-slot="badge"]').first();

async function adminOfDraft(page: Page, scheduled: boolean) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenantWithPlace('E2E Training Publish');
  await connectAccount(tenant);
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  const program = clinic();
  const slug = await seedTraining(tenant, program);
  if (scheduled) await seedTrainingClasses(tenant, slug, program.classes);
  return {
    tenant,
    program,
    publicPath: `${tenant.path}/training/${slug}`,
    managePath: `/app/organizations/${tenant.slug}/training/${slug}`,
  };
}

test.describe('Training: the management page and Publish', () => {
  test('an org admin publishes: Cancel changes nothing, Publish confirms, and the public page then answers 200', async ({
    page,
  }, testInfo) => {
    const { program, publicPath, managePath } = await adminOfDraft(page, true);
    await page.goto(managePath);
    await expect(stateBadge(page)).toHaveText('Draft');
    await screenshot(page, testInfo, 'training-draft');
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await expect(publishDialog(page)).toContainText(`Publish ${program.name}?`);
    await expect(publishDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, 'training-publish-dialog');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await publishDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(publishButton(page)).toBeFocused();
    await expect(stateBadge(page)).toHaveText('Draft');
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await publishDialog(page).getByRole('button', { name: 'Publish training program' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(stateBadge(page)).toHaveText('Published');
    const notice = main(page).getByRole('status').filter({ hasText: 'is published.' });
    await expect(notice).toContainText(`${program.name} is published.`);
    await expect(notice).toBeFocused();
    await expect(publishButton(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'training-published');
    await expectAccessible(page);
    expect((await page.request.get(publicPath)).status()).toBe(200);

    await notice.getByRole('link', { name: 'View public page' }).click();
    await expect(page).toHaveURL(publicPath);
    await expect(page.getByRole('heading', { level: 1, name: program.name })).toBeVisible();
    await expect(page.locator('#classes')).toContainText('places left');
  });
});

// AdminSidebar subscribes its four counts when the program answers, at the same time as the classes.
