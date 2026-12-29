import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { seedCamp, seedCampSession } from './support/camp';
import { seedCampWaitlistEntry } from './support/camp-registrations';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant, type TenantSeed } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PELICAN = 'Pelican Shoals Sand Courts';
const LOCATIONS = [{ name: PELICAN, address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418' }];

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Camps', locations: LOCATIONS, ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const form = (page: Page) => page.locator('#create-camp form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft camp/ });
const rows = (page: Page) => page.locator('#camps-list > li');
const createButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Create a camp', exact: true });
const notice = (page: Page) =>
  page.getByRole('main').getByRole('status').filter({ hasText: 'created' });

async function fillValid(page: Page, name: string) {
  await page.locator('#name').fill(name);
  await chooseChip(chipLabel(page, 'Beach volleyball'));
  await page.locator('#minimum-age').fill('9');
  await page.locator('#maximum-age').fill('14');
}

test.describe('Camps: creating a draft', () => {
  test('an org admin creates a draft in the panel: it closes, and the camp is listed as Draft with its ages', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    await expect(page).toHaveTitle(`Camps | ${tenant.name} | Omni League`);
    await expect(page.getByText('No camps yet')).toBeVisible();
    await expect(page.getByText('Create a camp, then add its sessions.')).toBeVisible();
    await screenshot(page, testInfo, 'camps-empty');
    await expectAccessible(page);

    await createButton(page).click();
    await expect(page.getByRole('checkbox', { name: PELICAN })).toBeChecked();

    await fillValid(page, 'Junior Beach Volleyball Camp');
    await screenshot(page, testInfo, 'camps-filled');
    await expectPanelAccessible(page);
    await submit(page).click();

    await expect(form(page)).toHaveCount(0);
    await expect(notice(page)).toContainText('Junior Beach Volleyball Camp created.');
    await expect(notice(page).getByRole('link', { name: 'Add sessions' })).toHaveAttribute(
      'href',
      `${base}/camps/junior-beach-volleyball-camp#add-session`,
    );
    await expect(createButton(page)).toBeFocused();

    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row.locator('h3')).toHaveText('Junior Beach Volleyball Camp');
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Draft');
    await expect(row).toContainText('Ages 9 to 14');
    await expect(row.locator('[data-slot="session-count"]')).toHaveText('No sessions yet');
    await screenshot(page, testInfo, 'camps-created');
    await expectAccessible(page);
  });
});

const JUNIOR = { name: 'Junior Beach Volleyball Camp', slug: 'junior-beach-volleyball-camp' };

const campPage = (tenant: { slug: string }, slug = JUNIOR.slug) =>
  `/app/organizations/${tenant.slug}/camps/${slug}`;
const sessionRows = (page: Page) => page.locator('#sessions-list > li');
const openButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Add a session' }).first();
const addForm = (page: Page) => page.locator('#add-session form');
const addButton = (page: Page) => addForm(page).getByRole('button', { name: /^Add session/ });

async function fillSession(
  page: Page,
  session: { name: string; start: string; end: string; deadline: string },
) {
  await page.locator('#add-session #name').fill(session.name);
  await page.locator('#add-session #start-date').fill(session.start);
  await page.locator('#add-session #end-date').fill(session.end);
  await page.locator('#add-session #registration-deadline').fill(session.deadline);
}

const WEEK_1 = { name: 'Week 1', start: '2027-07-05', end: '2027-07-09', deadline: '2027-07-01' };
const WEEK_2 = { name: 'Week 2', start: '2027-07-12', end: '2027-07-16', deadline: '2027-07-08' };
const WEEK_3 = { name: 'Week 3', start: '2027-07-19', end: '2027-07-23', deadline: '2027-07-15' };

async function adminWithCamp(page: Page) {
  const admin = await memberOf(page, 'orgAdmin');
  await seedCamp(admin.tenant, { ...JUNIOR, locations: [PELICAN], minimumAge: 9, maximumAge: 14 });
  return { ...admin, camp: campPage(admin.tenant) };
}

