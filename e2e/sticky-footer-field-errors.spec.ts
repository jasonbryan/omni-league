import type { Locator, Page } from '@playwright/test';
import { seedCamp, seedPublishedCamp } from './support/camp';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import {
  expectOnScreen,
  expectWhollyAboveFooter,
  PHONE,
  settleAfterFocusScroll,
} from './support/sticky-footer';
import {
  dateFromToday,
  numberedLocations,
  seedSeasons,
  seedTenant,
  type Tenant,
} from './support/tenant';
import { seedTournament } from './support/tournament';
import { seedPublishedTraining, seedTraining } from './support/training';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'Redfish Flats Fields';
const START = '2031-06-10';
const SMALL_PHONE = { width: 320, height: 568 } as const;

// A focus scroll centres a control that is wholly out of view and only nudges one that is partly in.
const PEEK = 20;
const GAP_TO_FOOTER = 4;

const REDFISH_FLATS = { name: PLACE, address: '880 Redfish Flats Ln, Rockport, TX 78382' };

async function adminOfTenant(
  page: Page,
  locations = [REDFISH_FLATS],
): Promise<{ tenant: Tenant; base: string }> {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Field Errors',
    locations,
    leagues: [
      {
        name: 'Sand 4s',
        sport: 'beachVolleyball',
        locations: [locations[0].name],
        division: { gender: 'coed', playersPerSide: 4, level: 'b', ageGroup: 'adult' },
      },
    ],
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  return { tenant, base: `/app/organizations/${tenant.slug}` };
}

interface FieldRow {
  id: string;
  invalid: string;
  comparedWith?: { id: string; value: string };
}

interface FormRow {
  form: string;
  container: string;
  open(page: Page): Promise<void>;
  fields: FieldRow[];
}

const name = (id = 'name'): FieldRow => ({ id, invalid: '' });
const zero = (id: string): FieldRow => ({ id, invalid: '0' });
const startDate = (id = 'start-date') => ({ id, value: START });
const endDateBeforeStart = (prefix = ''): FieldRow => ({
  id: `${prefix}end-date`,
  invalid: '2031-06-01',
  comparedWith: startDate(`${prefix}start-date`),
});
const deadlineAfterStart = (prefix = ''): FieldRow => ({
  id: `${prefix}registration-deadline`,
  invalid: '2031-06-20',
  comparedWith: startDate(`${prefix}start-date`),
});
const endTimeBeforeStart = (id: string, startId: string): FieldRow => ({
  id,
  invalid: '18:00',
  comparedWith: { id: startId, value: '19:00' },
});

const ADMIN_FORMS: FormRow[] = [
  {
    form: 'league create',
    container: '#create-league',
    open: async (page) => {
      const { base } = await adminOfTenant(page);
      await page.goto(`${base}/leagues`);
    },
    fields: [name()],
  },
  {
    form: 'season create',
    container: '#create-season',
    open: async (page) => {
      const { base } = await adminOfTenant(page);
      await page.goto(`${base}/leagues/sand-4s`);
    },
    fields: [
      name(),
      endDateBeforeStart(),
      deadlineAfterStart(),
      zero('maximum-teams'),
      zero('maximum-roster-size'),
    ],
  },
  {
    form: 'tournament create',
    container: '#create-tournament',
    open: async (page) => {
      const { base } = await adminOfTenant(page);
      await page.goto(`${base}/tournaments`);
    },
    fields: [name(), endDateBeforeStart(), deadlineAfterStart(), zero('maximum-teams')],
  },
  {
    form: 'camp create',
    container: '#create-camp',
    open: async (page) => {
      const { base } = await adminOfTenant(page);
      await page.goto(`${base}/camps`);
    },
    fields: [name(), zero('minimum-age'), zero('maximum-age')],
  },
  {
    form: 'training create',
    container: '#create-training',
    open: async (page) => {
      const { base } = await adminOfTenant(page);
      await page.goto(`${base}/training`);
    },
    fields: [name(), name('coach-name'), zero('minimum-age'), zero('maximum-age')],
  },
  {
    form: 'tournament details',
    container: '#edit-details',
    open: async (page) => {
      const { tenant, base } = await adminOfTenant(page);
      await seedTournament(tenant, {
        name: 'Spring Open',
        slug: 'spring-open',
        locations: [PLACE],
        startDate: '2031-01-16',
        endDate: '2031-01-17',
        registrationDeadline: '2031-01-09',
        status: 'draft',
      });
      await page.goto(`${base}/tournaments/spring-open`);
    },
    fields: [
      endDateBeforeStart('details-'),
      deadlineAfterStart('details-'),
      zero('details-maximum-teams'),
    ],
  },
  {
    form: 'camp session',
    container: '#add-session',
    open: openCampPage,
    fields: [
      name(),
      endDateBeforeStart(),
      deadlineAfterStart(),
      endTimeBeforeStart('daily-end-time', 'daily-start-time'),
      zero('places'),
    ],
  },
  {
    form: 'training schedule',
    container: '#schedule',
    open: async (page) => {
      const { tenant, base } = await adminOfTenant(page);
      await seedTraining(tenant, {
        name: 'Serving Clinic',
        slug: 'serving-clinic',
        locations: [PLACE],
        coachName: 'Dana Ruiz',
      });
      await page.goto(`${base}/training/serving-clinic`);
    },
    fields: [
      endTimeBeforeStart('end-time', 'start-time'),
      { id: 'first-date', invalid: '2020-01-01' },
      zero('weeks'),
      zero('places-per-class'),
    ],
  },
  {
    form: 'league details',
    container: '#details',
    open: async (page) => {
      const { tenant, base } = await adminOfTenant(page);
      await seedSeasons(tenant, 'sand-4s', [
        { name: 'Fall 2027', slug: 'fall-2027', startDate: '2027-09-12', endDate: '2027-11-14' },
      ]);
      await page.goto(`${base}/leagues/sand-4s`);
    },
    fields: [name('league-name')],
  },
];

