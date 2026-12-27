import type { Browser, Locator, Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { failFirstAnswer } from './support/fail-first-answer';
import { failMutation } from './support/fail-mutation';
import { expect, test } from './support/fixtures';
import { holdMutations } from './support/hold-mutations';
import { type AnswerOrder, holdQueries } from './support/hold-queries';
import { screenshot } from './support/screenshot';
import { chooseSelectOption, selectTrigger } from './support/select';
import { otherUser, signUp } from './support/session';
import { dateFromToday, seedTenant, type TenantSeed } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser, seedUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Tournaments', locations: LOCATIONS, ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, url: `/app/organizations/${tenant.slug}/tournaments` };
}

const main = (page: Page) => page.getByRole('main');
const form = (page: Page) => page.locator('#create-tournament form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft tournament/ });
const rows = (page: Page) => page.locator('#tournaments-list > li');

async function fillValid(page: Page, name: string) {
  await page.locator('#name').fill(name);
  await chooseChip(chipLabel(page, 'Beach volleyball'));
  await chooseChip(chipLabel(page, '2v2'));
  await page.locator('#start-date').fill('2031-01-16');
  await page.locator('#end-date').fill('2031-01-17');
  await page.locator('#registration-deadline').fill('2031-01-09');
  await page.locator('#maximum-teams').fill('16');
}

test.describe('Tournaments: creating a draft', () => {
  test('an org admin creates a draft: it is listed as Draft, the status names it, and the form is cleared', async ({
    page,
  }, testInfo) => {
    const { tenant, url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await expect(page).toHaveTitle(`Tournaments | ${tenant.name} | Omni League`);
    await expect(page.getByText('No tournaments yet')).toBeVisible();
    await expect(
      page.getByText('Create a tournament to run a one-time event with a bracket.'),
    ).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' })).toBeChecked();
    await screenshot(page, testInfo, 'tournaments-empty');
    await expectAccessible(page);

    await fillValid(page, 'Winter Doubles Classic');
    await screenshot(page, testInfo, 'tournaments-filled');
    await submit(page).click();

    const status = form(page).getByRole('status').filter({ hasText: 'created' });
    await expect(status).toHaveText(
      'Winter Doubles Classic created. It stays a draft until you publish it.Open Winter Doubles Classic',
    );
    await expect(page.locator('#name')).toHaveValue('');
    await expect(page.locator('#maximum-teams')).toHaveValue('');
    await expect(submit(page)).toBeFocused();

    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row.locator('h3')).toHaveText('Winter Doubles Classic');
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Draft');
    await expect(row).toContainText('Jan 16 – Jan 17, 2031');
    await screenshot(page, testInfo, 'tournaments-created');
    await expectAccessible(page);
  });

  test('a blank end date makes a one-day tournament', VIEWPORT_AGNOSTIC, async ({ page }) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await fillValid(page, 'One Day Open');
    await page.locator('#end-date').fill('');
    await submit(page).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Jan 16, 2031');
  });

  test(
    'an end date before the start, a deadline after it, and a maximum outside 2 to 128 show under the field on leaving it',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { url } = await memberOf(page, 'orgAdmin');
      await page.goto(url);
      await page.locator('#start-date').fill('2031-01-16');
      await page.locator('#end-date').fill('2031-01-15');
      await page.locator('#registration-deadline').fill('2031-01-17');
      await page.locator('#maximum-teams').fill('129');
      await page.locator('#maximum-teams').blur();
      await expect(page.locator('#end-date-error')).toHaveText(
        'The end date must be on or after the start date.',
      );
      await expect(page.locator('#registration-deadline-error')).toHaveText(
        'The registration deadline must be on or before the start date, Jan 16, 2031.',
      );
      await expect(page.locator('#maximum-teams-error')).toHaveText(
        'Enter a whole number from 2 to 128.',
      );
      await page.locator('#maximum-teams').fill('128');
      await expect(page.locator('#maximum-teams-error')).toHaveCount(0);
    },
  );

  test('an empty submit shows every message and sends nothing', async ({ page }, testInfo) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await submit(page).click();
    await expect(page.locator('#name-error')).toBeVisible();
    await expect(page.locator('#start-date-error')).toHaveText('Enter the start date.');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('#name')).toBeFocused();
    await screenshot(page, testInfo, 'tournaments-errors');
    await expectAccessible(page);
  });

  test.describe('a web address held by a league or a tournament of the organization', () => {
    test('shows "is already taken" under Web address, for a league and for a tournament', async ({
      page,
    }) => {
      const { url } = await memberOf(page, 'orgAdmin', {
        leagues: [{ name: 'Sand 4s', sport: 'beachVolleyball', locations: [LOCATIONS[0].name] }],
      });
      await page.goto(url);
      await page.locator('#name').fill('Sand 4s');
      await expect(page.locator('#slug-error')).toHaveText(
        'sand-4s is already taken. Choose another web address.',
      );

      await page.locator('#name').fill('Winter Doubles Classic');
      await expect(page.locator('#slug-error')).toHaveCount(0);
      await fillValid(page, 'Winter Doubles Classic');
      await submit(page).click();
      await expect(rows(page)).toHaveCount(1);

      await page.locator('#name').fill('Winter Doubles Classic');
      await expect(page.locator('#slug-error')).toHaveText(
        'winter-doubles-classic is already taken. Choose another web address.',
      );
    });
  });
});

test.describe('Tournaments: loading', () => {
  test('the list and the form show skeletons while their answers are held, and the state passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { url } = await memberOf(page, 'orgAdmin');
    const held = await holdQueries(page, [
      'tournaments:listForOrganization',
      'locations:listForAdmin',
    ]);
    await page.goto(url);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading the tournaments.' }),
    ).toBeAttached();
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading the locations.' }),
    ).toBeAttached();
    await expect(page.getByText('No tournaments yet')).toHaveCount(0);
    await expect(form(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'tournaments-loading');
    await expectAccessible(page);

    held.release();
    await expect(page.getByText('No tournaments yet')).toBeVisible();
    await expect(form(page)).toBeVisible();
  });
});