test.describe('Camp sessions: adding', () => {
  test('a session added shows in date order with its places, and the next form keeps the times and places', async ({
    page,
  }, testInfo) => {
    const { camp, base } = await adminWithCamp(page);
    await page.goto(camp);
    for (const [added, week] of [WEEK_3, WEEK_1, WEEK_2].entries()) {
      await openButton(page).click();
      if (added === 0) {
        await page.locator('#add-session #daily-start-time').fill('09:00');
        await page.locator('#add-session #daily-end-time').fill('12:00');
        await page.locator('#add-session #places').fill('20');
      } else {
        await expect(page.locator('#add-session #name')).toHaveValue('');
        await expect(page.locator('#add-session #places')).toHaveValue('20');
      }
      await fillSession(page, week);
      await addButton(page).click();
      await expect(page.locator('#add-session')).toHaveCount(0);
      await expect(page.getByRole('main').getByText('Session added.')).toBeVisible();
      await expect(openButton(page)).toBeFocused();
    }

    await expect(sessionRows(page).locator('h3')).toHaveText(['Week 1', 'Week 2', 'Week 3']);
    const first = sessionRows(page).first();
    await expect(first.locator('[data-slot="session-places"]')).toHaveText('20 places');
    await expect(first.locator('[data-slot="session-dates"]')).toHaveText('Jul 5 – Jul 9, 2027');
    await expect(first.locator('[data-slot="session-times"]')).toHaveText('9 AM to 12 PM');
    await expect(first.locator('[data-slot="session-deadline"]')).toHaveText(
      'Registration closes Jul 1, 2027',
    );
    await screenshot(page, testInfo, 'camp-sessions');
    await expectAccessible(page);

    await page.goto(`${base}/camps`);
    await expect(rows(page).first().locator('[data-slot="session-count"]')).toHaveText(
      '3 sessions',
    );
  });
});

const MAYA = { kind: 'minor', minorName: 'Maya R.' } as const;

test.describe('Camp sessions: the waitlist', () => {
  const waitlistOf = (page: Page) => sessionRows(page).first().locator('app-camp-waitlist');
  const waitingToggle = (page: Page) =>
    sessionRows(page)
      .first()
      .getByRole('button', { name: /registered( \(\d+ waiting\))? in Week 1$/ });

  async function fullWithTwoWaiting(page: Page) {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      places: 1,
      registeredCount: 1,
    });
    const guardian = await seedUser(newUser('Guardian'));
    const player = await seedUser(newUser('Player'));
    await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
    await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 1', player, { kind: 'self' });
    return { ...admin, guardian, player };
  }

  test('lists who waits in the order they joined, with the guardian’s email, and offers no Promote while no place is free', async ({
    page,
  }, testInfo) => {
    const { camp, guardian, player } = await fullWithTwoWaiting(page);
    await page.goto(camp);
    await expect(waitingToggle(page)).toHaveText('1 of 1 registered (2 waiting) in Week 1');
    await expect(
      sessionRows(page)
        .first()
        .getByRole('button', { name: /^Delete/ }),
    ).toHaveCount(0);
    await expect(waitingToggle(page)).toHaveAttribute('aria-expanded', 'true');
    const rows = waitlistOf(page).getByRole('region').locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Maya R.');
    await expect(rows.nth(0)).toContainText(`Guardian: ${guardian.name}, ${guardian.email}`);
    await expect(rows.nth(1)).toContainText(player.name);
    await expect(rows.nth(1)).not.toContainText('Guardian');
    await expect(waitlistOf(page).getByRole('button')).toHaveCount(0);
    await expect(waitlistOf(page)).toContainText('No place is free. Raise the places first.');
    await screenshot(page, testInfo, 'camp-waitlist');
    await expectAccessible(page);
  });
});
