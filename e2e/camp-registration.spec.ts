import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { seedPublishedCamp } from './support/camp';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'North Beach Sand Courts';
const ADULT = {
  name: 'Adult Beach Skills Camp',
  slug: 'adult-beach-skills-camp',
  locations: [PLACE],
  minimumAge: 18,
  maximumAge: 99,
};
const YOUTH = {
  name: 'Youth Beach Camp',
  slug: 'youth-beach-camp',
  locations: [PLACE],
  minimumAge: 9,
  maximumAge: 17,
};

const MIXED = {
  name: 'Open Ages Camp',
  slug: 'open-ages-camp',
  locations: [PLACE],
  minimumAge: 14,
  maximumAge: 30,
};

const week = (name: string, startInDays: number, deadlineInDays: number, places = 12) => ({
  name,
  startDate: dateFromToday(startInDays),
  endDate: dateFromToday(startInDays + 4),
  dailyStartTime: '09:00',
  dailyEndTime: '12:00',
  places,
  registrationDeadline: dateFromToday(deadlineInDays),
});

async function seed() {
  const tenant = await seedTenant({
    name: 'E2E Camp Registration',
    locations: [{ name: PLACE, address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' }],
  });
  const adult = await seedPublishedCamp(tenant, {
    ...ADULT,
    sessions: [
      week('Week 1', 30, 23),
      { ...week('Last place', 37, 30, 1), registeredCount: 1 },
      week('Closed week', 10, -2),
    ],
  });
  const youth = await seedPublishedCamp(tenant, {
    ...YOUTH,
    sessions: [
      week('Week 1', 30, 23),
      { ...week('Full week', 37, 30, 1), registeredCount: 1 },
      week('Later week', 44, 37),
    ],
  });
  const mixed = await seedPublishedCamp(tenant, {
    ...MIXED,
    sessions: [week('Week 1', 30, 23)],
  });
  const draft = await seedPublishedCamp(tenant, {
    ...ADULT,
    name: 'Secret Draft Camp',
    slug: 'secret-draft-camp',
    sessions: [week('Week 1', 30, 23)],
    status: 'draft',
  });
  return { tenant, adult, youth, mixed, draft };
}

async function sessionIds(tenant: Tenant, campSlug: string): Promise<Record<string, string>> {
  const camp = (await convexRun('camps:getPublicPage', {
    orgSlug: tenant.slug,
    campSlug,
  })) as { sessions: { name: string; sessionId: string }[] };
  return Object.fromEntries(camp.sessions.map(({ name, sessionId }) => [name, sessionId]));
}

const registerPath = (tenant: Tenant, campSlug: string, sessionId: string) =>
  `/app/organizations/${tenant.slug}/camps/${campSlug}/register?session=${sessionId}`;

const row = (page: Page, name: string) =>
  page.locator('#sessions li').filter({ has: page.getByRole('heading', { name, exact: true }) });
const ageBox = (page: Page) =>
  page.getByRole('checkbox', { name: /^(I am|.+ is) \d+ to \d+ years old/ });
const childName = (page: Page) => page.getByRole('textbox', { name: "Child's name" });
const registerButton = (page: Page) => page.getByRole('button', { name: 'Register', exact: true });
const joinButton = (page: Page) =>
  page.getByRole('button', { name: 'Join the waitlist', exact: true });
const alert = (page: Page) => page.locator('main [data-slot="alert"]');

test.describe('register for a camp session', () => {
  test('a signed-in adult ticks the age box and registers for Week 1, which takes one place and reads "You\'re registered"', async ({
    page,
  }, testInfo) => {
    const { tenant, adult } = await seed();
    const ids = await sessionIds(tenant, ADULT.slug);
    await signUp(page, newUser('Adult'));
    await page.goto(adult);
    await expect(row(page, 'Week 1')).toContainText('12 places left');
    await expect(row(page, 'Week 1')).toContainText('Registration open');
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-camp-open');

    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    const path = registerPath(tenant, ADULT.slug, ids['Week 1']);
    await expect(page).toHaveURL(`${baseURL}${path}`);
    await expect(page.getByRole('heading', { level: 1, name: ADULT.name })).toBeVisible();
    await expect(page.getByRole('group', { name: "Who's attending" })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Me' })).toBeChecked();
    await expect(ageBox(page)).not.toBeChecked();
    await expect(registerButton(page)).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-form');

    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText('Confirm your age to continue.');
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-age-error');

    await ageBox(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveCount(0);
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${adult}`, { timeout: 20_000 });
    await expect(row(page, 'Week 1').locator('[data-slot="session-registered"]')).toHaveText(
      "You're registered",
    );
    await expect(row(page, 'Week 1')).toContainText('11 places left');
    await expect(row(page, 'Week 1').getByRole('link')).toHaveCount(0);
    await expect(row(page, 'Last place').getByRole('link', { name: /^Register/ })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-camp-registered');

    // The register page was replaced in history, so Back does not return to it.
    await page.goBack();
    expect(page.url()).not.toContain('/register');

    await page.goto(path);
    await expect(alert(page)).toContainText("You're registered for Week 1.");
    await expect(ageBox(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to the camp page' })).toHaveAttribute(
      'href',
      adult,
    );
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-registered');
  });
});

test.describe('a guardian registers a child', () => {
  test('registers "Maya R." with the box ticked, which takes one place and reads "Maya R. is registered"', async ({
    page,
  }, testInfo) => {
    const { tenant, youth } = await seed();
    const ids = await sessionIds(tenant, YOUTH.slug);
    await signUp(page, newUser('Guardian'));
    await page.goto(youth);
    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    await expect(page).toHaveURL(`${baseURL}${registerPath(tenant, YOUTH.slug, ids['Week 1'])}`);

    await expect(page.getByRole('radio', { name: 'My child' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Me' })).toHaveCount(0);
    await expect(childName(page)).toBeVisible();
    await expect(ageBox(page)).toHaveAccessibleName(/^My child is 9 to 17 years old on /);
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-register-child-form');

    await childName(page).fill('Maya R.');
    await expect(ageBox(page)).toHaveAccessibleName(/^Maya R\. is 9 to 17 years old on .+\.$/);
    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText(
      "Confirm Maya R.'s age to continue.",
    );
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-register-child-age-error');

    await ageBox(page).click();
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${youth}`, { timeout: 20_000 });
    await expect(row(page, 'Week 1').locator('[data-slot="session-registered"]')).toHaveText(
      'Maya R. is registered',
    );
    await expect(row(page, 'Week 1')).toContainText('11 places left');
    await expect(
      row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }),
    ).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-camp-child-registered');
  });
});

test.describe('the waitlist of a full session', () => {
  const FULL_WEEK = 'Full week';
  const waitingLine = (page: Page) =>
    row(page, FULL_WEEK).locator('[data-slot="session-waitlist"]');

  test('a guardian joins for "Maya R.", which takes no place, and the camp page reads her position, also after a reload', async ({
    page,
  }, testInfo) => {
    const { tenant, youth } = await seed();
    const ids = await sessionIds(tenant, YOUTH.slug);
    const path = registerPath(tenant, YOUTH.slug, ids[FULL_WEEK]);
    await signUp(page, newUser('Guardian'));
    await page.goto(youth);
    await expect(row(page, FULL_WEEK)).toContainText('Full');
    await expect(row(page, FULL_WEEK).getByRole('link', { name: /^Register/ })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-camp-full');

    await row(page, FULL_WEEK)
      .getByRole('link', { name: 'Join the waitlist for Full week' })
      .click();
    await expect(page).toHaveURL(`${baseURL}${path}`);
    await expect(alert(page)).toContainText('This session is full.');
    await expect(registerButton(page)).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'My child' })).toBeChecked();
    await expect(ageBox(page)).toHaveAccessibleName(/^My child is 9 to 17 years old on /);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-join-form');

    await childName(page).fill('Maya R.');
    await joinButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText(
      "Confirm Maya R.'s age to continue.",
    );
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-join-age-error');

    await ageBox(page).click();
    await joinButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${youth}`, { timeout: 20_000 });
    await expect(waitingLine(page)).toHaveText('Maya R. is on the waitlist, position 1');
    await expect(row(page, FULL_WEEK)).toContainText('Full');
    await expect(row(page, FULL_WEEK).locator('[data-slot="session-registered"]')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-camp-waiting');

    await page.reload();
    await expect(waitingLine(page)).toHaveText('Maya R. is on the waitlist, position 1');
    await expectAccessible(page);

    // The register page was replaced in history, so Back does not return to it.
    await page.goBack();
    expect(page.url()).not.toContain('/register');
  });
});
