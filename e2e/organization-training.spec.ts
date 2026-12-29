import type { Page } from '@playwright/test';
import { checkReflow, expectAccessible } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type TenantSeed } from './support/tenant';
import { seedTraining, seedTrainingClasses } from './support/training';
import {
  seedTrainingRegistration,
  seedTrainingWaitlistEntry,
} from './support/training-registrations';
import { newUser, seedUser } from './support/users';
import { ENTRY_ROWS } from './support/waitlist-limit';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PELICAN = 'Pelican Shoals Sand Courts';
const LOCATIONS = [{ name: PELICAN, address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418' }];

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Training', locations: LOCATIONS, ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const main = (page: Page) => page.getByRole('main');
const form = (page: Page) => page.locator('#create-training form');
const submit = (page: Page) =>
  form(page).getByRole('button', { name: /^Create draft training program/ });
const createButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Create a training program', exact: true });
const notice = (page: Page) =>
  page.getByRole('main').getByRole('status').filter({ hasText: 'created' });

async function fillValid(page: Page, name: string) {
  await page.locator('#name').fill(name);
  await chooseChip(chipLabel(page, 'Beach volleyball'));
  await page.locator('#coach-name').fill('Dana Ruiz');
}

const SERVING = { name: 'Tuesday Serving Clinic', slug: 'tuesday-serving-clinic' };

// Two weeks out, so the registration deadline can fall before the first class.
function firstTuesdayTwoWeeksOut(): string {
  for (let days = 14; ; days++) {
    const date = dateFromToday(days);
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === 2) return date;
  }
}

async function fillPattern(page: Page, first: string) {
  await chipLabel(page, 'Tuesday').click();
  await page.locator('#start-time').fill('18:00');
  await page.locator('#end-time').fill('19:00');
  await page.locator('#first-date').fill(first);
  await page.locator('#weeks').fill('8');
  await page.locator('#places-per-class').fill('12');
  await page.locator('#registration-deadline').fill(dateFromToday(7));
}

const classRows = (page: Page) => page.locator('#classes-list > li');
const scheduleSubmit = (page: Page) =>
  page.locator('#schedule form').getByRole('button', { name: /^Schedule classes/ });

test.describe('Training: scheduling the classes', () => {
  test('the success notice links to the management page, and an org admin schedules 8 classes on consecutive Tuesdays', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/training`);
    await createButton(page).click();
    await fillValid(page, 'Tuesday Serving Clinic');
    await submit(page).click();
    await expect(form(page)).toHaveCount(0);
    const next = notice(page).getByRole('link', { name: 'Schedule classes' });
    await expect(next).toHaveAttribute('href', `${base}/training/tuesday-serving-clinic#schedule`);
    await next.click();

    await expect(page).toHaveURL(new RegExp(`/training/tuesday-serving-clinic#schedule$`));
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(
      'Tuesday Serving Clinic',
    );
    await expect(page).toHaveTitle(`Tuesday Serving Clinic | ${tenant.name} | Omni League`);
    await expect(page.getByText('No classes yet')).toBeVisible();
    await expect(page.locator('#schedule #weekday input').first()).toBeFocused();
    await screenshot(page, testInfo, 'training-page-empty');
    await expectAccessible(page);

    const first = firstTuesdayTwoWeeksOut();
    await fillPattern(page, first);
    await screenshot(page, testInfo, 'training-page-filled');
    await scheduleSubmit(page).click();

    await expect(page.locator('[data-slot="class-status"]')).toHaveText('8 classes scheduled.');
    await expect(classRows(page)).toHaveCount(8);
    const dates = await classRows(page).locator('[data-slot="class-date"]').allTextContents();
    expect(dates).toEqual(
      Array.from({ length: 8 }, (_, week) => {
        const date = new Date(`${dateFromToday(0)}T00:00:00Z`);
        const offset = (new Date(`${first}T00:00:00Z`).getTime() - date.getTime()) / 86_400_000;
        const classDate = new Date(date.getTime() + (offset + week * 7) * 86_400_000);
        return classDate.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'UTC',
        });
      }),
    );
    await expect(classRows(page).first().locator('[data-slot="class-times"]')).toHaveText(
      '6 PM to 7 PM',
    );
    await expect(classRows(page).first().locator('[data-slot="class-registered"]')).toHaveText(
      '0 of 12 registered',
    );
    await expect(page.locator('#schedule')).toHaveCount(0);
    await expect(page.locator('[data-slot="pattern"]')).toContainText('Tuesdays, 6 PM to 7 PM');
    await screenshot(page, testInfo, 'training-page-scheduled');
    await expectAccessible(page);
    expect(await checkReflow(page)).toMatchObject({ passed: true });

    await page.reload();
    await expect(classRows(page)).toHaveCount(8);
    await expect(page.locator('#schedule')).toHaveCount(0);
  });
});