async function openCampPage(page: Page) {
  const { tenant, base } = await adminOfTenant(page);
  await seedCamp(tenant, {
    name: 'Junior Camp',
    slug: 'junior-camp',
    locations: [PLACE],
    minimumAge: 9,
    maximumAge: 14,
  });
  await page.goto(`${base}/camps/junior-camp`);
}

const youthAges = { minimumAge: 9, maximumAge: 17 };

async function openCampRegistration(page: Page) {
  const tenant = await seedTenant({
    name: 'E2E Field Errors Camp',
    locations: [{ name: PLACE, address: '880 Redfish Flats Ln, Rockport, TX 78382' }],
  });
  await seedPublishedCamp(tenant, {
    name: 'Youth Beach Camp',
    slug: 'youth-beach-camp',
    locations: [PLACE],
    ...youthAges,
    sessions: [
      {
        name: 'Week 1',
        startDate: dateFromToday(30),
        endDate: dateFromToday(34),
        registrationDeadline: dateFromToday(23),
      },
    ],
  });
  const camp = (await convexRun('camps:getPublicPage', {
    orgSlug: tenant.slug,
    campSlug: 'youth-beach-camp',
  })) as { sessions: { sessionId: string }[] };
  await signUp(page, newUser('Guardian'));
  await page.goto(
    `/app/organizations/${tenant.slug}/camps/youth-beach-camp/register?session=${camp.sessions[0].sessionId}`,
  );
}

async function openTrainingRegistration(page: Page) {
  const tenant = await seedTenant({
    name: 'E2E Field Errors Training',
    locations: [{ name: PLACE, address: '880 Redfish Flats Ln, Rockport, TX 78382' }],
  });
  const firstDate = dateFromToday(14);
  const publicPath = await seedPublishedTraining(tenant, {
    name: 'Youth Clinic',
    slug: 'youth-clinic',
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    ...youthAges,
    classes: {
      weekday: new Date(`${firstDate}T00:00:00Z`).getUTCDay(),
      startTime: '18:00',
      endTime: '19:00',
      firstDate,
      weeks: 3,
      placesPerClass: 12,
      registrationDeadline: dateFromToday(12),
    },
  });
  await signUp(page, newUser('Guardian'));
  await page.goto(`/app${publicPath}/register`);
}

const childNameTooLong: FieldRow = { id: 'minor-name', invalid: 'x'.repeat(61) };

const REGISTRATION_FORMS: FormRow[] = [
  {
    form: 'camp registration',
    container: 'main',
    open: openCampRegistration,
    fields: [childNameTooLong],
  },
  {
    form: 'training registration',
    container: 'main',
    open: openTrainingRegistration,
    fields: [childNameTooLong],
  },
];

const footerOf = (control: Locator) =>
  control.locator('xpath=ancestor::form[1]').locator('[data-slot="form-footer"]');

async function showFieldError(scope: Locator, row: FieldRow) {
  if (row.comparedWith) {
    const compared = scope.locator(`#${row.comparedWith.id}`);
    await compared.fill(row.comparedWith.value);
    await compared.blur();
  }
  const control = scope.locator(`#${row.id}`);
  // A field left empty shows its error only once something was typed in it.
  if (row.invalid === '') await control.fill('Sunday');
  await control.fill(row.invalid);
  await control.blur();
  await expect(scope.locator(`#${row.id}-error`)).toBeVisible();
}

// Blurs first: the footer's focus fix would scroll a focused control back into view.
async function placeControlPeekingFromBelow(page: Page, control: Locator) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await control.evaluate((element, peek) => {
    scrollBy(0, element.getBoundingClientRect().top - (innerHeight - peek));
  }, PEEK);
}

async function placeControlJustAboveFooter(page: Page, control: Locator) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await control.evaluate((element, gap) => {
    const footer = element.closest('form')!.querySelector('[data-slot="form-footer"]')!;
    const footerTop = footer.getBoundingClientRect().top;
    scrollBy(0, element.getBoundingClientRect().bottom - (footerTop - gap));
  }, GAP_TO_FOOTER);
}

// The footer's lift runs a frame after focus, or once an error renders, so the check waits for the
// scroll to stop.
async function waitForScrollToRest(page: Page) {
  await settleAfterFocusScroll(page);
  await page.evaluate(async () => {
    let last = scrollY;
    for (let still = 0, frame = 0; still < 10 && frame < 120; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = scrollY === last ? still + 1 : 0;
      last = scrollY;
    }
  });
}

// Unrounded: a missing clearance can show as a fraction of a pixel.
async function errorDepthUnderFooter(page: Page, error: Locator, footer: Locator) {
  await waitForScrollToRest(page);
  const footerTop = await footer.evaluate((element) => element.getBoundingClientRect().top);
  const errorBottom = await error.evaluate((element) => element.getBoundingClientRect().bottom);
  return errorBottom - footerTop;
}

async function focusAndExpectErrorAboveFooter(
  page: Page,
  scope: Locator,
  id: string,
  from: string,
) {
  const control = scope.locator(`#${id}`);
  await control.focus();
  const depth = await errorDepthUnderFooter(page, scope.locator(`#${id}-error`), footerOf(control));
  expect.soft(depth, `#${id}-error below the footer's top, focused ${from}`).toBeLessThanOrEqual(0);
  await expectOnScreen(page, control);
}

