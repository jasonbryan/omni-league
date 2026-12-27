import type { Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { expectAccessible } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { finishSignUp, signUp } from './support/session';
import { seedTenant, type Tenant } from './support/tenant';
import { accountByEmail, newUser, seedUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const DAY = 24 * 60 * 60 * 1000;
const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];
const LEAGUES = [
  { name: 'Coed 7v7 Rec', sport: 'soccer' as const, locations: ['Redfish Flats Fields'] },
  { name: 'Sand 2s', sport: 'beachVolleyball' as const, locations: ['Redfish Flats Fields'] },
];

const main = (page: Page) => page.getByRole('main');
const newToken = () => randomBytes(32).toString('base64url');

async function seedOrganization(): Promise<Tenant> {
  return seedTenant({ name: 'E2E Accept', locations: LOCATIONS, leagues: LEAGUES });
}

async function seedInvite(
  tenant: Tenant,
  options: {
    email: string;
    role?: 'orgAdmin' | 'leagueOrganizer';
    leagueNames?: string[];
    tournamentNames?: string[];
    expiresAt?: number;
  },
): Promise<string> {
  const token = newToken();
  const role = options.role ?? 'leagueOrganizer';
  await convexRun('testing:addInvite', {
    organizationSlug: tenant.slug,
    email: options.email,
    role,
    leagueNames: role === 'orgAdmin' ? [] : (options.leagueNames ?? ['Coed 7v7 Rec']),
    ...(options.tournamentNames && { tournamentNames: options.tournamentNames }),
    expiresAt: options.expiresAt ?? Date.now() + 12 * DAY,
    token,
  });
  return token;
}

/**
 * The websocket carries the token as a Convex argument, which is not a URL, so it is not recorded.
 * Playwright reports a request URL with its fragment, which no request carries, so a request is
 * judged without it; a `Referer` and every later address-bar URL in full.
 */
function watchUrls(page: Page) {
  const requests: string[] = [];
  const navigations: string[] = [];
  page.on('request', (request) => {
    requests.push(request.url().split('#')[0] ?? '');
    const referer = request.headers()['referer'];
    if (referer) requests.push(referer);
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });
  const sent: string[] = [];
  page.on('websocket', (socket) =>
    socket.on('framesent', (frame) => sent.push(String(frame.payload))),
  );
  return {
    requests,
    navigations,
    sent,
    expectNone(token: string) {
      expect(requests.filter((url) => url.includes(token))).toEqual([]);
      // Skips the navigation to the link itself, which holds the fragment.
      expect(navigations.slice(1).filter((url) => url.includes(token))).toEqual([]);
    },
  };
}

const storedToken = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('omni.invite-token'));

async function signInWith(page: Page, user: TestUser) {
  const tokens = tokensSettled(page);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await tokens;
}

async function openLink(page: Page, token: string) {
  const response = await page.goto(`/invites/accept#${token}`);
  await expect(page).toHaveURL(`${baseURL}/invites/accept`);
  return response;
}

