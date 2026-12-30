import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { seedPublishedCamp } from './support/camp';
import { seedCampRegistration } from './support/camp-registrations';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { homeHeading } from './support/home';
import { screenshot } from './support/screenshot';
import { finishSignUp, signUp } from './support/session';
import { dateFromToday, seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'North Beach Sand Courts';
const CAMP = 'Junior Beach Volleyball Camp';
const SLUG = 'junior-beach-volleyball-camp';

test('an admin invites a coach by email, and the coach signs up, accepts, lands on the camp, and sees who is registered and no payment', async ({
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

  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: admin.email,
    role: 'admin',
  });

  await page.goto(`/app/organizations/${tenant.slug}/camps/${SLUG}#add-coach`);
  await page.locator('#coach-name').fill('Dana Ruiz');
  await page.locator('#coach-email').fill(coach.email);
  const panel = page.locator('#add-coach');
  await panel.getByRole('button', { name: 'Add coach' }).click();
  await expect(panel.getByRole('heading', { name: 'Invite link ready' })).toBeFocused();
  const link = await page.locator('#invite-link').inputValue();
  await screenshot(page, testInfo, 'coach-invite-link');
  await expectPanelAccessible(page);
  await panel.getByRole('button', { name: 'Done' }).click();
  const coaches = page.getByRole('region', { name: 'Coaches' });
  await expect(coaches).toContainText('Dana Ruiz is invited.');
  await expect(page.locator('#coaches-list')).toContainText('Invited, until');

  const coachContext = await browser.newContext({ baseURL });
  const coachPage = await coachContext.newPage();
  await coachPage.goto(link);
  const main = coachPage.getByRole('main');
  await expect(main).toContainText(`You’re invited to coach ${CAMP}.`);
  await main.getByRole('link', { name: 'Create an account' }).click();
  const tokens = tokensSettled(coachPage);
  await coachPage.locator('#name').fill(coach.name);
  await coachPage.locator('#email').fill(coach.email);
  await coachPage.locator('#password').fill(coach.password);
  await coachPage.getByRole('checkbox', { name: 'I am 18 or older' }).click();
  await coachPage.getByRole('button', { name: /Create account/ }).click();
  await finishSignUp(coachPage, coach);
  await expect(coachPage).toHaveURL(`${baseURL}/invites/accept`, { timeout: 20_000 });
  await tokens;
  await main.getByRole('button', { name: 'Accept invite' }).click();
  await main.getByRole('link', { name: `Open ${CAMP}` }).click();

  await expect(coachPage).toHaveURL(`${baseURL}/app/organizations/${tenant.slug}/camps/${SLUG}`);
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
  await expect(page.locator('#coaches-list')).toContainText(`Has access as ${coach.email}`);

  await coachPage.goto('/app');
  await expect(homeHeading(coachPage)).toBeVisible();
  await expect(
    coachPage.getByRole('region', { name: 'You coach' }).getByRole('link', { name: CAMP }),
  ).toBeVisible();
  await coachContext.close();
});