test.describe('Tournaments: the failure states', () => {
  test('a list that fails to load shows the alert and passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await failFirstAnswer(page, 'tournaments:listForOrganization');
    await page.goto(url);
    const alert = page.locator('section[aria-labelledby="tournaments-heading"] [role="alert"]');
    await expect(alert).toContainText('The tournaments could not be loaded.');
    await screenshot(page, testInfo, 'tournaments-load-error');
    await expectAccessible(page);
  });

  test('pressing Create offline shows the offline alert, keeps the input, and passes the axe helper', async ({
    page,
    context,
  }, testInfo) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await fillValid(page, 'Winter Doubles Classic');
    await context.setOffline(true);
    await expect(submit(page)).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
    await submit(page).click({ force: true });
    const alert = form(page).getByRole('alert');
    await expect(alert).toContainText("You're offline. Nothing was sent.");
    await expect(page.locator('#name')).toHaveValue('Winter Doubles Classic');
    await screenshot(page, testInfo, 'tournaments-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });
});

test.describe('Tournaments: the division selects', () => {
  test('Age group and Filters as are selects, and a choice made offline stays after Create offline', async ({
    page,
    context,
  }) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await fillValid(page, 'Winter Doubles Classic');
    const age = selectTrigger(form(page), 'Age group');
    await expect(age).toHaveText('Adult');
    await form(page).getByRole('button', { name: 'Add a custom level' }).click();
    const filtersAs = selectTrigger(form(page), 'Filters as');
    await expect(filtersAs).toHaveText('Choose a standard level');

    await context.setOffline(true);
    try {
      await chooseSelectOption(page, age, 'U14');
      await chooseSelectOption(page, filtersAs, 'A');
      await expect(submit(page)).toHaveAttribute('aria-disabled', 'true');
      // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
      await submit(page).click({ force: true });
      await expect(form(page).getByRole('alert').first()).toContainText(
        "You're offline. Nothing was sent.",
      );
      await expect(age).toHaveText('U14');
      await expect(filtersAs).toHaveText('A');
    } finally {
      await context.setOffline(false);
    }
  });
});

test.describe('Tournaments: a create the server fails', () => {
  test.use({ expectedConvexErrors: ['tournaments:create'] });

  test('a create the server fails keeps the input, and the alert passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { url } = await memberOf(page, 'orgAdmin');
    await failMutation(page, 'tournaments:create');
    await page.goto(url);
    await fillValid(page, 'Winter Doubles Classic');
    await submit(page).click();
    const alert = form(page).getByRole('alert');
    await expect(alert).toContainText('The tournament could not be created.');
    await expect(page.locator('#name')).toHaveValue('Winter Doubles Classic');
    await screenshot(page, testInfo, 'tournaments-create-error');
    await expectAccessible(page);
  });
});

test.describe('who may open Tournaments', () => {
  function sentFrames(page: Page): string[] {
    const frames: string[] = [];
    page.on('websocket', (socket) => {
      socket.on('framesent', (frame) => {
        frames.push(String(frame.payload));
      });
    });
    return frames;
  }

  for (const [label, role] of [
    ['a league organizer of the organization', 'leagueOrganizer'],
    ['a signed-in user with no membership', null],
  ] as const) {
    test(
      `${label} sees the no-access view, and no tournament data is requested`,
      VIEWPORT_AGNOSTIC,
      async ({ page }) => {
        const { url } = await memberOf(page, role);
        const frames = sentFrames(page);
        await page.goto(url);
        await expect(
          main(page).getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
        ).toBeVisible();
        expect(frames.join('\n')).toContain('organizations:getAdminContext');
        expect(frames.join('\n')).not.toContain('tournaments:listForOrganization');
      },
    );
  }

  test('the no-access view passes the axe helper', async ({ page }, testInfo) => {
    const { url } = await memberOf(page, null);
    await page.goto(url);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'tournaments-no-access');
    await expectAccessible(page);
  });
});

