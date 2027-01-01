import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant } from './support/tenant';
import {
  seedPublishedTraining,
  setTrainingClassRegistered,
  type PublishedTrainingSeed,
} from './support/training';
import { seedTrainingRegistration } from './support/training-registrations';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'North Beach Sand Courts';
const ADDRESS = '3500 Sandcourt Ln, Corpus Christi, TX 78402';
const FIRST_IN_DAYS = 14;

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const classes = (firstInDays: number, deadlineInDays = firstInDays - 2) => ({
  weekday: weekdayOf(dateFromToday(firstInDays)),
  startTime: '18:00',
  endTime: '19:00',
  firstDate: dateFromToday(firstInDays),
  weeks: 3,
  placesPerClass: 12,
  registrationDeadline: dateFromToday(deadlineInDays),
});

function clinic(name: string, over: Partial<PublishedTrainingSeed> = {}): PublishedTrainingSeed {
  const token = randomBytes(3).toString('hex');
  return {
    name: `${name} ${token}`,
    slug: `${name.toLowerCase().replace(/\s+/g, '-')}-${token}`,
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    classes: classes(FIRST_IN_DAYS),
    ...over,
  };
}

async function seed() {
  const tenant = await seedTenant({
    name: 'E2E Training Registration',
    locations: [{ name: PLACE, address: ADDRESS }],
  });
  const programs = {
    adult: clinic('Adult Clinic', { minimumAge: 18, maximumAge: 99 }),
    youth: clinic('Youth Clinic', { minimumAge: 9, maximumAge: 17 }),
    mixed: clinic('Mixed Clinic', { minimumAge: 14, maximumAge: 30 }),
    older: clinic('Older Clinic', { minimumAge: 16 }),
    open: clinic('Open Clinic'),
    closed: clinic('Closed Clinic', { classes: classes(10, -1) }),
    full: clinic('Full Clinic', { minimumAge: 18 }),
    draft: clinic('Secret Draft Clinic', { status: 'draft' }),
  };
  const paths: Record<keyof typeof programs, string> = {} as never;
  for (const [key, program] of Object.entries(programs)) {
    paths[key as keyof typeof programs] = await seedPublishedTraining(tenant, program);
  }
  await setTrainingClassRegistered(
    tenant,
    programs.full.slug,
    dateFromToday(FIRST_IN_DAYS + 7),
    12,
  );
  return { tenant, programs, paths };
}

const registerPathOf = (publicPath: string) => `/app${publicPath}/register`;

const classRows = (page: Page) => page.locator('#classes li');
const registerLink = (page: Page) => page.getByRole('link', { name: 'Register for the series' });
const registeredLine = (page: Page) => page.locator('[data-slot="series-registered"]');
const ageBox = (page: Page) =>
  page.getByRole('checkbox', {
    name: /^(I am|.+ is) (\d+ to \d+ years old|\d+ or (older|younger))/,
  });
const minorName = (page: Page) => page.getByRole('textbox', { name: 'Minor’s name' });
const registerButton = (page: Page) => page.getByRole('button', { name: 'Register', exact: true });
const alert = (page: Page) => page.locator('main [data-slot="alert"]');
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function expectEveryClassPlacesLeft(page: Page, left: number) {
  await expect(classRows(page)).toHaveCount(3);
  for (const index of [0, 1, 2]) {
    await expect(classRows(page).nth(index).locator('[data-slot="class-places"]')).toHaveText(
      `${left} places left`,
    );
  }
}

