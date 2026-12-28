import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import { dateFromToday, seedSeasons, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');
test.use({ expectedConvexErrors: ['seasons:publish'] });

const FIELDS = 'Redfish Flats Fields';

test('an org admin refused a publish connects Stripe from the refusal, comes back, and publishes', async ({
  page,
}) => {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Publish Needs Stripe',
    locations: [{ name: FIELDS, address: '880 Redfish Flats Ln, Rockport, TX 78382' }],
    leagues: [{ name: 'Coed 7v7 Rec', sport: 'soccer', locations: [FIELDS] }],
  });
  await Promise.all([
    convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role: 'orgAdmin',
    }),
    seedSeasons(tenant, 'coed-7v7-rec', [
      {
        name: 'Fall Season',
        slug: 'fall-season',
        startDate: dateFromToday(40),
        endDate: dateFromToday(90),
        registrationDeadline: dateFromToday(30),
        playersPerSide: 7,
        status: 'draft',
      },
    ]),
  ]);
  const league = `/app/organizations/${tenant.slug}/leagues/coed-7v7-rec`;
  const main = page.getByRole('main');
  const season = page.locator('#seasons-list > li');
  const dialog = page.getByRole('alertdialog');
  const publish = async () => {
    await page.goto(league);
    await page.getByRole('button', { name: 'Publish Fall Season' }).click();
    await dialog.getByRole('button', { name: 'Publish season' }).click();
  };

  await publish();
  await expect(dialog.getByRole('alert')).toContainText(
    "Your organization's Stripe account must be able to take payments before you publish.",
  );
  await expect(season).toContainText('Draft');

  await dialog.getByRole('link', { name: 'Go to Payments' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/organizations/${tenant.slug}/payments$`));
  await expect(dialog).toHaveCount(0);
  await expect(main).toBeFocused();

  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  await expect(main.getByRole('region', { name: 'Stripe account' }).getByRole('status')).toHaveText(
    'Ready to take payments',
  );

  await publish();
  await expect(dialog).toHaveCount(0);
  await expect(season).toContainText('Published');
});