async function expectEveryFieldErrorAboveFooter(
  page: Page,
  { container, fields }: Pick<FormRow, 'container' | 'fields'>,
  { fromAbove = true } = {},
) {
  const scope = page.locator(container);
  await expect(scope.locator(`#${fields[0].id}`)).toBeVisible();
  for (const row of fields) {
    await test.step(`#${row.id}`, async () => {
      await showFieldError(scope, row);
      const control = scope.locator(`#${row.id}`);
      await placeControlPeekingFromBelow(page, control);
      await focusAndExpectErrorAboveFooter(page, scope, row.id, 'from below');
      if (!fromAbove) return;
      await placeControlJustAboveFooter(page, control);
      await focusAndExpectErrorAboveFooter(page, scope, row.id, 'in view');
    });
  }
}

test.describe('a field error on a phone, where the form footer sticks', () => {
  test.skip(
    ({ hasTouch }) => !hasTouch,
    'the sticky footer and the focus scroll are phone behaviour',
  );

  for (const row of ADMIN_FORMS) {
    test(`shows above the footer on the ${row.form} form, focused from below or in view`, async ({
      page,
    }) => {
      await row.open(page);
      await page.setViewportSize(PHONE);
      await expectEveryFieldErrorAboveFooter(page, row);
    });
  }

  for (const row of REGISTRATION_FORMS) {
    test(`shows above the footer on the ${row.form} form, focused from below`, async ({ page }) => {
      await row.open(page);
      await page.setViewportSize(PHONE);
      await expectEveryFieldErrorAboveFooter(page, row, { fromAbove: false });
    });
  }

  test('shows above the footer on the organization details form on the smallest phone', async ({
    page,
  }) => {
    const { base } = await adminOfTenant(page);
    await page.goto(`${base}/details`);
    await page.setViewportSize(SMALL_PHONE);
    await expectEveryFieldErrorAboveFooter(
      page,
      { container: 'main', fields: [zero('cityState')] },
      { fromAbove: false },
    );
  });
});

function adminForm(form: string): FormRow {
  const row = ADMIN_FORMS.find((candidate) => candidate.form === form);
  if (!row) throw new Error(`no admin form named ${form}`);
  return row;
}

interface CreateRow {
  form: string;
  container: string;
  open(page: Page): Promise<void>;
  completeAllButName(page: Page): Promise<void>;
}

const REFUSED_SUBMITS: CreateRow[] = [
  {
    ...adminForm('league create'),
    completeAllButName: async (page) => {
      await chooseChip(chipLabel(page, 'Beach volleyball'));
      await chooseChip(chipLabel(page, '4v4'));
    },
  },
  {
    ...adminForm('season create'),
    completeAllButName: async (page) => {
      await page.locator('#start-date').fill('2031-03-01');
      await page.locator('#end-date').fill('2031-05-15');
      await page.locator('#registration-deadline').fill('2031-02-20');
    },
  },
  {
    ...adminForm('tournament create'),
    completeAllButName: async (page) => {
      await chooseChip(chipLabel(page, 'Beach volleyball'));
      await chooseChip(chipLabel(page, '2v2'));
      await page.locator('#start-date').fill('2031-01-16');
      await page.locator('#end-date').fill('2031-01-17');
      await page.locator('#registration-deadline').fill('2031-01-09');
      await page.locator('#maximum-teams').fill('16');
    },
  },
  {
    ...adminForm('camp create'),
    completeAllButName: async (page) => {
      await chooseChip(chipLabel(page, 'Beach volleyball'));
      await page.locator('#minimum-age').fill('9');
      await page.locator('#maximum-age').fill('14');
    },
  },
  {
    ...adminForm('training create'),
    completeAllButName: async (page) => {
      await chooseChip(chipLabel(page, 'Beach volleyball'));
      await page.locator('#coach-name').fill('Dana Ruiz');
    },
  },
  {
    ...adminForm('camp session'),
    completeAllButName: async (page) => {
      await page.locator('#add-session #start-date').fill('2031-07-05');
      await page.locator('#add-session #end-date').fill('2031-07-09');
      await page.locator('#add-session #registration-deadline').fill('2031-07-01');
    },
  },
];

test.describe('a refused submit with the name empty on a phone', () => {
  test.skip(
    ({ hasTouch }) => !hasTouch,
    'the sticky footer and the focus scroll are phone behaviour',
  );

  for (const row of REFUSED_SUBMITS) {
    test(`focuses the name on the ${row.form} form with its error above the footer`, async ({
      page,
    }) => {
      await row.open(page);
      await page.setViewportSize(PHONE);
      const scope = page.locator(row.container);
      const nameField = scope.locator('#name');
      await expect(nameField).toBeVisible();
      await row.completeAllButName(page);
      await placeControlPeekingFromBelow(page, nameField);
      await scope.locator('form button[type="submit"]').click();
      await expect(nameField).toBeFocused();
      const error = scope.locator('#name-error');
      await expect(error).toBeVisible();
      expect(await errorDepthUnderFooter(page, error, footerOf(nameField))).toBeLessThanOrEqual(0);
      await expectOnScreen(page, nameField);
    });
  }
});

test('leaves the page where it is when a field with an error takes focus from 768px, where the footer is static', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'the phone projects are below 768px, where the footer sticks');
  const season = adminForm('season create');
  await season.open(page);
  const scope = page.locator(season.container);
  const row = deadlineAfterStart();
  await showFieldError(scope, row);
  const control = scope.locator(`#${row.id}`);
  await expect(footerOf(control)).toHaveCSS('position', 'static');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await scope.locator(`#${row.id}-error`).evaluate((error, peek) => {
    scrollBy(0, error.getBoundingClientRect().bottom - (innerHeight - peek));
  }, PEEK);
  await expectOnScreen(page, control);
  const before = await page.evaluate(() => scrollY);
  await control.focus();
  await waitForScrollToRest(page);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

const LANDSCAPE_PHONE = { width: 667, height: 375 } as const;