test.describe('register for a training series', () => {
  test('a signed-in adult ticks the age box and registers for the series, which takes one place in every class and reads "You\'re registered"', async ({
    page,
  }, testInfo) => {
    const { paths } = await seed();
    await signUp(page, newUser('Adult'));
    await page.goto(paths.adult);
    await expectEveryClassPlacesLeft(page, 12);
    await expect(page.locator('[data-slot="series-status"]')).toHaveText('Registration open');
    await expectAccessible(page);
    await screenshot(page, testInfo, '362-training-open');

    await registerLink(page).click();
    await expect(page).toHaveURL(`${baseURL}${registerPathOf(paths.adult)}`);
    await expect(page.getByRole('heading', { level: 1, name: /^Adult Clinic/ })).toBeVisible();
    await expect(page.getByRole('group', { name: "Who's attending" })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Me' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Add a minor' })).toHaveCount(0);
    await expect(ageBox(page)).not.toBeChecked();
    await expect(page).toHaveTitle(/^Register for a training series \| Adult Clinic/);
    await expectAccessible(page);
    await screenshot(page, testInfo, '362-register-form');

    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText('Confirm your age to continue.');
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '362-register-age-error');

    await ageBox(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveCount(0);
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${paths.adult}`, { timeout: 20_000 });
    await expect(registeredLine(page)).toHaveText("You're registered");
    await expectEveryClassPlacesLeft(page, 11);
    await expect(registerLink(page)).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '362-training-registered');

    // The register page was replaced in history, so Back does not return to it.
    await page.goBack();
    expect(page.url()).not.toContain('/register');

    await page.goto(registerPathOf(paths.adult));
    await expect(alert(page)).toContainText("You're registered for Adult Clinic");
    await expect(ageBox(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to the training page' })).toHaveAttribute(
      'href',
      paths.adult,
    );
    await expectAccessible(page);
  });
});

test.describe('a guardian registers a minor', () => {
  test('registers "Maya R." with the box ticked, which takes one place in every class and reads "Maya R. is registered"', async ({
    page,
  }, testInfo) => {
    const { paths } = await seed();
    await signUp(page, newUser('Guardian'));
    await page.goto(paths.youth);
    await registerLink(page).click();
    await expect(page.getByRole('radio', { name: 'Add a minor' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Me' })).toHaveCount(0);
    await expect(ageBox(page)).toHaveAccessibleName(/^This minor is 9 to 17 years old on /);

    await minorName(page).fill('  Maya   R. ');
    await expect(ageBox(page)).toHaveAccessibleName(/^Maya R\. is 9 to 17 years old on /);
    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText(
      "Confirm Maya R.'s age to continue.",
    );
    await ageBox(page).click();
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${paths.youth}`, { timeout: 20_000 });
    await expect(registeredLine(page)).toHaveText('Maya R. is registered');
    await expectEveryClassPlacesLeft(page, 11);
    await expectAccessible(page);
    await screenshot(page, testInfo, '362-training-child-registered');
  });
});

const singleClasses = { ...classes(FIRST_IN_DAYS), allowSingleRegistration: true };

const classRow = (page: Page, index: number) => page.locator('#classes li').nth(index);
const classLink = (page: Page, index: number) =>
  classRow(page, index).locator('a[data-slot="button"]');
const classPlaces = (page: Page, index: number) =>
  classRow(page, index).locator('[data-slot="class-places"]');

async function classPathOf(page: Page, index: number): Promise<string> {
  const href = await classLink(page, index).getAttribute('href');
  expect(href).toMatch(/\/register\?class=/);
  return href!;
}

test.describe('the series waitlist', () => {
  const SELF = { kind: 'self' } as const;
  const waitingLines = (page: Page) => page.locator('[data-slot="series-waitlist"]');
  const joinLink = (page: Page) =>
    page.getByRole('link', { name: 'Join the waitlist for the series' });
  const joinButton = (page: Page) =>
    page.getByRole('button', { name: 'Join the waitlist', exact: true });

  /** One place in every class, held by another account, so every class is full. */
  async function fullSeries(over: Partial<PublishedTrainingSeed> = {}) {
    const tenant = await seedTenant({
      name: 'E2E Training Waitlist',
      locations: [{ name: PLACE, address: ADDRESS }],
    });
    const program = clinic('Waitlist Clinic', {
      classes: { ...classes(FIRST_IN_DAYS), placesPerClass: 1 },
      ...over,
    });
    const path = await seedPublishedTraining(tenant, program);
    const holder = await seedUser(newUser('Holder'));
    await seedTrainingRegistration(tenant, program.slug, holder, SELF);
    return { tenant, program, path };
  }

  test('a person joins the waitlist of a full series, and the training page reads their position, also after a reload', async ({
    page,
  }, testInfo) => {
    const { path, program } = await fullSeries({ minimumAge: 18, maximumAge: 99 });
    await signUp(page, newUser('Joiner'));
    await page.goto(path);
    await expect(classRows(page).first().locator('[data-slot="class-places"]')).toHaveText('Full');
    await expect(registerLink(page)).toHaveCount(0);
    await expect(waitingLines(page)).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '365-training-full');

    await joinLink(page).click();
    await expect(page).toHaveURL(`${baseURL}${registerPathOf(path)}`);
    await expect(page).toHaveTitle(
      new RegExp(`^Join the waitlist for a training series \\| ${program.name}`),
    );
    await expect(page.locator('form [role="note"]')).toContainText('A class is full.');
    await expect(page.getByRole('radio', { name: 'Me' })).toBeChecked();
    await expectAccessible(page);
    await screenshot(page, testInfo, '365-join-form');

    await joinButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText('Confirm your age to continue.');
    await ageBox(page).click();
    await joinButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${path}`, { timeout: 20_000 });
    await expect(waitingLines(page)).toHaveText("You're on the waitlist, position 1");
    await expect(joinLink(page)).toHaveCount(0);
    await expect(registeredLine(page)).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '365-training-waiting');

    await page.reload();
    await expect(waitingLines(page)).toHaveText("You're on the waitlist, position 1");
    await page.goto(registerPathOf(path));
    await expect(alert(page)).toContainText(`You're on the waitlist for ${program.name}`);
    await expect(page.locator('form')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '365-register-waiting');
  });
});