test.describe('the admin sidebar', () => {
  test('groups Leagues and Tournaments under Programs, keeping the Leagues URL', async ({
    page,
    isMobile,
  }) => {
    const { tenant, url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('navigation', { name: `${tenant.name} admin` });
    const programs = nav.getByRole('list', { name: 'Programs' });
    await expect(programs.getByRole('link', { name: /^Tournaments/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(programs.getByRole('link', { name: /^Leagues/ })).toHaveAttribute(
      'href',
      `/app/organizations/${tenant.slug}/leagues`,
    );
  });
});

const PELICAN = LOCATIONS[0].name;

async function managedBy(page: Page, role: Role | null) {
  const { user, tenant } = await memberOf(page, role);
  const publicPath = await seedTournament(tenant, {
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    locations: [PELICAN],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(40),
    endDate: dateFromToday(41),
    registrationDeadline: dateFromToday(30),
    status: 'draft',
  });
  return {
    user,
    tenant,
    publicPath,
    managePath: `/app/organizations/${tenant.slug}/tournaments/winter-doubles-classic`,
  };
}

const publishDialog = (page: Page) => page.getByRole('alertdialog');
const publishButton = (page: Page) => main(page).getByRole('button', { name: 'Publish' });
const stateBadge = (page: Page) => main(page).locator('h1 + div [data-slot="badge"]').first();

test.describe('Tournaments: the management page and Publish', () => {
  test('an org admin publishes: Cancel changes nothing, Publish confirms, and the public page then answers 200', async ({
    page,
  }, testInfo) => {
    const { tenant, publicPath, managePath } = await managedBy(page, 'orgAdmin');
    await page.goto(managePath);
    await expect(page).toHaveTitle(`Winter Doubles Classic | ${tenant.name} | Omni League`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(main(page).getByText('Coed · 2v2 · Open')).toBeVisible();
    await expect(main(page).getByText(LOCATIONS[0].address)).toBeVisible();
    await screenshot(page, testInfo, 'tournament-draft');
    await expectAccessible(page);
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await expect(publishDialog(page)).toContainText('Publish Winter Doubles Classic?');
    await expect(publishDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, 'tournament-publish-dialog');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await publishDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(publishButton(page)).toBeFocused();
    await expect(stateBadge(page)).toHaveText('Draft');
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(stateBadge(page)).toHaveText('Published');
    const notice = main(page).getByRole('status').filter({ hasText: 'is published.' });
    await expect(notice).toContainText('Winter Doubles Classic is published.');
    await expect(notice).toBeFocused();
    await expect(publishButton(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-published');
    await expectAccessible(page);
    expect((await page.request.get(publicPath)).status()).toBe(200);

    await notice.getByRole('link', { name: 'View public page' }).click();
    await expect(page).toHaveURL(publicPath);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(page.locator('#registration')).toContainText('Registration open · closes');
  });

  test('the Publish dialog traps Tab and Shift+Tab, and Escape closes it and returns focus to Publish', async ({
    page,
  }) => {
    const { managePath, publicPath } = await managedBy(page, 'orgAdmin');
    await page.goto(managePath);
    await publishButton(page).click();
    await expect(publishDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    const focusIsInDialog = () =>
      page.evaluate(() => !!document.activeElement?.closest('[role="alertdialog"]'));
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      expect(await focusIsInDialog()).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(publishButton(page)).toBeFocused();
    await expect(stateBadge(page)).toHaveText('Draft');
    expect((await page.request.get(publicPath)).status()).toBe(404);
  });

  test('a tournament created on the Tournaments page opens from its status', async ({ page }) => {
    const { tenant, url } = await memberOf(page, 'orgAdmin');
    await page.goto(url);
    await fillValid(page, 'Winter Doubles Classic');
    await submit(page).click();
    await form(page).getByRole('link', { name: 'Open Winter Doubles Classic' }).click();
    await expect(page).toHaveURL(`${url}/winter-doubles-classic`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(
      page
        .getByRole('navigation', { name: 'Breadcrumb' })
        .getByRole('link', { name: 'Tournaments', exact: true }),
    ).toHaveAttribute('href', `/app/organizations/${tenant.slug}/tournaments`);
  });

  test('a row of the Tournaments list opens the tournament, and the sidebar keeps Tournaments current', async ({
    page,
    isMobile,
  }) => {
    const { tenant, managePath } = await managedBy(page, 'orgAdmin');
    await page.goto(`/app/organizations/${tenant.slug}/tournaments`);
    await rows(page).getByRole('link', { name: 'Winter Doubles Classic' }).click();
    await expect(page).toHaveURL(managePath);
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(
      page
        .getByRole('navigation', { name: `${tenant.name} admin` })
        .getByRole('link', { name: /^Tournaments/ }),
    ).toHaveAttribute('aria-current', 'true');
  });

  test('an unknown web address shows the not-found view', async ({ page }) => {
    const { tenant } = await managedBy(page, 'orgAdmin');
    await page.goto(`/app/organizations/${tenant.slug}/tournaments/no-such-tournament`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeVisible();
  });

  test('the page shows a skeleton with its status while the answer is held', async ({
    page,
  }, testInfo) => {
    const { managePath } = await managedBy(page, 'orgAdmin');
    const held = await holdQueries(page, ['tournaments:getForManagement']);
    await page.goto(managePath);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading the tournament.' }),
    ).toBeAttached();
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-loading');
    await expectAccessible(page);
    held.release();
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
  });

  test.describe('a publish the server fails', () => {
    test.use({ expectedConvexErrors: ['tournaments:publish'] });

    test('shows the alert in the dialog, keeps the draft, and passes the axe helper', async ({
      page,
    }, testInfo) => {
      const { managePath, publicPath } = await managedBy(page, 'orgAdmin');
      await failMutation(page, 'tournaments:publish');
      await page.goto(managePath);
      await publishButton(page).click();
      await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
      const alert = publishDialog(page).getByRole('alert');
      await expect(alert).toContainText('The tournament could not be published.');
      await expect(alert).toBeFocused();
      await screenshot(page, testInfo, 'tournament-publish-error');
      expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
      expect((await page.request.get(publicPath)).status()).toBe(404);
    });
  });

  test('pressing Publish offline shows the offline alert and keeps the draft', async ({
    page,
    context,
  }) => {
    const { managePath, publicPath } = await managedBy(page, 'orgAdmin');
    await page.goto(managePath);
    await publishButton(page).click();
    await context.setOffline(true);
    const confirm = publishDialog(page).getByRole('button', { name: 'Publish tournament' });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
    await confirm.click({ force: true });
    await expect(publishDialog(page).getByRole('alert')).toContainText(
      "You're offline. Nothing was sent.",
    );
    await context.setOffline(false);
    expect((await page.request.get(publicPath)).status()).toBe(404);
  });
});

async function assignedTo(page: Page, tournamentSlugs: string[]) {
  const managed = await managedBy(page, null);
  await seedTournament(managed.tenant, {
    name: 'Spring Open',
    slug: 'spring-open',
    locations: [PELICAN],
    startDate: dateFromToday(80),
    endDate: dateFromToday(80),
    registrationDeadline: dateFromToday(70),
    status: 'draft',
  });
  await convexRun('testing:addLeagueOrganizer', {
    organizationSlug: managed.tenant.slug,
    email: managed.user.email,
    leagueSlugs: [],
    tournamentSlugs,
  });
  return managed;
}

test.describe('who may open a tournament’s management page', () => {
  for (const [label, role] of [
    ['a league organizer of the organization who is assigned no tournament', 'leagueOrganizer'],
    ['a signed-in user with no membership', null],
  ] as const) {
    test(`${label} sees the no-access view, and no tournament data reaches the page`, async ({
      page,
    }, testInfo) => {
      const { managePath } = await managedBy(page, role);
      const received: string[] = [];
      page.on('websocket', (socket) => {
        socket.on('framereceived', (frame) => {
          received.push(String(frame.payload));
        });
      });
      await page.goto(managePath);
      await expect(
        main(page).getByRole('heading', { level: 1, name: 'You can’t manage this tournament' }),
      ).toBeVisible();
      await expect(main(page).getByText('Winter Doubles Classic')).toHaveCount(0);
      await expect(page.getByRole('navigation', { name: /admin$/ })).toHaveCount(0);
      expect(received.join('\n')).not.toContain('Pelican Shoals Sand Courts');
      await screenshot(page, testInfo, 'tournament-no-access');
      await expectAccessible(page);
    });
  }

  test('a league organizer assigned to another tournament only sees the no-access view, and Publish is refused', async ({
    page,
  }) => {
    const { managePath, publicPath } = await assignedTo(page, ['spring-open']);
    await page.goto(managePath);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this tournament' }),
    ).toBeVisible();
    await expect(publishButton(page)).toHaveCount(0);
    expect((await page.request.get(publicPath)).status()).toBe(404);
  });

  test('an org admin of another organization sees the no-access view too', async ({ page }) => {
    const { user, managePath } = await managedBy(page, null);
    const other = await seedTenant({ name: 'E2E Other Tournaments', locations: LOCATIONS });
    await convexRun('testing:addMembership', {
      organizationSlug: other.slug,
      email: user.email,
      role: 'orgAdmin',
    });
    await page.goto(managePath);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this tournament' }),
    ).toBeVisible();
  });

  test(
    'a signed-out visitor is sent to sign in, with the page as returnTo',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const tenant = await seedTenant({ name: 'E2E Signed Out', locations: LOCATIONS });
      const managePath = `/app/organizations/${tenant.slug}/tournaments/winter-doubles-classic`;
      await page.goto(managePath);
      await expect(page).toHaveURL(/\/sign-in\?/);
      expect(new URL(page.url()).searchParams.get('returnTo')).toBe(managePath);
    },
  );
});

const PELICAN_AND_REDFISH = [
  ...LOCATIONS,
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];

async function copyable(page: Page, role: Role | null = 'orgAdmin') {
  const { user, tenant } = await memberOf(page, role, { locations: PELICAN_AND_REDFISH });
  await seedTournament(tenant, {
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    locations: ['Redfish Flats Fields'],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(40),
    endDate: dateFromToday(41),
    registrationDeadline: dateFromToday(30),
    maximumTeams: 12,
  });
  const tournaments = `/app/organizations/${tenant.slug}/tournaments`;
  return {
    user,
    tenant,
    tournaments,
    managePath: `${tournaments}/gulf-coast-beach-open`,
    copyPath: `${tournaments}?copyOf=gulf-coast-beach-open#create-tournament`,
  };
}

const copyLink = (page: Page) => main(page).getByRole('link', { name: 'Copy to a new tournament' });
const copyNote = (page: Page) => form(page).locator('[data-slot="copy-note"]');

test.describe('Tournaments: copying one to run it again', () => {
  test('Copy opens the form filled with blank dates and the next free address, and creating it adds a new draft', async ({
    page,
  }, testInfo) => {
    const { tournaments, managePath } = await copyable(page);
    await page.goto(managePath);
    await expect(copyLink(page)).toBeVisible();
    await screenshot(page, testInfo, 'tournament-copy-action');
    await expectAccessible(page);

    await copyLink(page).click();
    await expect(page).toHaveURL(`${tournaments}?copyOf=gulf-coast-beach-open#create-tournament`);
    await expect(page.locator('#name')).toHaveValue('Gulf Coast Beach Open');
    await expect(page.locator('#slug')).toHaveValue('gulf-coast-beach-open-2');
    await expect(chipLabel(page, 'Beach volleyball').getByRole('radio')).toBeChecked();
    await expect(chipLabel(page, '2v2').getByRole('radio')).toBeChecked();
    await expect(chipLabel(page, 'Open').getByRole('radio')).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Redfish Flats Fields' })).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }),
    ).not.toBeChecked();
    await expect(page.locator('#maximum-teams')).toHaveValue('12');
    for (const id of ['#start-date', '#end-date', '#registration-deadline']) {
      await expect(page.locator(id)).toHaveValue('');
    }
    await expect(copyNote(page)).toContainText('Copied from Gulf Coast Beach Open.');
    await screenshot(page, testInfo, 'tournament-copy-form');
    await expectAccessible(page);

    await submit(page).click();
    await expect(page.locator('#start-date-error')).toHaveText('Enter the start date.');
    await expect(page.locator('#start-date')).toBeFocused();
    await expect(rows(page)).toHaveCount(1);

    await page.locator('#start-date').fill('2031-06-12');
    await page.locator('#end-date').fill('2031-06-13');
    await page.locator('#registration-deadline').fill('2031-06-05');
    await submit(page).click();
    await expect(form(page).getByRole('status').filter({ hasText: 'created' })).toHaveText(
      'Gulf Coast Beach Open created. It stays a draft until you publish it.Open Gulf Coast Beach Open',
    );
    await expect(rows(page)).toHaveCount(2);
    const added = rows(page).filter({ hasText: 'Jun 12 – Jun 13, 2031' });
    await expect(added.locator('[data-slot="badge"]')).toHaveText('Draft');
    await expect(rows(page).filter({ hasText: 'Published' })).toHaveCount(1);
    await screenshot(page, testInfo, 'tournament-copy-created');
    await expectAccessible(page);

    await form(page).getByRole('link', { name: 'Open Gulf Coast Beach Open' }).click();
    await expect(page).toHaveURL(`${tournaments}/gulf-coast-beach-open-2`);
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(main(page).getByText('Up to 12 teams')).toBeVisible();
    await expect(main(page).getByText('Redfish Flats Fields')).toBeVisible();
  });

  test(
    'a copy stays off the organization page as a draft and, once published, is listed under Tournaments with the source’s sport',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { tenant, copyPath } = await copyable(page);
      const section = page.locator('#tournaments');
      const names = section.locator(':scope > ul > li h3');
      await page.goto(copyPath);
      await page.locator('#start-date').fill('2031-06-12');
      await page.locator('#registration-deadline').fill('2031-06-05');
      await submit(page).click();
      await expect(rows(page)).toHaveCount(2);
      await expect(
        rows(page).filter({ hasText: 'Jun 12, 2031' }).locator('[data-slot="badge"]'),
      ).toHaveText('Draft');

      await page.goto(`/organizations/${tenant.slug}`);
      await expect(names).toHaveText(['Gulf Coast Beach Open']);

      await page.goto(`/app/organizations/${tenant.slug}/tournaments/gulf-coast-beach-open-2`);
      await publishButton(page).click();
      await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
      await expect(stateBadge(page)).toHaveText('Published');

      await page.goto(`/organizations/${tenant.slug}`);
      await expect(names).toHaveText(['Gulf Coast Beach Open', 'Gulf Coast Beach Open']);
      const copy = section.locator(':scope > ul > li').nth(1);
      await expect(copy).toContainText('Beach volleyball');
      await expect(copy).toContainText('Jun 12, 2031');
      expect(
        (
          await page.request.get(
            `/organizations/${tenant.slug}/tournaments/gulf-coast-beach-open-2`,
          )
        ).status(),
      ).toBe(200);
    },
  );

  test(
    'a web address that is another organization’s tournament or unknown opens the form empty',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { tournaments } = await copyable(page);
      const other = await seedTenant({ name: 'E2E Other Org', locations: LOCATIONS });
      await seedTournament(other, {
        name: 'Other Open',
        slug: 'other-open',
        locations: [PELICAN],
        startDate: dateFromToday(40),
        endDate: dateFromToday(40),
      });
      for (const slug of ['other-open', 'no-such-tournament']) {
        await page.goto(`${tournaments}?copyOf=${slug}#create-tournament`);
        await expect(form(page)).toBeVisible();
        await expect(page.locator('#name')).toHaveValue('');
        await expect(page.locator('#slug')).toHaveValue('');
        await expect(copyNote(page)).toHaveCount(0);
        await expect(page.locator('#create-tournament').getByRole('alert')).toHaveCount(0);
      }
    },
  );

  test('the form shows a skeleton while the source is held, and the state passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { copyPath } = await copyable(page);
    const held = await holdQueries(page, ['tournaments:getForCopy']);
    await page.goto(copyPath);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading the tournament to copy.' }),
    ).toBeAttached();
    await expect(form(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-copy-loading');
    await expectAccessible(page);

    held.release();
    await expect(form(page)).toBeVisible();
    await expect(page.locator('#name')).toHaveValue('Gulf Coast Beach Open');
  });

  test('a source that fails to load opens the form empty with an alert that passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { copyPath } = await copyable(page);
    await failFirstAnswer(page, 'tournaments:getForCopy');
    await page.goto(copyPath);
    const alert = page.locator('#create-tournament').getByRole('alert');
    await expect(alert).toContainText('The tournament to copy could not be loaded.');
    await expect(form(page)).toBeVisible();
    await expect(page.locator('#name')).toHaveValue('');
    await screenshot(page, testInfo, 'tournament-copy-error');
    await expectAccessible(page);
  });

  test(
    'a league organizer opening the copy address sees the no-access view and no Copy action',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { copyPath, managePath } = await copyable(page, 'leagueOrganizer');
      for (const [path, heading] of [
        [copyPath, 'You can’t manage this organization'],
        [managePath, 'You can’t manage this tournament'],
      ]) {
        await page.goto(path);
        await expect(main(page).getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await expect(copyLink(page)).toHaveCount(0);
        await expect(form(page)).toHaveCount(0);
      }
    },
  );
});

test.describe('an assigned league organizer', () => {
  test('manages and publishes the tournament, with the organizer sidebar and a breadcrumb they can follow', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath, publicPath } = await assignedTo(page, ['winter-doubles-classic']);
    await page.goto(managePath);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(copyLink(page)).toHaveCount(0);
    const crumbs = main(page).getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumbs.getByRole('link', { name: 'Your organizations' })).toHaveAttribute(
      'href',
      '/app',
    );
    await expect(crumbs.getByRole('link', { name: 'Winter Doubles Classic' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The sidebar is the phone sheet's content below 1024px, so it is read hidden.
    const nav = page.getByRole('navigation', {
      name: `${tenant.name} tournaments`,
      includeHidden: true,
    });
    const mine = nav.getByRole('list', { name: 'Your tournaments', includeHidden: true });
    await expect(mine.getByRole('link', { includeHidden: true })).toHaveCount(1);
    await expect(
      mine.getByRole('link', { name: 'Winter Doubles Classic', includeHidden: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Staff', includeHidden: true })).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-organizer');
    await expectAccessible(page);

    await publishButton(page).click();
    await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
    await expect(stateBadge(page)).toHaveText('Published');
    expect((await page.request.get(publicPath)).status()).toBe(200);
  });

  test('cannot open the admin area, and Home links to their tournament', async ({ page }) => {
    const { tenant, managePath } = await assignedTo(page, ['winter-doubles-classic']);
    await page.goto(`/app/organizations/${tenant.slug}/tournaments`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
    ).toBeVisible();
    await page.goto('/app');
    await expect(
      page.getByRole('link', { name: tenant.name, includeHidden: true }).first(),
    ).toHaveAttribute('href', managePath);
  });
});

test.describe('Tournaments: editing the details', () => {
  const editForm = (page: Page) => page.locator('#edit-details form');
  const field = (page: Page, id: string) => page.locator(`#details-${id}`);
  const saveButton = (page: Page) => editForm(page).getByRole('button', { name: /^Save changes/ });
  const saveStatus = (page: Page) => editForm(page).locator('[data-slot="save-status"]');
  const undoButton = (page: Page) => editForm(page).getByRole('button', { name: 'Undo' });

  async function publishedWithTeams(page: Page, teams: number) {
    const { user, tenant } = await memberOf(page, 'orgAdmin');
    const publicPath = await seedTournament(tenant, {
      name: 'Gulf Coast Beach Open',
      slug: 'gulf-coast-beach-open',
      locations: [PELICAN],
      startDate: dateFromToday(40),
      endDate: dateFromToday(41),
      registrationDeadline: dateFromToday(30),
      maximumTeams: 4,
    });
    for (let i = 1; i <= teams; i++) await seedTournamentTeam(tenant, i);
    return {
      user,
      tenant,
      publicPath,
      managePath: `/app/organizations/${tenant.slug}/tournaments/gulf-coast-beach-open`,
    };
  }

  async function seedTournamentTeam(tenant: { slug: string }, index: number) {
    const captain = await seedUser(newUser(`Captain ${index}`));
    await convexRun('testing:seedTournamentTeam', {
      organizationSlug: tenant.slug,
      tournamentSlug: 'gulf-coast-beach-open',
      name: `Team ${index}`,
      captainEmail: captain.email,
    });
  }

  async function register(browser: Browser, tenant: { slug: string }, name: string) {
    const captain = await otherUser(browser, newUser('Captain'));
    await captain.goto(
      `/app/organizations/${tenant.slug}/tournaments/gulf-coast-beach-open/register`,
    );
    await captain.locator('#team-name').fill(name);
    await captain.getByRole('button', { name: 'Register team' }).click();
    await expect(captain.getByRole('heading', { level: 1, name })).toBeVisible();
    await captain.context().close();
  }

  test('an org admin raises the maximum from 4 to 6, and two more teams register', async ({
    page,
    browser,
  }, testInfo) => {
    test.slow(); // two sign-ups after a seeded tournament and a form edit: over 30 s on a loaded WebKit runner
    const { tenant, publicPath, managePath } = await publishedWithTeams(page, 4);
    await page.goto(publicPath);
    await expect(page.locator('#registration').locator('p').first()).toHaveText('Full');

    await page.goto(managePath);
    await expect(field(page, 'maximum-teams')).toHaveValue('4');
    await expect(field(page, 'start-date')).toHaveValue(dateFromToday(40));
    await expect(editForm(page).locator('[data-slot="structure"]')).toHaveText(/Bracket only/);
    await screenshot(page, testInfo, 'tournament-edit-details');
    await expectAccessible(page);

    await field(page, 'maximum-teams').fill('6');
    await chooseChip(chipLabel(page, '3 sets'));
    await saveButton(page).click();
    await expect(saveStatus(page)).toContainText('Details saved.');
    await expect(undoButton(page)).toBeVisible();
    await expect(main(page).locator('dl')).toContainText('Up to 6 teams');
    await screenshot(page, testInfo, 'tournament-edit-details-saved');
    await expectAccessible(page);

    await page.goto(publicPath);
    await expect(page.locator('#registration')).toContainText('Registration open');
    await register(browser, tenant, 'Fifth Team');
    await register(browser, tenant, 'Sixth Team');
    await page.reload();
    await expect(page.locator('#registration').locator('p').first()).toHaveText('Full');
  });

  test('a maximum below the team count shows under the field on leaving it, and the form sends nothing', async ({
    page,
  }, testInfo) => {
    const { managePath } = await publishedWithTeams(page, 3);
    await page.goto(managePath);
    await field(page, 'maximum-teams').fill('2');
    await field(page, 'maximum-teams').blur();
    await expect(page.locator('#details-maximum-teams-error')).toHaveText(
      '3 teams are registered. Enter 3 or more.',
    );
    await saveButton(page).click();
    await expect(field(page, 'maximum-teams')).toBeFocused();
    await expect(saveStatus(page)).toHaveText('');
    await screenshot(page, testInfo, 'tournament-edit-details-error');
    await expectAccessible(page);
    await field(page, 'maximum-teams').fill('3');
    await expect(page.locator('#details-maximum-teams-error')).toHaveCount(0);
  });

  test('opening the page with #edit-details scrolls to the form and focuses its first field', async ({
    page,
  }) => {
    const { managePath } = await publishedWithTeams(page, 0);
    await page.goto(`${managePath}#edit-details`);
    await expect(field(page, 'start-date')).toBeFocused();
    await expect(page.locator('#edit-details')).toBeInViewport();
  });

  test(
    'an end date before the start and a deadline after it show under their fields',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { managePath } = await publishedWithTeams(page, 0);
      await page.goto(managePath);
      await field(page, 'end-date').fill(dateFromToday(39));
      await field(page, 'end-date').blur();
      await field(page, 'registration-deadline').fill(dateFromToday(41));
      await field(page, 'registration-deadline').blur();
      await expect(page.locator('#details-end-date-error')).toHaveText(
        'The end date must be on or after the start date.',
      );
      await expect(page.locator('#details-registration-deadline-error')).toContainText(
        'The registration deadline must be on or before the start date',
      );
    },
  );

  test.describe('an Undo the server refuses', () => {
    test.use({ expectedConvexErrors: ['tournaments:undoUpdateDetails'] });

    test('Undo brings the earlier values back, and is refused with the reason once teams fill the earlier maximum', async ({
      page,
    }, testInfo) => {
      const { tenant, managePath } = await publishedWithTeams(page, 3);
      await page.goto(managePath);
      await field(page, 'maximum-teams').fill('6');
      await saveButton(page).click();
      await expect(saveStatus(page)).toContainText('Details saved.');
      await undoButton(page).click();
      await expect(saveStatus(page)).toContainText('Earlier details restored.');
      await expect(saveStatus(page).locator('[tabindex="-1"]')).toBeFocused();
      await expect(field(page, 'maximum-teams')).toHaveValue('4');

      await field(page, 'maximum-teams').fill('6');
      await saveButton(page).click();
      await expect(undoButton(page)).toBeVisible();
      await seedTournamentTeam(tenant, 4);
      await seedTournamentTeam(tenant, 5);
      await seedTournamentTeam(tenant, 6);
      await undoButton(page).click();
      await expect(saveStatus(page)).toContainText(
        '6 teams are registered, more than the earlier maximum of 4, so it cannot be undone.',
      );
      await expect(field(page, 'maximum-teams')).toHaveValue('6');
      await screenshot(page, testInfo, 'tournament-edit-details-undo-refused');
      await expectAccessible(page);
    });
  });

  test.describe('a save refused as out of date', () => {
    test.use({ expectedConvexErrors: ['tournaments:updateDetails'] });

    test('a form loaded before another editor saved is refused with the alert, and saving again works', async ({
      page,
    }, testInfo) => {
      const { managePath } = await publishedWithTeams(page, 0);
      await page.goto(managePath);
      const held = await holdQueries(page, ['tournaments:getForManagement']);
      await page.reload();
      await expect.poll(() => held.isHolding()).toBe(true);
      held.release();
      await expect(field(page, 'maximum-teams')).toHaveValue('4');
      await field(page, 'maximum-teams').fill('9');
      await convexRun('testing:setTournamentMaximumTeams', {
        organizationSlug: managePath.split('/')[3],
        tournamentSlug: 'gulf-coast-beach-open',
        maximumTeams: 12,
      });
      await expect(page.getByRole('main').getByText('Up to 12 teams')).toBeVisible();
      await expect(field(page, 'maximum-teams')).toHaveValue('9');
      await saveButton(page).click();
      const alert = editForm(page).getByRole('alert');
      await expect(alert).toContainText(
        'Someone else changed this tournament while you were editing.',
      );
      await expect(alert).toBeFocused();
      await expect(field(page, 'maximum-teams')).toHaveValue('9');
      await screenshot(page, testInfo, 'tournament-edit-details-changed');
      await expectAccessible(page);
      await saveButton(page).click();
      await expect(saveStatus(page)).toContainText('Details saved.');
      await expect(main(page).locator('dl')).toContainText('Up to 9 teams');
    });
  });

  test.describe('a save the server fails', () => {
    test.use({ expectedConvexErrors: ['tournaments:updateDetails'] });

    test('keeps every field, shows the alert, and passes the axe helper', async ({
      page,
    }, testInfo) => {
      const { managePath } = await publishedWithTeams(page, 0);
      await failMutation(page, 'tournaments:updateDetails');
      await page.goto(managePath);
      await field(page, 'maximum-teams').fill('8');
      await saveButton(page).click();
      const alert = editForm(page).getByRole('alert');
      await expect(alert).toContainText('The tournament details could not be saved.');
      await expect(alert).toBeFocused();
      await expect(field(page, 'maximum-teams')).toHaveValue('8');
      await screenshot(page, testInfo, 'tournament-edit-details-failed');
      await expectAccessible(page);
    });
  });

  test('while the save is held the button reads Saving…, the fields keep their values, and the state passes the axe helper', async ({
    page,
  }, testInfo) => {
    const held = await holdMutations(page);
    const { managePath } = await publishedWithTeams(page, 0);
    await page.goto(managePath);
    await field(page, 'maximum-teams').fill('8');
    held.hold();
    await saveButton(page).click();
    await expect(editForm(page).getByRole('button', { name: 'Saving…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(field(page, 'maximum-teams')).toHaveValue('8');
    await screenshot(page, testInfo, 'tournament-edit-details-saving');
    await expectAccessible(page);
    held.release();
    await expect(saveStatus(page)).toContainText('Details saved.');
  });

  test('after Undo the restored state passes the axe helper', async ({ page }, testInfo) => {
    const { managePath } = await publishedWithTeams(page, 0);
    await page.goto(managePath);
    await field(page, 'maximum-teams').fill('8');
    await saveButton(page).click();
    await undoButton(page).click();
    await expect(saveStatus(page)).toContainText('Earlier details restored.');
    await expect(field(page, 'maximum-teams')).toHaveValue('4');
    await screenshot(page, testInfo, 'tournament-edit-details-restored');
    await expectAccessible(page);
  });

  test('pressing Save offline shows the offline alert and keeps every field', async ({
    page,
    context,
  }, testInfo) => {
    const { managePath } = await publishedWithTeams(page, 0);
    await page.goto(managePath);
    await field(page, 'maximum-teams').fill('8');
    await context.setOffline(true);
    await expect(saveButton(page)).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
    await saveButton(page).click({ force: true });
    await expect(editForm(page).getByRole('alert')).toContainText(
      "You're offline. Nothing was sent.",
    );
    await expect(field(page, 'maximum-teams')).toHaveValue('8');
    await screenshot(page, testInfo, 'tournament-edit-details-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });

  test('a soccer tournament offers no sets per game', VIEWPORT_AGNOSTIC, async ({ page }) => {
    const { tenant } = await memberOf(page, 'orgAdmin');
    await seedTournament(tenant, {
      name: 'Kick Off Cup',
      slug: 'kick-off-cup',
      sport: 'soccer',
      locations: [PELICAN],
      division: { gender: 'coed', playersPerSide: 7, level: 'rec', ageGroup: 'adult' },
      startDate: dateFromToday(40),
      endDate: dateFromToday(40),
      registrationDeadline: dateFromToday(30),
    });
    await page.goto(`/app/organizations/${tenant.slug}/tournaments/kick-off-cup`);
    await expect(field(page, 'maximum-teams')).toBeVisible();
    await expect(editForm(page).getByText('Sets per game')).toHaveCount(0);
  });
});

test.describe('Tournaments: the teams on the management page', () => {
  const SLUG = 'gulf-coast-beach-open';
  const TEAMS_QUERY = 'teams:listForTournamentOrganizer';
  const WAITLIST_QUERY = 'waitlist:listForTournament';
  const A_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

  const section = (page: Page) => page.locator('section[aria-labelledby="teams-heading"]');
  const teamRows = (page: Page) => section(page).locator('#teams-list > li');
  const teamCount = (page: Page) => section(page).locator('[data-slot="team-count"]');
  const box = (locator: Locator) =>
    locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + window.scrollX, y: y + window.scrollY, width, height };
    });

  interface RosterSeed {
    name: string;
    players?: number;
  }

  async function managed(
    page: Page,
    { status = 'published', teams = [] }: { status?: 'draft' | 'published'; teams?: RosterSeed[] },
  ) {
    const { tenant } = await memberOf(page, 'orgAdmin');
    await seedTournament(tenant, {
      name: 'Gulf Coast Beach Open',
      slug: SLUG,
      locations: [PELICAN],
      division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
      startDate: dateFromToday(40),
      endDate: dateFromToday(41),
      registrationDeadline: dateFromToday(30),
      maximumTeams: 16,
      status,
    });
    const teamIds = await seedRosters(tenant, teams);
    return {
      tenant,
      teamIds,
      managePath: `/app/organizations/${tenant.slug}/tournaments/${SLUG}`,
    };
  }

  async function seedRosters(tenant: { slug: string }, teams: RosterSeed[]): Promise<string[]> {
    if (teams.length === 0) return [];
    const { teamIds } = (await convexRun('testing:seedTournamentRosters', {
      organizationSlug: tenant.slug,
      tournamentSlug: SLUG,
      teams,
    })) as { teamIds: string[] };
    return teamIds;
  }

  test('lists every registered team in name order, confirmed or not, each linked to its roster', async ({
    page,
  }, testInfo) => {
    const { managePath, teamIds } = await managed(page, {
      teams: [
        { name: 'Sunrise Setters', players: 1 },
        { name: 'Sand Crabs', players: 2 },
        { name: 'Net Results', players: 1 },
        { name: 'Dig Dynasty', players: 1 },
      ],
    });
    await convexRun('testing:addTeamInvite', {
      teamId: teamIds[0],
      email: newUser('Invitee').email,
      expiresAt: Date.now() + A_WEEK_MS,
    });
    await page.goto(managePath);

    await expect(teamCount(page)).toHaveText('4 of 16 teams');
    const headings = (await main(page).locator('h2').allTextContents()).map((heading) =>
      heading.trim(),
    );
    expect(headings.slice(0, 5)).toEqual([
      'Details',
      'Teams',
      'Waitlist',
      'Seeds and bracket',
      'Edit details',
    ]);
    await expect(teamRows(page).locator('h3')).toHaveText([
      'Dig Dynasty',
      'Net Results',
      'Sand Crabs',
      'Sunrise Setters',
    ]);
    const idOf = { 'Sunrise Setters': teamIds[0], 'Sand Crabs': teamIds[1] };
    await expect(teamRows(page).nth(3).locator('h3 a')).toHaveAttribute(
      'href',
      `/app/teams/${idOf['Sunrise Setters']}`,
    );
    await expect(teamRows(page).nth(2).locator('h3 a')).toHaveAttribute(
      'href',
      `/app/teams/${idOf['Sand Crabs']}`,
    );
    await expect(teamRows(page).first()).toContainText('Captain: Dig Dynasty 1');
    await expect(teamRows(page).locator('[data-slot="roster"]')).toHaveText([
      '1 of 2 players · 1 more needed',
      '1 of 2 players · 1 more needed',
      '2 of 2 players',
      '1 of 2 players · 1 more needed',
    ]);
    await expect(teamRows(page).locator('[data-slot="invites"]')).toHaveText('1 pending invite');
    await expect(section(page).locator('[data-slot="badge"]')).toHaveText([
      'Below minimum',
      'Below minimum',
      'Below minimum',
    ]);
    await expect(teamRows(page).nth(2).locator('[data-slot="badge"]')).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-teams');
    await expectAccessible(page);

    await teamRows(page).nth(2).getByRole('link', { name: 'Sand Crabs' }).click();
    await expect(page).toHaveURL(`/app/teams/${idOf['Sand Crabs']}`);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Sand Crabs' })).toBeVisible();
  });

  for (const [status, words] of [
    ['published', 'Teams appear here when captains register them.'],
    ['draft', 'Teams can register once the tournament is published.'],
  ] as const) {
    test(`a ${status} tournament with no teams says so, with no count`, async ({
      page,
    }, testInfo) => {
      const { managePath } = await managed(page, { status });
      await page.goto(managePath);
      await expect(section(page)).toContainText('No teams yet');
      await expect(section(page)).toContainText(words);
      await expect(teamCount(page)).toHaveCount(0);
      await screenshot(page, testInfo, `tournament-teams-empty-${status}`);
      await expectAccessible(page);
    });
  }

  test('a team that registers while the page is open joins the list in name order, and a roster change updates its line', async ({
    page,
  }) => {
    const { tenant, managePath, teamIds } = await managed(page, {
      teams: [
        { name: 'Net Results', players: 1 },
        { name: 'Sand Crabs', players: 1 },
      ],
    });
    await page.goto(managePath);
    await expect(teamRows(page).locator('h3')).toHaveText(['Net Results', 'Sand Crabs']);

    await seedRosters(tenant, [{ name: 'Dig Dynasty', players: 1 }]);
    await expect(teamRows(page).locator('h3')).toHaveText([
      'Dig Dynasty',
      'Net Results',
      'Sand Crabs',
    ]);
    await expect(teamCount(page)).toHaveText('3 of 16 teams');

    const teammate = await seedUser(newUser('Teammate'));
    await convexRun('testing:addToTeam', { teamId: teamIds[1], email: teammate.email });
    const crabs = teamRows(page).nth(2);
    await expect(crabs.locator('[data-slot="roster"]')).toHaveText('2 of 2 players');
    await expect(crabs.locator('[data-slot="badge"]')).toHaveCount(0);
  });

  test('moving from one tournament to another lists the teams of the one opened, and never those of the one left', async ({
    page,
  }) => {
    const { tenant, managePath } = await managed(page, {
      teams: [
        { name: 'Net Results', players: 1 },
        { name: 'Sand Crabs', players: 2 },
      ],
    });
    const second = await seedTournament(tenant, {
      name: 'Gulf Coast King of the Beach',
      slug: 'gulf-coast-king',
      locations: [PELICAN],
      startDate: dateFromToday(50),
      endDate: dateFromToday(51),
      registrationDeadline: dateFromToday(45),
      maximumTeams: 8,
    });
    const draft = await seedTournament(tenant, {
      name: 'Gulf Coast Draft Open',
      slug: 'gulf-coast-draft',
      locations: [PELICAN],
      startDate: dateFromToday(60),
      endDate: dateFromToday(61),
      registrationDeadline: dateFromToday(55),
      maximumTeams: 8,
      status: 'draft',
    });
    await convexRun('testing:seedTournamentRosters', {
      organizationSlug: tenant.slug,
      tournamentSlug: 'gulf-coast-king',
      teams: [{ name: 'Dig Dynasty', players: 1 }],
    });
    const goInTab = (path: string) =>
      page.evaluate((target) => {
        history.pushState(null, '', target);
        dispatchEvent(new PopStateEvent('popstate'));
      }, path);
    const heading = (name: string) => main(page).getByRole('heading', { level: 1, name });

    await page.goto(managePath);
    await expect(teamRows(page).locator('h3')).toHaveText(['Net Results', 'Sand Crabs']);
    await expect(teamCount(page)).toHaveText('2 of 16 teams');

    // Records any paint where a team of the tournament left sits under the address of the one opened.
    await page.evaluate(() => {
      const leaks: string[] = [];
      Object.assign(window, { leaks });
      new MutationObserver(() => {
        const text = document.querySelector('#teams')?.textContent ?? '';
        if (
          !location.pathname.endsWith('/gulf-coast-beach-open') &&
          /Net Results|Sand Crabs/.test(text)
        )
          leaks.push(`${location.pathname}: ${text}`);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    await goInTab(`/app${second}`);
    await expect(heading('Gulf Coast King of the Beach')).toBeVisible();
    await expect(teamRows(page).locator('h3')).toHaveText(['Dig Dynasty']);
    await expect(teamCount(page)).toHaveText('1 of 8 teams');

    await goInTab(`/app${draft}`);
    await expect(heading('Gulf Coast Draft Open')).toBeVisible();
    await expect(section(page)).toContainText('No teams yet');
    await expect(section(page)).toContainText(
      'Teams can register once the tournament is published.',
    );
    await expect(teamRows(page)).toHaveCount(0);
    await expect(teamCount(page)).toHaveCount(0);

    await goInTab(managePath);
    await expect(teamRows(page).locator('h3')).toHaveText(['Net Results', 'Sand Crabs']);
    await expect(teamCount(page)).toHaveText('2 of 16 teams');
    expect(await page.evaluate(() => (window as unknown as { leaks: string[] }).leaks)).toEqual([]);
  });

  test('the full page answers while the teams are held', async ({ page }) => {
    const held = await holdQueries(page, [TEAMS_QUERY], { splitHeldAnswers: true });
    const { managePath } = await managed(page, {
      teams: [{ name: 'Net Results', players: 1 }],
    });
    await page.goto(managePath);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(section(page).getByRole('status')).toHaveText('Loading the teams.');
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Gulf Coast Beach Open' }),
    ).toBeVisible();
    await expect(page.locator('#waitlist')).toBeVisible();
    await expect(page.locator('#edit-details')).toBeVisible();
    held.release();
    await expect(teamRows(page)).toHaveCount(1);
  });

  const ANSWER_ORDERS: [string, AnswerOrder][] = [
    ['the waitlist answers before the teams', [[WAITLIST_QUERY], [TEAMS_QUERY]]],
    ['the teams answer before the waitlist', [[TEAMS_QUERY], [WAITLIST_QUERY]]],
    ['the teams and the waitlist answer together', [[TEAMS_QUERY, WAITLIST_QUERY]]],
  ];

  for (const [order, firstAnswerOrder] of ANSWER_ORDERS) {
    test.describe(`when ${order}`, () => {
      test('the page shows while the teams are held, then the rows on the same connection', async ({
        page,
      }) => {
        const held = await holdQueries(page, [TEAMS_QUERY], {
          splitHeldAnswers: true,
          firstAnswerOrder,
        });
        const { managePath } = await managed(page, {
          teams: [{ name: 'Net Results', players: 1 }],
        });
        await page.goto(managePath);
        await expect.poll(() => held.isHolding()).toBe(true);
        await expect(section(page).getByRole('status')).toHaveText('Loading the teams.');
        await expect(page.locator('#waitlist')).toBeVisible();
        const sockets = held.socketsOpened();
        held.release();
        await expect(teamRows(page).locator('h3')).toHaveText(['Net Results']);
        expect(held.socketsOpened()).toBe(sockets);
      });

      test('offline while the teams are held, the section says the teams show when connected', async ({
        page,
        context,
      }) => {
        const { managePath } = await managed(page, {
          teams: [{ name: 'Net Results', players: 1 }],
        });
        const held = await holdQueries(page, [TEAMS_QUERY], {
          splitHeldAnswers: true,
          firstAnswerOrder,
        });
        await page.goto(managePath);
        await expect.poll(() => held.isHolding()).toBe(true);
        await context.setOffline(true);
        await expect(section(page).locator('[data-slot="offline-line"]')).toHaveText(
          "The teams show when you're connected.",
        );
        await context.setOffline(false);
      });
    });
  }

  test.describe('the section keeps its height when the answer arrives', () => {
    async function measured(page: Page, managePath: string) {
      const held = await holdQueries(page, [TEAMS_QUERY], {
        watchFromStart: false,
        splitHeldAnswers: true,
      });
      await page.goto(managePath);
      await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
      held.watchNewSubscriptions();
      await page.reload();
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(section(page).getByRole('status')).toHaveText('Loading the teams.');
      const measure = async () => ({
        section: await box(section(page)),
        next: await box(page.locator('#waitlist')),
      });
      const loading = await measure();
      held.release();
      await expect(section(page).getByRole('status')).toHaveCount(0);
      return { loading, loaded: await measure() };
    }

    test('with teams that have no pending invite, the rows take the room of the skeleton rows', async ({
      page,
    }, testInfo) => {
      const { managePath } = await managed(page, {
        teams: [
          { name: 'Dig Dynasty', players: 1 },
          { name: 'Net Results', players: 2 },
          { name: 'Sand Crabs', players: 1 },
        ],
      });
      const { loading, loaded } = await measured(page, managePath);
      expect(Math.abs(loaded.section.height - loading.section.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(loaded.next.y - loading.next.y)).toBeLessThanOrEqual(1);
      expect(loaded.section.y).toBe(loading.section.y);
      await screenshot(page, testInfo, 'tournament-teams-loaded');
    });

    for (const status of ['published', 'draft'] as const) {
      test(`with no teams in a ${status} tournament, the empty state takes the room of the loading view`, async ({
        page,
      }) => {
        const { managePath } = await managed(page, { status });
        const { loading, loaded } = await measured(page, managePath);
        expect(Math.abs(loaded.section.height - loading.section.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(loaded.next.y - loading.next.y)).toBeLessThanOrEqual(1);
      });
    }
  });

  test.describe('a failed answer', () => {
    test('shows its own error with Try again, and the rest of the page shows', async ({
      page,
    }, testInfo) => {
      const { managePath } = await managed(page, { teams: [{ name: 'Net Results', players: 1 }] });
      await failFirstAnswer(page, TEAMS_QUERY);
      await page.goto(managePath);
      await expect(section(page).getByRole('alert')).toContainText(
        'The teams could not be loaded.',
      );
      await expect(section(page).getByRole('link', { name: 'Try again' })).toHaveAttribute(
        'href',
        managePath,
      );
      await expect(page.locator('#waitlist')).toBeVisible();
      await expect(page.locator('#edit-details')).toBeVisible();
      await screenshot(page, testInfo, 'tournament-teams-error');
      await expectAccessible(page);
    });
  });

  test('offline before the first answer, the section says the teams show when connected', async ({
    page,
    context,
  }, testInfo) => {
    const { managePath } = await managed(page, { teams: [{ name: 'Net Results', players: 1 }] });
    const held = await holdQueries(page, [TEAMS_QUERY], { splitHeldAnswers: true });
    await page.goto(managePath);
    await expect.poll(() => held.isHolding()).toBe(true);
    await context.setOffline(true);
    await expect(section(page).locator('[data-slot="offline-line"]')).toHaveText(
      "The teams show when you're connected.",
    );
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Gulf Coast Beach Open');
    await screenshot(page, testInfo, 'tournament-teams-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });
});