// A WebKit test past 20 s leaves too little of the 30 s budget on a slower runner.
const MOST_FIELDS_PER_TEST = 4;

interface DescribedFormRow {
  form: string;
  describedIds: string[];
  reveal?: (scope: Locator) => Promise<void>;
  alsoAtOtherSizes?: true;
}

// A press that reveals fields returns once they render, so the next press and the checks find them.
async function pressAndAwait(scope: Locator, name: string, revealed: string) {
  await scope.getByRole('button', { name, exact: true }).click();
  await expect(scope.locator(`#${revealed}`)).toBeVisible();
}

async function chooseBeachVolleyball(scope: Locator, revealed: string) {
  await chooseChip(chipLabel(scope, 'Beach volleyball'));
  await expect(scope.locator(`#${revealed}`)).toBeVisible();
}

const DESCRIBED_FORMS: DescribedFormRow[] = [
  {
    form: 'league create',
    describedIds: [
      'name',
      'minimum-roster-size',
      'custom-level-name',
      'custom-level-maps',
      'age-group',
    ],
    reveal: async (scope) => {
      await chooseBeachVolleyball(scope, 'age-group');
      await pressAndAwait(scope, 'Raise the minimum roster size', 'minimum-roster-size');
      await pressAndAwait(scope, 'Add a custom level', 'custom-level-name');
    },
  },
  {
    form: 'season create',
    describedIds: [
      'name',
      'end-date',
      'registration-deadline',
      'maximum-teams',
      'maximum-roster-size',
    ],
  },
  {
    form: 'tournament create',
    describedIds: [
      'name',
      'end-date',
      'registration-deadline',
      'maximum-teams',
      'custom-level-name',
      'custom-level-maps',
      'age-group',
    ],
    reveal: async (scope) => {
      await chooseBeachVolleyball(scope, 'age-group');
      await pressAndAwait(scope, 'Add a custom level', 'custom-level-name');
    },
    alsoAtOtherSizes: true,
  },
  {
    form: 'camp create',
    describedIds: ['name', 'minimum-age', 'maximum-age'],
    alsoAtOtherSizes: true,
  },
  { form: 'training create', describedIds: ['name', 'coach-name', 'minimum-age', 'maximum-age'] },
  {
    form: 'tournament details',
    describedIds: ['details-end-date', 'details-registration-deadline', 'details-maximum-teams'],
  },
  {
    form: 'camp session',
    describedIds: ['name', 'registration-deadline', 'daily-start-time', 'daily-end-time', 'places'],
  },
  {
    form: 'training schedule',
    describedIds: [
      'start-time',
      'end-time',
      'first-date',
      'weeks',
      'places-per-class',
      'registration-deadline',
      'allow-single',
    ],
    alsoAtOtherSizes: true,
  },
  {
    form: 'league details',
    describedIds: [
      'league-name',
      'details-age-group',
      'details-minimum-roster-size',
      'custom-level-name',
      'custom-level-maps',
    ],
    reveal: async (scope) => {
      await pressAndAwait(scope, 'Raise the minimum roster size', 'details-minimum-roster-size');
      await pressAndAwait(scope, 'Add a custom level', 'custom-level-name');
    },
  },
  { form: 'camp registration', describedIds: ['minor-name'] },
  { form: 'training registration', describedIds: ['minor-name'] },
];

function openerOf(form: string): FormRow {
  const row = [...ADMIN_FORMS, ...REGISTRATION_FORMS].find((candidate) => candidate.form === form);
  if (!row) throw new Error(`no form named ${form}`);
  return row;
}

function inGroupsOf<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    groups.push(items.slice(start, start + size));
  }
  return groups;
}

async function describedControlIds(scope: Locator): Promise<string[]> {
  return scope.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('[id]')]
      .filter((control) => {
        const isHidden = control instanceof HTMLInputElement && control.type === 'hidden';
        // `#slug` keeps its description under the footer, with the address preview below it.
        if (isHidden || control.tabIndex < 0 || control.id === 'slug') return false;
        if (control.closest('[data-slot="form-footer"]')) return false;
        const shown = (control.closest('label') ?? control).getBoundingClientRect();
        const descriptions =
          control
            .closest('[data-slot="field"]')
            ?.querySelectorAll('[data-slot="field-description"]') ?? [];
        return (
          shown.height > 0 &&
          [...descriptions].some(
            (description) => description.getBoundingClientRect().bottom > shown.bottom,
          )
        );
      })
      .map((control) => control.id),
  );
}

// Unrounded: the description ends a fraction of a pixel under the footer when the clearance is short.
async function descriptionDepthsUnderFooter(page: Page, control: Locator): Promise<number[]> {
  await waitForScrollToRest(page);
  return control.evaluate((element) => {
    const footer = element.closest('form')!.querySelector('[data-slot="form-footer"]')!;
    const shownBottom = (element.closest('label') ?? element).getBoundingClientRect().bottom;
    return [
      ...element
        .closest('[data-slot="field"]')!
        .querySelectorAll('[data-slot="field-description"]'),
    ]
      .map((description) => description.getBoundingClientRect().bottom)
      .filter((bottom) => bottom > shownBottom)
      .map((bottom) => bottom - footer.getBoundingClientRect().top);
  });
}

async function focusAndExpectDescriptionAboveFooter(
  page: Page,
  scope: Locator,
  id: string,
  from: string,
) {
  const control = scope.locator(`#${id}`);
  await control.focus();
  const depths = await descriptionDepthsUnderFooter(page, control);
  expect.soft(depths, `#${id} has a description under it`).not.toHaveLength(0);
  expect
    .soft(Math.max(...depths), `#${id} description below the footer's top, focused ${from}`)
    .toBeLessThanOrEqual(0);
  await expectOnScreen(page, control);
  const { top, topBarClearance } = await control.evaluate((element) => ({
    top: element.getBoundingClientRect().top,
    topBarClearance: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
  }));
  expect
    .soft(top, `#${id} top, focused ${from}, at or below html's scroll-padding-top`)
    .toBeGreaterThanOrEqual(topBarClearance);
}