test.describe('the waitlist of one class', () => {
  const SELF = { kind: 'self' } as const;
  const FULL_CLASS = 1;
  const classWaitLines = (page: Page, index: number) =>
    classRow(page, index).locator('[data-slot="class-waitlist"]');
  const joinClassLink = (page: Page, index: number) =>
    classRow(page, index).getByRole('link', { name: /^Join the waitlist for / });
  const joinButton = (page: Page) =>
    page.getByRole('button', { name: 'Join the waitlist', exact: true });
  const classDay = (week: number) => dateFromToday(FIRST_IN_DAYS + week * 7);

  async function fullClass(over: Partial<PublishedTrainingSeed> = {}) {
    const tenant = await seedTenant({
      name: 'E2E Class Waitlist',
      locations: [{ name: PLACE, address: ADDRESS }],
    });
    const program = clinic('Class Waitlist Clinic', {
      classes: { ...singleClasses, placesPerClass: 1 },
      ...over,
    });
    const path = await seedPublishedTraining(tenant, program);
    const holder = await seedUser(newUser('Holder'));
    await seedTrainingRegistration(tenant, program.slug, holder, SELF, classDay(FULL_CLASS));
    return { tenant, program, path };
  }

  test('a person joins the waitlist of a full class, and the class reads "You\'re on the waitlist, position 1", also after a reload', async ({
    page,
  }, testInfo) => {
    const { path, program } = await fullClass({ minimumAge: 18, maximumAge: 99 });
    await signUp(page, newUser('Joiner'));
    await page.goto(path);
    await expect(classPlaces(page, FULL_CLASS)).toHaveText('Full');
    await expect(classLink(page, 0)).toHaveText(/^Register for /);
    await expect(classLink(page, FULL_CLASS)).toHaveText(/^Join the waitlist for \w{3}, /);
    await expect(classWaitLines(page, FULL_CLASS)).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '368-training-class-full');

    const href = await classPathOf(page, FULL_CLASS);
    await classLink(page, FULL_CLASS).click();
    await expect(page).toHaveURL(`${baseURL}${href}`);
    await expect(page).toHaveTitle(
      new RegExp(`^Join the waitlist for a class \\| ${program.name}`),
    );
    await expect(page.locator('form [role="note"]')).toContainText('This class is full.');
    await expect(page.getByRole('radio', { name: 'Me' })).toBeChecked();
    await expectAccessible(page);
    await screenshot(page, testInfo, '368-join-class-form');

    await joinButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText('Confirm your age to continue.');
    await ageBox(page).click();
    await joinButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${path}`, { timeout: 20_000 });
    await expect(classWaitLines(page, FULL_CLASS)).toHaveText("You're on the waitlist, position 1");
    await expect(joinClassLink(page, FULL_CLASS)).toHaveCount(0);
    await expect(classWaitLines(page, 0)).toHaveCount(0);
    await expect(classLink(page, 0)).toHaveText(/^Register for /);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '368-training-class-waiting');

    await page.reload();
    await expect(classWaitLines(page, FULL_CLASS)).toHaveText("You're on the waitlist, position 1");
    await page.goto(href);
    await expect(alert(page)).toContainText("You're on the waitlist for ");
    await expect(page.locator('form')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '368-register-class-waiting');
  });
});
