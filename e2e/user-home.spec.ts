import type { Locator, Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { seedPublishedCamp } from './support/camp';
import { seedCampRegistration, seedCampWaitlistEntry } from './support/camp-registrations';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { homeHeading } from './support/home';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { seedPublishedTraining } from './support/training';
import {
  seedTrainingRegistration,
  seedTrainingWaitlistEntry,
} from './support/training-registrations';
import { newUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'Alpha Beach';
const ADDRESS = '1 Alpha Road, Corpus Christi, TX 78412';
const LEAGUE = 'Sunday Reverse Coed 4s';
const CAMP_SLUG = 'junior-beach-volleyball-camp';
const SERIES_SLUG = 'tuesday-serving-clinic';
const DROP_IN_SLUG = 'thursday-drop-in-clinic';

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const classes = (firstInDays: number, allowSingleRegistration = false) => ({
  weekday: weekdayOf(dateFromToday(firstInDays)),
  startTime: '18:00',
  endTime: '19:00',
  firstDate: dateFromToday(firstInDays),
  weeks: 3,
  placesPerClass: 12,
  registrationDeadline: dateFromToday(firstInDays - 2),
  allowSingleRegistration,
});

const week = (name: string, startInDays: number, places = 12) => ({
  name,
  startDate: dateFromToday(startInDays),
  endDate: dateFromToday(startInDays + 4),
  dailyStartTime: '09:00',
  dailyEndTime: '12:30',
  places,
  registrationDeadline: dateFromToday(startInDays - 7),
});

const main = (page: Page) => page.getByRole('main');
const programs = (page: Page) => page.getByRole('region', { name: 'Camps and training' });
const cardOf = (page: Page, program: string) =>
  programs(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3, name: program }) });

const factOf = (card: Locator, label: string) =>
  card
    .locator('dl > div')
    .filter({ has: card.page().locator('dt', { hasText: new RegExp(`^${label}$`) }) })
    .locator('dd');

const guardian = (): TestUser => ({ ...newUser('Guardian'), name: 'Gail Guardian' });

async function seedPrograms(names: { camp?: string; organization?: string } = {}) {
  const tenant = await seedTenant({
    name: names.organization ?? 'E2E Home Programs',
    locations: [{ name: PLACE, address: ADDRESS }],
    leagues: [{ name: LEAGUE, sport: 'beachVolleyball', locations: [PLACE] }],
  });
  await seedPublishedCamp(tenant, {
    name: names.camp ?? 'Junior Beach Volleyball Camp',
    slug: CAMP_SLUG,
    locations: [PLACE],
    minimumAge: 9,
    maximumAge: 17,
    sessions: [week('Week 1', 14), week('Week 4', 35, 1)],
  });
  await seedPublishedTraining(tenant, {
    name: 'Tuesday Serving Clinic',
    slug: SERIES_SLUG,
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    classes: classes(16),
  });
  await seedPublishedTraining(tenant, {
    name: 'Thursday Drop-in Clinic',
    slug: DROP_IN_SLUG,
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    classes: classes(17, true),
  });
  return tenant;
}

/** The shape of the guardian@ demo account: a child registered for Week 1 and waiting for the full Week 4, and a child waiting for a series and for one class. */
async function seedFamily(tenant: Tenant, user: TestUser) {
  const maya = { kind: 'minor', minorName: 'Maya R.' } as const;
  const sam = { kind: 'minor', minorName: 'Sam R.' } as const;
  await seedCampRegistration(tenant, CAMP_SLUG, 'Week 1', user, maya);
  await seedCampWaitlistEntry(tenant, CAMP_SLUG, 'Week 4', user, maya);
  await seedTrainingWaitlistEntry(tenant, DROP_IN_SLUG, user, maya);
  await seedTrainingWaitlistEntry(tenant, DROP_IN_SLUG, user, sam, dateFromToday(24));
  await seedTrainingRegistration(tenant, SERIES_SLUG, user, { kind: 'self' });
}

async function openHome(page: Page) {
  await page.goto('/app');
  await expect(homeHeading(page)).toBeVisible();
}

test.describe('/app: camps and training', () => {
  test('a guardian sees their child’s camp session and the waitlist entries, soonest first', async ({
    page,
  }, testInfo) => {
    const user = guardian();
    await signUp(page, user);
    const tenant = await seedPrograms();
    await seedFamily(tenant, user);
    await openHome(page);

    await expect(page).toHaveTitle('Home | Omni League');
    await expect(programs(page).getByRole('heading', { level: 2 })).toHaveText(
      'Camps and training',
    );
    await expect(main(page)).not.toContainText("You're not on a team yet");
    await expect(programs(page).getByRole('heading', { level: 3 })).toHaveText([
      'Junior Beach Volleyball Camp',
      'Tuesday Serving Clinic',
      'Thursday Drop-in Clinic',
      'Thursday Drop-in Clinic',
      'Junior Beach Volleyball Camp',
    ]);

    const week1 = cardOf(page, 'Junior Beach Volleyball Camp').first();
    await expect(week1).toContainText(`${tenant.name} · Week 1`);
    await expect(week1).toContainText('9 AM to 12:30 PM');
    await expect(week1.locator('dd', { hasText: PLACE })).toBeVisible();
    await expect(factOf(week1, 'Attending')).toHaveText('Maya R.');
    await expect(week1.locator('[data-slot="badge"]')).toHaveCount(0);

    const week4 = cardOf(page, 'Junior Beach Volleyball Camp').last();
    await expect(week4).toContainText(`${tenant.name} · Week 4`);
    await expect(week4.locator('[data-slot="badge"]')).toHaveText('Waitlist, position 1');

    const series = cardOf(page, 'Tuesday Serving Clinic');
    await expect(series).toContainText(`${tenant.name} · Series`);
    await expect(factOf(series, 'Next class')).toBeVisible();
    await expect(factOf(series, 'Attending')).toHaveText('You');

    const dropIn = cardOf(page, 'Thursday Drop-in Clinic');
    await expect(dropIn.first().locator('[data-slot="badge"]')).toHaveText('Waitlist, position 1');
    await expect(factOf(dropIn.first(), 'Attending')).toHaveText('Maya R.');
    await expect(dropIn.last().locator('[data-slot="badge"]')).toHaveText('Waitlist, position 2');
    await expect(factOf(dropIn.last(), 'Class')).toBeVisible();
    await expect(factOf(dropIn.last(), 'Attending')).toHaveText('Sam R.');

    await expectAccessible(page);
    await screenshot(page, testInfo, '367-home-camps-and-training');
  });
});