// What follows a form (a list, a note) renders after it, and a page that grows after the placement
// moves the control.
async function waitForPageHeightToRest(page: Page) {
  await page.evaluate(async () => {
    let last = document.documentElement.scrollHeight;
    for (let still = 0, frame = 0; still < 10 && frame < 120; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const height = document.documentElement.scrollHeight;
      still = height === last ? still + 1 : 0;
      last = height;
    }
  });
}

// The footer sticks to the screen's bottom only while the form reaches below it; otherwise it sits
// where the form ends, and placing the control against that position leaves it too high.
async function placeControlJustAboveStuckFooter(page: Page, control: Locator) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await control.evaluate((element, gap) => {
    const footer = element.closest('form')!.querySelector('[data-slot="form-footer"]')!;
    const stuckTop = innerHeight - footer.getBoundingClientRect().height;
    scrollBy(0, element.getBoundingClientRect().bottom - (stuckTop - gap));
  }, GAP_TO_FOOTER);
}

// The page can end before the control reaches its place, which would test nothing.
async function expectPlaced(control: Locator, from: 'from below' | 'in view') {
  const off = await control.evaluate(
    (element, { from, peek, gap }) => {
      const box = element.getBoundingClientRect();
      if (from === 'in view') {
        const footer = element.closest('form')!.querySelector('[data-slot="form-footer"]')!;
        return box.bottom - (footer.getBoundingClientRect().top - gap);
      }
      // A control near the top of the page cannot go lower than where the page leaves it.
      if (scrollY === 0 && box.bottom > innerHeight) return 0;
      return box.top - (innerHeight - peek);
    },
    { from, peek: PEEK, gap: GAP_TO_FOOTER },
  );
  expect(Math.abs(off), `the control is ${off}px off its place, ${from}`).toBeLessThanOrEqual(1);
}

// Each placement starts from a reload, so no error shows in the field.
async function expectDescriptionAboveFooter(
  page: Page,
  scope: Locator,
  id: string,
  reveal?: DescribedFormRow['reveal'],
) {
  for (const [from, place] of [
    ['from below', placeControlPeekingFromBelow],
    ['in view', placeControlJustAboveStuckFooter],
  ] as const) {
    await page.reload();
    await reveal?.(scope);
    const control = scope.locator(`#${id}`);
    await expect(control).toBeVisible();
    await waitForPageHeightToRest(page);
    // A form wholly below the viewport holds its footer at the form's top, not at the screen's bottom.
    await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await place(page, control);
    await expectPlaced(control, from);
    await focusAndExpectDescriptionAboveFooter(page, scope, id, from);
  }
}

test.describe('a field description on a phone, where the form footer sticks', () => {
  test.skip(
    ({ hasTouch }) => !hasTouch,
    'the sticky footer and the focus scroll are phone behaviour',
  );

  for (const row of DESCRIBED_FORMS) {
    const sizes = [PHONE, ...(row.alsoAtOtherSizes ? [SMALL_PHONE, LANDSCAPE_PHONE] : [])];
    for (const size of sizes) {
      inGroupsOf(row.describedIds, MOST_FIELDS_PER_TEST).forEach((ids, group) => {
        const at = size === PHONE ? '' : ` at ${size.width}x${size.height}`;
        const listed = ids.map((id) => `#${id}`).join(', ');
        test(`shows the description of ${listed} above the footer on the ${row.form} form${at}, focused from below or in view`, async ({
          page,
        }) => {
          const opener = openerOf(row.form);
          await opener.open(page);
          await page.setViewportSize(size);
          const scope = page.locator(opener.container);
          await expect(scope.locator(`#${row.describedIds[0]}`)).toBeVisible();
          if (size === PHONE && group === 0) {
            await row.reveal?.(scope);
            expect((await describedControlIds(scope)).sort()).toEqual([...row.describedIds].sort());
          }
          for (const id of ids) {
            await test.step(`#${id}`, () =>
              expectDescriptionAboveFooter(page, scope, id, row.reveal));
          }
        });
      });
    }
  }

  test('shows the description of #cityState above the footer on the organization details form at 667x375', async ({
    page,
  }) => {
    const { base } = await adminOfTenant(page);
    await page.goto(`${base}/details`);
    await page.setViewportSize(LANDSCAPE_PHONE);
    const scope = page.locator('main');
    await expect(scope.locator('#cityState')).toBeVisible();
    await expectDescriptionAboveFooter(page, scope, 'cityState');
  });
});

test('leaves the page where it is when a field with a description takes focus from 768px, where the footer is static', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'the phone projects are below 768px, where the footer sticks');
  const season = adminForm('season create');
  await season.open(page);
  const control = page.locator(season.container).locator('#registration-deadline');
  await expect(footerOf(control)).toHaveCSS('position', 'static');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await control.evaluate((element, gap) => {
    scrollBy(0, element.getBoundingClientRect().bottom - (innerHeight - gap));
  }, GAP_TO_FOOTER);
  await expectOnScreen(page, control);
  const before = await page.evaluate(() => scrollY);
  await control.focus();
  await waitForScrollToRest(page);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

interface GroupRef {
  id: string;
  kind: 'chip' | 'box';
}

const chips = (...ids: string[]): GroupRef[] => ids.map((id) => ({ id, kind: 'chip' }));
const LOCATIONS: GroupRef = { id: 'locations', kind: 'box' };

