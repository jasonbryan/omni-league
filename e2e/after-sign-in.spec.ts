import { tokensSettled } from './support/auth-tokens';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LOCATION = { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX' };

const organization = () =>
  seedTenant({
    name: 'E2E After Sign-in',
    locations: [LOCATION],
    leagues: [{ name: LEAGUE, sport: 'soccer', locations: [LOCATION.name], status: 'published' }],
  });

test.describe('after sign-in', () => {
  test.describe('the page the visitor started from', () => {
    test('opening a signed-in-only URL while signed out and then signing in returns to it, query and hash included', async ({
      page,
    }) => {
      const tenant = await organization();
      const user = await seedUser(newUser('Guard'));
      const target = `/app/organizations/${tenant.slug}/locations?tab=a#list`;

      await page.goto(target);
      await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=${encodeURIComponent(target)}`);
      const tokens = tokensSettled(page);
      await page.locator('#email').fill(user.email);
      await page.locator('#password').fill(user.password);
      await page.getByRole('button', { name: 'Sign in' }).click();

      await expect(page).toHaveURL(`${baseURL}${target}`);
      await tokens;
    });
  });
});