test.describe('Training: the series waitlist', () => {
  const MAYA = { kind: 'minor', minorName: 'Maya R.' } as const;
  const SELF = { kind: 'self' } as const;
  const panel = (page: Page) => page.locator('app-training-waitlist');
  const waitingRows = (page: Page) => panel(page).locator(ENTRY_ROWS);
  const promoteButton = (page: Page) => panel(page).getByRole('button', { name: /^Promote/ });

  /** A published program whose every class holds `held` of `places`, so a series with `held` equal to `places` is full. */
  async function waitingProgram(page: Page, places: number, weeks = 3) {
    const admin = await memberOf(page, 'orgAdmin');
    await seedTraining(admin.tenant, { ...SERVING, locations: [PELICAN], coachName: 'Dana Ruiz' });
    await seedTrainingClasses(admin.tenant, SERVING.slug, {
      weekday: 2,
      startTime: '18:00',
      endTime: '19:00',
      firstDate: firstTuesdayTwoWeeksOut(),
      weeks,
      registrationDeadline: dateFromToday(7),
      allowSingleRegistration: true,
      placesPerClass: places,
    });
    await convexRun('testing:publishSeededTraining', {
      organizationSlug: admin.tenant.slug,
      trainingSlug: SERVING.slug,
    });
    const holder = await seedUser(newUser('Holder'));
    await seedTrainingRegistration(admin.tenant, SERVING.slug, holder, SELF);
    return { ...admin, path: `${admin.base}/training/${SERVING.slug}` };
  }

  test('with a place in every class, Promote registers the first person for the series at once, and the list and counts follow', async ({
    page,
  }, testInfo) => {
    const { tenant, path } = await waitingProgram(page, 2);
    const player = await seedUser(newUser('Player'));
    const guardian = await seedUser(newUser('Guardian'));
    await seedTrainingWaitlistEntry(tenant, SERVING.slug, player, SELF);
    await seedTrainingWaitlistEntry(tenant, SERVING.slug, guardian, MAYA);
    await page.goto(path);
    await expect(
      classRows(page)
        .first()
        .getByRole('button', { name: /registered in / }),
    ).toHaveText(/^1 of 2 registered in /);
    await expect(promoteButton(page)).toHaveCount(2);
    await expect(promoteButton(page).first()).not.toHaveAttribute('aria-disabled', 'true');
    await expect(promoteButton(page).first()).toHaveAccessibleName(`Promote ${player.name}`);
    await expect(promoteButton(page).nth(1)).toHaveAttribute('aria-disabled', 'true');
    await promoteButton(page).first().click();
    const result = panel(page).getByRole('status').filter({ hasText: 'has a place' });
    await expect(result).toContainText(
      `${player.name} has a place. Registered for every class of ${SERVING.name}.`,
    );
    await expect(result).toBeFocused();
    await expect(waitingRows(page)).toHaveCount(1);
    await expect(waitingRows(page).first()).toContainText('Maya R.');
    await expect(
      classRows(page)
        .first()
        .getByRole('button', { name: /registered in / }),
    ).toHaveText(/^2 of 2 registered in /);
    await expect(promoteButton(page)).toHaveAttribute('aria-disabled', 'true');
    await screenshot(page, testInfo, '365-waitlist-promoted');
    await expectAccessible(page);
  });
});