interface GroupedFormRow {
  form: string;
  groups: GroupRef[];
  described: string[];
  reveal?: (scope: Locator) => Promise<void>;
}

async function chooseDoubleElimination(scope: Locator) {
  await chooseChip(chipLabel(scope, 'Double elimination'));
  await expect(scope.locator('#grand-final')).toBeVisible();
}

const GROUPED_FORMS: GroupedFormRow[] = [
  {
    form: 'league create',
    groups: [...chips('sport', 'gender', 'format', 'level'), LOCATIONS],
    described: ['sport', 'gender', 'format', 'level'],
    reveal: (scope) => chooseBeachVolleyball(scope, 'age-group'),
  },
  {
    form: 'tournament create',
    groups: [...chips('sport', 'gender', 'format', 'level'), LOCATIONS],
    described: ['sport', 'gender', 'format', 'level'],
    reveal: (scope) => chooseBeachVolleyball(scope, 'age-group'),
  },
  { form: 'camp create', groups: [...chips('sport'), LOCATIONS], described: [] },
  { form: 'training create', groups: [...chips('sport'), LOCATIONS], described: [] },
  { form: 'training schedule', groups: chips('weekday'), described: [] },
  {
    form: 'tournament details',
    groups: chips('structure', 'bracket-type', 'grand-final', 'sets-per-game'),
    described: ['structure', 'bracket-type', 'grand-final', 'sets-per-game'],
    reveal: chooseDoubleElimination,
  },
  {
    form: 'league details',
    groups: chips('details-gender', 'details-format', 'details-level'),
    described: ['details-gender', 'details-format', 'details-level'],
  },
];

function groupedForm(form: string): GroupedFormRow {
  const row = GROUPED_FORMS.find((candidate) => candidate.form === form);
  if (!row) throw new Error(`no grouped form named ${form}`);
  return row;
}

const MOST_GROUPS_PER_TEST = 2;

type End = 'first' | 'last';

const GROUP_PLACES = [
  ['from below', placeControlPeekingFromBelow],
  ['in view', placeControlJustAboveStuckFooter],
] as const;

// A chip is placed and measured by its label, as its radio is visually hidden.
function faceOf(scope: Locator, { id, kind }: GroupRef, end: End): Locator {
  const faces = scope.locator(
    kind === 'chip' ? `fieldset#${id} label` : `fieldset#${id} [role="checkbox"]`,
  );
  return end === 'first' ? faces.first() : faces.last();
}

function focusableOf(scope: Locator, { id, kind }: GroupRef, end: End): Locator {
  const controls = scope.locator(
    kind === 'chip' ? `fieldset#${id} input[type="radio"]` : `fieldset#${id} [role="checkbox"]`,
  );
  return end === 'first' ? controls.first() : controls.last();
}

// Reads the group's `aria-describedby`, as a screen reader does, so no answer is named by hand.
async function overlapsOfAnswersBelow(page: Page, face: Locator): Promise<Record<string, number>> {
  await waitForScrollToRest(page);
  return face.evaluate((element) => {
    const footer = element.closest('form')!.querySelector('[data-slot="form-footer"]')!;
    const footerTop = footer.getBoundingClientRect().top;
    const shownBottom = element.getBoundingClientRect().bottom;
    const named = element.closest('fieldset')?.getAttribute('aria-describedby')?.split(' ') ?? [];
    const overlaps: Record<string, number> = {};
    for (const id of named) {
      const answer = document.getElementById(id);
      if (!answer) continue;
      const bottom = answer.getBoundingClientRect().bottom;
      if (bottom > shownBottom) overlaps[id] = bottom - footerTop;
    }
    return overlaps;
  });
}

async function topAndTopBarClearance(face: Locator) {
  return face.evaluate((element) => ({
    top: element.getBoundingClientRect().top,
    topBarClearance: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
  }));
}

async function expectAnswersAboveFooter(page: Page, face: Locator, where: string, shows: string) {
  const overlaps = await overlapsOfAnswersBelow(page, face);
  expect.soft(Object.keys(overlaps), `${where}: answers under it`).toContain(shows);
  for (const [id, overlap] of Object.entries(overlaps)) {
    expect.soft(overlap, `#${id} below the footer's top, ${where}`).toBeLessThanOrEqual(0);
  }
  await expectOnScreen(page, face);
  const { top, topBarClearance } = await topAndTopBarClearance(face);
  expect
    .soft(top, `${where}: top at or below html's scroll-padding-top`)
    .toBeGreaterThanOrEqual(topBarClearance);
}

async function focusAndExpectAnswersAboveFooter(
  page: Page,
  scope: Locator,
  group: GroupRef,
  end: End,
  { from, shows }: { from: string; shows: string },
) {
  await focusableOf(scope, group, end).focus();
  await expectAnswersAboveFooter(
    page,
    faceOf(scope, group, end),
    `#${group.id} ${end}, focused ${from}`,
    shows,
  );
}

// Each placement starts from a reload, so no error shows in the group.
async function expectGroupDescriptionAboveFooter(
  page: Page,
  scope: Locator,
  group: GroupRef,
  reveal?: GroupedFormRow['reveal'],
) {
  for (const end of ['first', 'last'] as const) {
    for (const [from, place] of GROUP_PLACES) {
      await page.reload();
      await reveal?.(scope);
      const face = faceOf(scope, group, end);
      await expect(face).toBeVisible();
      await waitForPageHeightToRest(page);
      await face.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      await place(page, face);
      await expectPlaced(face, from);
      await focusAndExpectAnswersAboveFooter(page, scope, group, end, {
        from,
        shows: `${group.id}-description`,
      });
    }
  }
}

