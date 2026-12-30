import { expectAccessible } from './support/a11y';
import { seedPublishedCamp } from './support/camp';
import { seedCampRegistration } from './support/camp-registrations';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { homeHeading } from './support/home';
import { screenshot } from './support/screenshot';
import { otherUser, signUp } from './support/session';
import { dateFromToday, seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'North Beach Sand Courts';
const CAMP = 'Junior Beach Volleyball Camp';
const SLUG = 'junior-beach-volleyball-camp';

test('an admin gives a coach access by email, and the coach opens the camp from Home and sees who is registered', async ({
  page,
  browser,
}, testInfo) => {
  const [admin, coach, guardian] = [newUser('Admin'), newUser('Coach'), newUser('Guardian')];
  await signUp(page, admin);
  await seedUser(guardian);
  const tenant = await seedTenant({
    name: 'E2E Coach',
    locations: [{ name: PLACE, address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' }],
  });
  await seedPublishedCamp(tenant, {
    name: CAMP,
    slug: SLUG,
    locations: [PLACE],
    minimumAge: 9,
    maximumAge: 17,
    sessions: [
      {
        name: 'Week 1',
        startDate: dateFromToday(30),
        endDate: dateFromToday(34),
        registrationDeadline: dateFromToday(23),
        priceCents: 12_500,
      },
    ],
  });
  await seedCampRegistration(tenant, SLUG, 'Week 1', guardian, {
    kind: 'minor',
    minorName: 'Maya R.',
  });

  const coachPage = await otherUser(browser, coach);
  for (const [email, role] of [
    [admin.email, 'admin'],
    [coach.email, 'assigned'],
  ]) {
    await convexRun('testing:addMembership', { organizationSlug: tenant.slug, email, role });
  }

  await page.goto(`/app/organizations/${tenant.slug}/camps/${SLUG}#add-coach`);
  await page.locator('#coach-name').fill('Dana Ruiz');
  await page.locator('#coach-email').fill(coach.email);
  await page.locator('#add-coach').getByRole('button', { name: 'Add coach' }).click();
  await expect(page.locator('#coaches-list')).toContainText('Dana Ruiz');

  await coachPage.goto('/app');
  await expect(homeHeading(coachPage)).toBeVisible();
  await coachPage
    .getByRole('region', { name: 'You coach' })
    .getByRole('link', { name: CAMP })
    .click();
  const main = coachPage.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: CAMP })).toBeVisible();
  await expect(main.getByRole('button', { name: '1 of 20 registered in Week 1' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const registrants = main.getByRole('region', { name: /^Registrants of/ });
  await expect(registrants.locator('tbody tr')).toHaveCount(1);
  await expect(registrants).toContainText('Maya R.');
  await expect(registrants).toContainText(`Guardian: ${guardian.name}`);
  await expect(main).not.toContainText(guardian.email);
  await expect(main).not.toContainText('$');
  await expect(main.getByRole('button', { name: /Add|Edit|Publish|Rename|Remove/ })).toHaveCount(0);
  await screenshot(coachPage, testInfo, 'camp-as-coach');
  await expectAccessible(coachPage);
  await coachPage.context().close();
});