test.describe('Accept invite: a visitor with no account', () => {
  test('signs up with the invited email, accepts, and holds the league organizer role for its league only; the token reaches no URL', async ({
    page,
  }, testInfo) => {
    const tenant = await seedOrganization();
    const user = newUser('Invitee');
    const token = await seedInvite(tenant, { email: user.email });
    const urls = watchUrls(page);

    const response = await openLink(page, token);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    expect(await storedToken(page)).toBe(token);

    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(`Join ${tenant.name}`);
    await expect(page).toHaveTitle('Staff invite | Omni League');
    await expect(main(page).locator('dl')).toContainText('League organizer');
    await expect(main(page).locator('dl')).toContainText('Coed 7v7 Rec');
    await expect(main(page).locator('dl')).not.toContainText(user.email);
    await screenshot(page, testInfo, '70-signed-out');
    await expectAccessible(page);

    await expect(page.locator('header a[href^="/sign-in"]')).toHaveAttribute(
      'href',
      '/sign-in?returnTo=%2Finvites%2Faccept',
    );

    await main(page).getByRole('link', { name: 'Create an account' }).click();
    await expect(page).toHaveURL(`${baseURL}/sign-up?returnTo=%2Finvites%2Faccept`);
    const tokens = tokensSettled(page);
    await page.locator('#name').fill(user.name);
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
    await page.getByRole('button', { name: /Create account/ }).click();
    await finishSignUp(page, user);
    await expect(page).toHaveURL(`${baseURL}/invites/accept`, { timeout: 20_000 });
    await tokens;

    const accept = main(page).getByRole('button', { name: 'Accept invite' });
    await expect(accept).toBeVisible();
    await expect(main(page)).toContainText(`Signed in as ${user.name}.`);
    await screenshot(page, testInfo, '70-ready');
    await expectAccessible(page);

    await accept.click();
    const heading = main(page).getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(`You’re on the staff of ${tenant.name}`);
    await expect(heading).toBeFocused();
    await expect(main(page)).toContainText('You’re a league organizer for Coed 7v7 Rec.');
    expect(await storedToken(page)).toBeNull();
    await expect(page).toHaveTitle('Invite accepted | Omni League');
    await screenshot(page, testInfo, '70-accepted');
    await expectAccessible(page);

    const open = main(page).getByRole('link', { name: 'Open Coed 7v7 Rec' });
    await expect(open).toHaveAttribute(
      'href',
      `/app/organizations/${tenant.slug}/leagues/coed-7v7-rec`,
    );
    await open.click();
    await expect(page).toHaveURL(
      `${baseURL}/app/organizations/${tenant.slug}/leagues/coed-7v7-rec`,
    );
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Coed 7v7 Rec');
    await page.goto(`/app/organizations/${tenant.slug}`);
    await expect(main(page)).toContainText('You can’t manage this organization');

    urls.expectNone(token);
    expect(page.url()).not.toContain(token);
  });
});

test.describe('Accept invite: a different account', () => {
  test.use({ expectedConvexErrors: ['invites:accept'] });

  test('a different email is refused; "Sign in with a different account" signs out and keeps the token out of every URL; the invited address then accepts', async ({
    page,
  }, testInfo) => {
    const tenant = await seedOrganization();
    const wrong = newUser('Wrong');
    const invited = await seedUser(newUser('Invited'));
    await signUp(page, wrong);
    const token = await seedInvite(tenant, { email: invited.email });
    const urls = watchUrls(page);

    await openLink(page, token);
    const accept = main(page).getByRole('button', { name: 'Accept invite' });
    await expect(accept).toBeVisible();
    await accept.click();

    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('This invite was sent to a different email address.');
    await expect(alert).toContainText('Sign in with that address to accept it.');
    await expect(alert).toBeFocused();
    await screenshot(page, testInfo, '70-different-email');
    await expectAccessible(page);
    await page.goto('/app');
    await expect(main(page)).not.toContainText(tenant.name);
    await page.goBack();
    await expect(page).toHaveURL(`${baseURL}/invites/accept`);
    await expect(main(page).getByRole('button', { name: 'Accept invite' })).toBeVisible();
    await main(page).getByRole('button', { name: 'Accept invite' }).click();
    await expect(alert).toBeFocused();

    await main(page).getByRole('button', { name: 'Sign in with a different account' }).click();
    await expect(page).toHaveURL(`${baseURL}/sign-in?returnTo=%2Finvites%2Faccept`);
    expect(await storedToken(page)).toBe(token);
    await expect.poll(async () => (await accountByEmail(wrong.email))?.sessions).toBe(0);

    await signInWith(page, invited);
    await expect(page).toHaveURL(`${baseURL}/invites/accept`);
    await main(page).getByRole('button', { name: 'Accept invite' }).click();
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(
      `You’re on the staff of ${tenant.name}`,
    );
    expect(await storedToken(page)).toBeNull();
    urls.expectNone(token);
  });
});