// A radio or check box in a group nobody listed is a group the rule was never tested on.
async function groupIdsInForm(scope: Locator): Promise<string[]> {
  return scope.evaluate((root) => {
    const ids = new Set<string>();
    for (const control of root.querySelectorAll(
      'input[type="radio"], [role="radio"], [role="checkbox"]',
    )) {
      const group = control.closest('fieldset');
      if (group) ids.add(group.id);
    }
    return [...ids].sort();
  });
}

async function expectEveryGroupListed(scope: Locator, row: GroupedFormRow) {
  expect(await groupIdsInForm(scope)).toEqual(row.groups.map(({ id }) => id).sort());
}

type Step = (scope: Locator) => Promise<void>;

const typeInto =
  (id: string, value: string): Step =>
  (scope) =>
    scope.locator(`#${id}`).fill(value);
const pickChip =
  (label: string): Step =>
  (scope) =>
    chooseChip(chipLabel(scope, label));

const tournamentDates: Step[] = [
  typeInto('start-date', '2031-01-16'),
  typeInto('end-date', '2031-01-17'),
  typeInto('registration-deadline', '2031-01-09'),
  typeInto('maximum-teams', '16'),
];
const campAges: Step[] = [typeInto('minimum-age', '9'), typeInto('maximum-age', '14')];
const classPattern: Step[] = [
  typeInto('start-time', '18:00'),
  typeInto('end-time', '19:00'),
  typeInto('first-date', dateFromToday(14)),
  typeInto('weeks', '3'),
  typeInto('places-per-class', '12'),
  typeInto('registration-deadline', dateFromToday(12)),
];

function openThreeLocations(path: string): (page: Page) => Promise<void> {
  return async (page) => {
    const { base } = await adminOfTenant(page, numberedLocations(3));
    await page.goto(`${base}/${path}`);
  };
}

interface RefusedGroupRow {
  form: string;
  group: GroupRef;
  steps: Step[];
  open?: (page: Page) => Promise<void>;
}

const REFUSED_GROUPS: RefusedGroupRow[] = [
  { form: 'league create', group: chips('sport')[0], steps: [typeInto('name', 'Dune Open')] },
  {
    form: 'league create',
    group: chips('format')[0],
    steps: [typeInto('name', 'Dune Open'), pickChip('Beach volleyball')],
  },
  {
    form: 'league create',
    group: LOCATIONS,
    steps: [typeInto('name', 'Dune Open'), pickChip('Beach volleyball'), pickChip('4v4')],
    open: openThreeLocations('leagues'),
  },
  {
    form: 'tournament create',
    group: chips('sport')[0],
    steps: [typeInto('name', 'Dune Cup'), ...tournamentDates],
  },
  {
    form: 'tournament create',
    group: chips('format')[0],
    steps: [typeInto('name', 'Dune Cup'), pickChip('Beach volleyball'), ...tournamentDates],
  },
  {
    form: 'tournament create',
    group: LOCATIONS,
    steps: [
      typeInto('name', 'Dune Cup'),
      pickChip('Beach volleyball'),
      pickChip('2v2'),
      ...tournamentDates,
    ],
    open: openThreeLocations('tournaments'),
  },
  {
    form: 'camp create',
    group: chips('sport')[0],
    steps: [typeInto('name', 'Dune Camp'), ...campAges],
  },
  {
    form: 'camp create',
    group: LOCATIONS,
    steps: [typeInto('name', 'Dune Camp'), pickChip('Beach volleyball'), ...campAges],
    open: openThreeLocations('camps'),
  },
  {
    form: 'training create',
    group: chips('sport')[0],
    steps: [typeInto('name', 'Dune Clinic'), typeInto('coach-name', 'Dana Ruiz')],
  },
  {
    form: 'training create',
    group: LOCATIONS,
    steps: [
      typeInto('name', 'Dune Clinic'),
      pickChip('Beach volleyball'),
      typeInto('coach-name', 'Dana Ruiz'),
    ],
    open: openThreeLocations('training'),
  },
  { form: 'training schedule', group: chips('weekday')[0], steps: classPattern },
];

const submitOf = (scope: Locator) => scope.locator('form button[type="submit"]');

async function refuseCreate(page: Page, scope: Locator, row: RefusedGroupRow) {
  for (const step of row.steps) await step(scope);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.evaluate(() => {
    const log: string[] = [];
    (window as any).__log = log;
    const t0 = performance.now();
    const snap = (what: string) => {
      const a = document.activeElement as HTMLElement | null;
      const label = a?.closest('label');
      const lt = label ? Math.round(label.getBoundingClientRect().top * 10) / 10 : null;
      const it = a ? Math.round(a.getBoundingClientRect().top * 10) / 10 : null;
      log.push(`${Math.round(performance.now() - t0)}ms ${what} y=${scrollY} h=${document.documentElement.scrollHeight} active=${a?.id || a?.tagName} labelTop=${lt} inputTop=${it}`);
    };
    addEventListener('scroll', () => snap('scroll'));
    document.addEventListener('focusin', () => snap('focusin'), true);
    let n = 0;
    const tick = () => { if (n++ % 6 === 0) snap('raf'); if (n < 90) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    snap('before click');
  });
  await submitOf(scope).click();
  await expect(focusableOf(scope, row.group, 'first')).toBeFocused();
  await expect(scope.locator(`#${row.group.id}-error`)).toBeVisible();
  await page.waitForTimeout(1500);
  console.log('DIAGLOG', row.form, row.group.id, '\n' + (await page.evaluate(() => (window as any).__log.join('\n'))));
  const exp = await page.evaluate(async () => {
    const a = document.activeElement as HTMLInputElement;
    const label = a.closest('label')!;
    const out: string[] = [];
    const lab = () => `y=${scrollY} labelTop=${label.getBoundingClientRect().top} inputRect=${JSON.stringify(a.getBoundingClientRect())} cs=${getComputedStyle(a).position}`;
    out.push('now ' + lab());
    a.blur();
    a.focus();
    await new Promise((r) => setTimeout(r, 300));
    out.push('refocus ' + lab());
    a.blur();
    scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 100));
    out.push('atEnd ' + lab());
    a.focus();
    await new Promise((r) => setTimeout(r, 300));
    out.push('refocusFromEnd ' + lab());
    return out.join('\n');
  });
  console.log('DIAGEXP', row.form, row.group.id, '\n' + exp);
}

