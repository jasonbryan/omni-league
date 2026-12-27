import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { finishSignUp } from './support/session';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const OPEN = 'summer-open';
const CLOSED = 'closed-season';
const STARTED = 'started-season';
const DRAFT = 'draft-season';

async function seed(): Promise<Tenant> {
  const tenant = await seedTenant({
    name: 'E2E Free Agents',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [
      {
        name: LEAGUE,
        sport: 'beachVolleyball',
        locations: ['Alpha Beach'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  await seedSeasons(tenant, LEAGUE_SLUG, [
    {
      name: 'Summer Open',
      slug: OPEN,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
    },
    {
      name: 'Closed Season',
      slug: CLOSED,
      startDate: dateFromToday(10),
      endDate: dateFromToday(70),
      registrationDeadline: dateFromToday(-5),
    },
    // Seeded past `seasons.create`'s rules: the deadline is after the start date, which is today.
    {
      name: 'Started Season',
      slug: STARTED,
      startDate: dateFromToday(0),
      endDate: dateFromToday(60),
      registrationDeadline: dateFromToday(5),
    },
    {
      name: 'Draft Season',
      slug: DRAFT,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
      status: 'draft',
    },
  ]);
  return tenant;
}

const registerPath = (tenant: Tenant, season: string, league = LEAGUE_SLUG) =>
  `/app/register/${tenant.slug}/${league}/${season}/free-agent`;

const card = (page: Page) => page.locator('main [data-slot="alert"]');
const registerButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Register as a free agent' });

test.describe('register as a free agent', () => {
  test('signed out: Register as a free agent on the season page, sign up, confirm, and wait; a reload shows the wait again', async ({
    page,
  }, testInfo) => {
    const tenant = await seed();
    const path = registerPath(tenant, OPEN);
    await page.goto(`${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${OPEN}`);
    await page
      .locator('#registration')
      .getByRole('link', { name: 'Register as a free agent' })
      .click();
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);

    await page.getByRole('main').getByRole('link', { name: 'Create an account' }).click();
    const user = newUser('FreeAgent');
    await page.locator('#name').fill(user.name);
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
    await page.getByRole('button', { name: /Create account/ }).click();
    await finishSignUp(page, user);
    await expect(page).toHaveURL(`${baseURL}${path}`, { timeout: 20_000 });

    await expect(
      page.getByRole('heading', { level: 1, name: `${LEAGUE}, Summer Open` }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Register as a free agent | Summer Open | Omni League');
    await expectAccessible(page);
    await screenshot(page, testInfo, '133-register-form');

    await registerButton(page).click();
    await expect(card(page)).toContainText('You’re registered as a free agent.');
    await expect(card(page)).toContainText('An organizer will place you on a team.');
    await expect(card(page)).toContainText(/Registered [A-Z][a-z]{2} \d{1,2}, \d{4}\./);
    await expect(card(page)).toBeFocused();
    await expect(registerButton(page)).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '133-waiting');

    await page.reload();
    await expect(card(page)).toContainText('You’re registered as a free agent.');
    await expect(registerButton(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to the season page' })).toHaveAttribute(
      'href',
      `${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${OPEN}`,
    );
  });
});