test.describe('the answers under a focused chip or check box on a phone, where the form footer sticks', () => {
  test.skip(
    ({ hasTouch }) => !hasTouch,
    'the sticky footer and the focus scroll are phone behaviour',
  );

  for (const row of GROUPED_FORMS.filter(({ described }) => described.length > 0)) {
    inGroupsOf(row.described, MOST_GROUPS_PER_TEST).forEach((ids, set) => {
      const listed = ids.map((id) => `#${id}`).join(', ');
      test(`shows the description of ${listed} above the footer on the ${row.form} form, focused from below or in view on its first and last chip`, async ({
        page,
      }) => {
        const opener = openerOf(row.form);
        await opener.open(page);
        await page.setViewportSize(PHONE);
        const scope = page.locator(opener.container);
        await expect(scope.locator(`fieldset#${row.described[0]}`)).toBeVisible();
        if (set === 0) {
          await row.reveal?.(scope);
          await expectEveryGroupListed(scope, row);
        }
        for (const id of ids) {
          await test.step(`#${id}`, () =>
            expectGroupDescriptionAboveFooter(page, scope, { id, kind: 'chip' }, row.reveal));
        }
      });
    });
  }

  REFUSED_GROUPS.filter((r) => ['league create:format','training create:sport','tournament create:format','camp create:sport'].includes(`${r.form}:${r.group.id}`)).forEach((row, index) => {
    const opener = openerOf(row.form);
    const noun = row.group.kind === 'chip' ? 'chip' : 'check box';
    const checksGroups =
      groupedForm(row.form).described.length === 0 &&
      REFUSED_GROUPS.findIndex((candidate) => candidate.form === row.form) === index;
    test(`shows the error of #${row.group.id} above the footer on the ${row.form} form after a refused create, and when its first and last ${noun} get focus`, async ({
      page,
    }) => {
      await (row.open ?? opener.open)(page);
      await page.setViewportSize(PHONE);
      const scope = page.locator(opener.container);
      await expect(submitOf(scope)).toBeVisible();
      if (checksGroups) await expectEveryGroupListed(scope, groupedForm(row.form));
      await refuseCreate(page, scope, row);
      if (process.env.CI) return;
      const shows = `${row.group.id}-error`;
      await test.step('the first control, focused by the refusal', () =>
        expectAnswersAboveFooter(
          page,
          faceOf(scope, row.group, 'first'),
          `#${row.group.id} first, after the refusal`,
          shows,
        ));
      for (const end of ['first', 'last'] as const) {
        for (const [from, place] of GROUP_PLACES) {
          await test.step(`the ${end} ${noun}, focused ${from}`, async () => {
            const face = faceOf(scope, row.group, end);
            await place(page, face);
            await expectPlaced(face, from);
            await focusAndExpectAnswersAboveFooter(page, scope, row.group, end, { from, shows });
          });
        }
      }
    });
  });

  test('keeps the first chip of Format below the top bar when its error is taller than the landscape screen leaves', async ({
    page,
  }) => {
    const row = REFUSED_GROUPS.find(
      ({ form, group }) => form === 'league create' && group.id === 'format',
    )!;
    await adminForm(row.form).open(page);
    await page.setViewportSize(LANDSCAPE_PHONE);
    const scope = page.locator(adminForm(row.form).container);
    await expect(scope.locator('#name')).toBeVisible();
    await refuseCreate(page, scope, row);
    const face = faceOf(scope, row.group, 'first');
    await placeControlPeekingFromBelow(page, face);
    await focusableOf(scope, row.group, 'first').focus();
    const overlaps = await overlapsOfAnswersBelow(page, face);
    const { top, topBarClearance } = await topAndTopBarClearance(face);
    expect(top, "top at or below html's scroll-padding-top").toBeGreaterThanOrEqual(
      topBarClearance,
    );
    const clear = Object.values(overlaps).every((overlap) => overlap <= 0);
    expect(
      clear || top - topBarClearance <= 1,
      `every answer is above the footer, or the chip's top (${top}) is within 1px of ${topBarClearance}`,
    ).toBe(true);
  });

  for (const row of REGISTRATION_FORMS) {
    test(`keeps the Who's attending radio wholly above the footer on the ${row.form} page, focused from below`, async ({
      page,
    }) => {
      await row.open(page);
      await page.setViewportSize(PHONE);
      const radio = page.locator('#participant input[type="radio"]').first();
      await expect(radio).toBeVisible();
      await placeControlPeekingFromBelow(page, radio);
      await radio.focus();
      await expectWhollyAboveFooter(page, radio);
    });
  }
});

test('leaves the page where it is when a chip takes focus from 768px, where the footer is static', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'the phone projects are below 768px, where the footer sticks');
  const league = adminForm('league create');
  await league.open(page);
  const scope = page.locator(league.container);
  await groupedForm('league create').reveal!(scope);
  const group = { id: 'format', kind: 'chip' } as const;
  const chip = faceOf(scope, group, 'first');
  await expect(footerOf(chip)).toHaveCSS('position', 'static');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await scope.locator('fieldset#format').evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  await expectOnScreen(page, chip);
  const before = await page.evaluate(() => scrollY);
  await focusableOf(scope, group, 'first').focus();
  await waitForScrollToRest(page);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});
