import type { Browser, Locator, Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { expectAccessible, tabKey } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import type { ConsoleGuard } from './support/console-guard';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { seedBatch } from './support/seed-batch';
import { verificationLink } from './support/session';
import { dateFromToday, newTenant, seedTenant } from './support/tenant';
import { accountByEmail, newUser, seedUser, type TestUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';

test.skip(
  remoteBaseUrl !== undefined,
  'E2E_BASE_URL is set: deployed previews have sending off and no outbox to read',
);

const ACCOUNT_PATH = '/app/account';
const VERIFY_PATH = '/api/auth/verify-email';
const SIGN_IN_PATH = '/api/auth/sign-in/email';
const TOKEN_KEY = 'omni.verify-email-token';
const DAY = 24 * 60 * 60 * 1000;

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const checkEmailHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Check your email' });
const verifyButton = (page: Page) => page.getByRole('button', { name: 'Verify and sign in' });
const panel = (page: Page) => page.getByRole('region', { name: 'Your details' });
const passwordError = (page: Page) => page.locator('#password-error');

async function fillSignUp(page: Page, user: TestUser, returnTo = ACCOUNT_PATH): Promise<void> {
  await page.goto(`/sign-up?returnTo=${encodeURIComponent(returnTo)}`);
  await submitSignUp(page, user);
}

async function submitSignUp(page: Page, user: TestUser): Promise<void> {
  await page.locator('#name').fill(user.name);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
  await page.getByRole('button', { name: /Create account/ }).click();
  await expect(checkEmailHeading(page)).toBeVisible({ timeout: 20_000 });
}

async function guardedPage(
  browser: Browser,
  guard: ConsoleGuard,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  guard.attach(page);
  return { page, close: () => context.close() };
}

function verifyRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === VERIFY_PATH) seen.push(request.url());
  });
  return seen;
}

async function openLink(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL((url) => url.pathname === '/verify-email' && url.hash === '');
}

async function enterPassword(page: Page, password: string): Promise<void> {
  await page.locator('#password').fill(password);
  await verifyButton(page).click();
}

async function signIn(page: Page, user: TestUser, returnTo = ACCOUNT_PATH): Promise<void> {
  const tokens = tokensSettled(page);
  await page.goto(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page).toHaveURL(`${baseURL}${returnTo}`);
  await tokens;
}

const isVerified = async (user: TestUser) => (await accountByEmail(user.email))?.emailVerified;

async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let press = 0; press < 40; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(tabKey(page));
  }
  await expect(target).toBeFocused();
}

test.describe('verify email by link', () => {
  test.use({ expectedFailedRequests: [{ status: 401, path: SIGN_IN_PATH }] });

  test('the link opened in another browser verifies only after the right password, then lands on returnTo', async ({
    page,
    browser,
    consoleGuard,
  }, testInfo) => {
    const user = newUser('Verify');
    await fillSignUp(page, user);
    await expect(checkEmailHeading(page)).toBeFocused();
    await expect(main(page)).toContainText(
      `We sent a link to ${user.email}. Open it within 1 hour and enter your password to finish creating your account.`,
    );
    await screenshot(page, testInfo, '218-check-your-email');
    await expectAccessible(page);

    const link = await verificationLink(user.email);
    const token = new URL(link).hash.slice(1);
    expect(new URL(link).searchParams.get('returnTo')).toBe(ACCOUNT_PATH);

    const other = await guardedPage(browser, consoleGuard);
    const requests: string[] = [];
    other.page.on('request', (request) => {
      requests.push(request.url());
      const referer = request.headers()['referer'];
      if (referer) requests.push(referer);
    });
    const verifies = verifyRequests(other.page);
    const response = await other.page.goto(link);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    await expect(heading(other.page)).toHaveText('Finish verifying your email');
    expect(other.page.url()).not.toContain(token);
    expect(new URL(other.page.url()).searchParams.get('returnTo')).toBe(ACCOUNT_PATH);
    await expect(other.page.locator('#email')).toHaveValue(user.email);
    await expect(other.page.locator('#email')).toHaveAttribute('readonly', '');
    expect(verifies).toEqual([]);
    await screenshot(other.page, testInfo, '218-verify-form');
    await expectAccessible(other.page);

    await enterPassword(other.page, `${user.password}-wrong`);
    await expect(passwordError(other.page)).toHaveText("That password doesn't match this account.");
    await expect(other.page.locator('#password')).toBeFocused();
    await expect(other.page.locator('#password')).toHaveValue(`${user.password}-wrong`);
    expect(verifies).toEqual([]);
    expect(await isVerified(user)).toBe(false);
    await expectAccessible(other.page);

    const tokens = tokensSettled(other.page);
    await enterPassword(other.page, user.password);
    await expect(other.page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
    await expect(panel(other.page)).toContainText(user.name);
    await tokens;
    expect(verifies).toHaveLength(1);
    const verifyUrl = verifies[0] ?? '';
    expect(new URL(verifyUrl).searchParams.has('callbackURL')).toBe(false);
    expect(await isVerified(user)).toBe(true);
    expect(await other.page.evaluate((key) => sessionStorage.getItem(key), TOKEN_KEY)).toBeNull();
    expect(requests.filter((url) => (url.split('#')[0] ?? '').includes(token))).toEqual([
      verifyUrl,
    ]);

    await other.page.goBack();
    await expect(other.page).not.toHaveURL(/\/verify-email/);
    await other.close();

    const again = await guardedPage(browser, consoleGuard);
    const verifiesAgain = verifyRequests(again.page);
    await openLink(again.page, link);
    await enterPassword(again.page, user.password);
    await expect(again.page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
    await expect(panel(again.page)).toContainText(user.name);
    expect(verifiesAgain).toEqual([]);
    await again.close();
  });

  test('a duplicate sign-up from another browser cannot verify the first account with its own password', async ({
    page,
    browser,
    consoleGuard,
  }) => {
    const first = newUser('First');
    await fillSignUp(page, first);
    const link = await verificationLink(first.email);

    const squatter = await guardedPage(browser, consoleGuard);
    const duplicate = { ...newUser('Second'), email: first.email };
    await fillSignUp(squatter.page, duplicate);
    expect(
      await convexRun('testing:readOutbox', {
        to: first.email.toLowerCase(),
        kind: 'verify-email',
      }),
    ).toHaveLength(1);

    const verifies = verifyRequests(squatter.page);
    await openLink(squatter.page, link);
    await enterPassword(squatter.page, duplicate.password);
    await expect(passwordError(squatter.page)).toHaveText(
      "That password doesn't match this account.",
    );
    expect(verifies).toEqual([]);
    expect(await isVerified(first)).toBe(false);
    await squatter.close();
  });
});

test('a browser signed in to another account keeps that session until the password is accepted', async ({
  page,
  browser,
  consoleGuard,
}) => {
  const signedIn = await seedUser(newUser('Signed'));
  await signIn(page, signedIn);

  const owner = await guardedPage(browser, consoleGuard);
  const user = newUser('Owner');
  await fillSignUp(owner.page, user);
  const link = await verificationLink(user.email);
  await owner.close();

  await openLink(page, link);
  await expect(page.getByTestId('other-account')).toHaveText(
    `You're signed in as ${signedIn.email}. Continuing signs you in as ${user.email} instead.`,
  );
  await expectAccessible(page);
  await page.goto(ACCOUNT_PATH);
  await expect(panel(page)).toContainText(signedIn.name);
  expect(await isVerified(user)).toBe(false);
});

test.describe('verify email: link outcomes', () => {
  test.use({ expectedFailedRequests: [{ status: 401, path: VERIFY_PATH }] });

  test('a link the server answers as expired offers Send a new link, which sends one', async ({
    page,
  }, testInfo) => {
    const user = newUser('Expired');
    await fillSignUp(page, user);
    const link = await verificationLink(user.email);
    await page.route(
      (url) => url.pathname === VERIFY_PATH,
      (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': new URL(baseURL).origin },
          body: JSON.stringify({ code: 'TOKEN_EXPIRED', message: 'token expired' }),
        }),
    );
    await openLink(page, link);
    await enterPassword(page, user.password);
    await expect(heading(page)).toHaveText('This link has expired');
    await expect(main(page)).toContainText('Links work for 1 hour.');
    await expect(page.locator('#password')).toHaveCount(0);
    await screenshot(page, testInfo, '218-verify-expired');
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Send a new link' }).click();
    await expect(main(page)).toContainText(`We sent another link to ${user.email}.`);
    await expect
      .poll(async () =>
        convexRun('testing:readOutbox', { to: user.email.toLowerCase(), kind: 'verify-email' }),
      )
      .toHaveLength(2);
    expect(await isVerified(user)).toBe(false);
  });
});

test.describe('verify email: failures on the password form', () => {
  test.use({ expectedFailedRequests: [{ status: 500, path: SIGN_IN_PATH }] });

  test('offline, an unexpected failure, and a failed second sign-in each say so', async ({
    page,
    context,
  }, testInfo) => {
    // While offline the Convex socket closes at once, so Chromium logs no connection error for it.
    let offline = false;
    await context.routeWebSocket(/\/api\/[^/]+\/sync$/, (ws) => {
      if (offline) void ws.close();
      else ws.connectToServer();
    });
    const user = newUser('Failures');
    await fillSignUp(page, user);
    await openLink(page, await verificationLink(user.email));
    await page.locator('#password').fill(user.password);
    const verifies = verifyRequests(page);

    offline = true;
    await context.setOffline(true);
    await expect(verifyButton(page)).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the
    // press regardless.
    await verifyButton(page).click({ force: true });
    const offlineAlert = page.locator('app-invite-offline-alert [role="alert"]');
    await expect(offlineAlert).toContainText('Connect and try again.');
    await expect(offlineAlert).toBeFocused();
    await expect(page.locator('#password')).toHaveValue(user.password);
    await screenshot(page, testInfo, '218-verify-offline');
    await expectAccessible(page);
    offline = false;
    await context.setOffline(false);
    await expect(verifyButton(page)).not.toHaveAttribute('aria-disabled', /.*/, {
      timeout: 20_000,
    });

    const unverifiedSignIn = 2;
    let signIns = 0;
    await page.route(
      (url) => url.pathname === SIGN_IN_PATH,
      async (route) => {
        signIns += 1;
        if (signIns === unverifiedSignIn) {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': new URL(baseURL).origin },
          body: JSON.stringify({ code: 'INTERNAL_SERVER_ERROR', message: 'failed' }),
        });
      },
    );
    await page.getByRole('button', { name: 'Try again' }).click();
    const alert = page.locator('#form-error');
    await expect(alert).toHaveText('Something went wrong. Try again.');
    await expect(alert).toBeFocused();
    expect(verifies).toEqual([]);
    await screenshot(page, testInfo, '218-verify-unexpected');
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(heading(page)).toHaveText('Your email is verified');
    await expect(heading(page)).toBeFocused();
    await expect(main(page)).toContainText('Sign in to continue.');
    expect(verifies).toHaveLength(1);
    expect(await isVerified(user)).toBe(true);
    await screenshot(page, testInfo, '218-verify-signed-out');
    await expectAccessible(page);
  });
});

test('a link with no usable token says it cannot be used, with sign-up and sign-in links', async ({
  page,
}, testInfo) => {
  await page.goto('/verify-email#not-a-token');
  await expect(page).toHaveURL(`${baseURL}/verify-email`);
  await expect(heading(page)).toHaveText("This link can't be used");
  await expect(main(page).getByRole('link', { name: 'Sign up', exact: true })).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await screenshot(page, testInfo, '218-verify-invalid');
  await expectAccessible(page);
});

test.describe('sign-in before verifying', () => {
  test.use({ expectedFailedRequests: [{ status: 403, path: SIGN_IN_PATH }] });

  test('shows the Verify your email alert with Resend email, keeps both fields, and takes focus', async ({
    page,
  }, testInfo) => {
    const user = newUser('Unverified');
    await fillSignUp(page, user);
    await page.goto(`/sign-in?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('button', { name: /^Sign in/ }).click();
    const alert = page.locator('#form-error');
    await expect(alert).toContainText('Verify your email to sign in');
    await expect(alert).toContainText(`We sent a link to ${user.email} when you signed up.`);
    await expect(alert).toBeFocused();
    await expect(page.getByRole('button', { name: 'Resend email' })).toBeVisible();
    await expect(page.locator('#email')).toHaveValue(user.email);
    await expect(page.locator('#password')).toHaveValue(user.password);
    await screenshot(page, testInfo, '218-sign-in-unverified');
    await expectAccessible(page);
  });
});

test('keyboard only: sign up, open the link, enter the password, and land on returnTo', async ({
  page,
}) => {
  const user = newUser('Keys');
  await page.goto(`/sign-up?returnTo=${encodeURIComponent(ACCOUNT_PATH)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  for (const [id, value] of [
    ['name', user.name],
    ['email', user.email],
    ['password', user.password],
  ] as const) {
    await tabTo(page, page.locator(`#${id}`));
    await page.keyboard.type(value);
  }
  await tabTo(page, page.getByRole('checkbox', { name: 'I am 18 or older' }));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: /Create account/ }));
  await page.keyboard.press('Enter');
  await expect(checkEmailHeading(page)).toBeFocused({ timeout: 20_000 });

  await page.goto(await verificationLink(user.email));
  await expect(heading(page)).toHaveText('Finish verifying your email');
  await tabTo(page, page.locator('#password'));
  await page.keyboard.type(user.password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${baseURL}${ACCOUNT_PATH}`, { timeout: 20_000 });
  await expect(panel(page)).toContainText(user.name);
});

const newInviteToken = () => randomBytes(32).toString('base64url');

interface Invite {
  path: '/invites/accept' | '/teams/join';
  token: string;
  accepted: string;
}

async function staffInvite(email: string): Promise<Invite> {
  const location = { name: 'Verify Fields', address: '1 Verify Rd, Rockport, TX 78382' };
  const tenant = await seedTenant({
    name: 'E2E Verify Staff',
    locations: [location],
    leagues: [{ name: 'Coed 7v7 Rec', sport: 'soccer', locations: [location.name] }],
  });
  const token = newInviteToken();
  await convexRun('testing:addInvite', {
    organizationSlug: tenant.slug,
    email,
    role: 'leagueOrganizer',
    leagueNames: ['Coed 7v7 Rec'],
    expiresAt: Date.now() + 12 * DAY,
    token,
  });
  return { path: '/invites/accept', token, accepted: `You’re on the staff of ${tenant.name}` };
}

async function teamInvite(email: string): Promise<Invite> {
  const captain = await seedUser(newUser('Captain'));
  const { args } = newTenant({
    name: 'E2E Verify Team',
    locations: [{ name: 'Verify Beach', address: '2 Verify Rd, Corpus Christi, TX 78412' }],
    leagues: [
      {
        name: 'Verify Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Verify Beach'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  const { teamIds } = await seedBatch({
    tenant: args,
    seasons: [
      {
        leagueSlug: 'verify-coed-4s',
        name: 'Summer Open',
        slug: 'summer-open',
        startDate: dateFromToday(40),
        endDate: dateFromToday(100),
        registrationDeadline: dateFromToday(20),
      },
    ],
    teams: [
      {
        leagueSlug: 'verify-coed-4s',
        seasonSlug: 'summer-open',
        name: 'Sand Sharks',
        captainEmail: captain.email,
      },
    ],
  });
  const token = newInviteToken();
  await convexRun('testing:addTeamInvite', {
    teamId: teamIds[0],
    email,
    expiresAt: Date.now() + 12 * DAY,
    token,
  });
  return { path: '/teams/join', token, accepted: 'You’re on Sand Sharks' };
}

async function signUpFromInvite(page: Page, invite: Invite, user: TestUser): Promise<void> {
  await page.goto(`${invite.path}#${invite.token}`);
  await expect(page).toHaveURL(`${baseURL}${invite.path}`);
  await main(page).getByRole('link', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(`${baseURL}/sign-up?returnTo=${encodeURIComponent(invite.path)}`);
  await submitSignUp(page, user);
}

async function expectInviteElsewhere(page: Page): Promise<void> {
  await expect(heading(page)).toHaveText('Email verified');
  await expect(main(page)).toContainText(
    'To accept your invite, go back to the tab where you signed up, or open your invite link again.',
  );
  await expect(main(page).getByRole('link', { name: 'Go to your home page' })).toHaveAttribute(
    'href',
    '/app',
  );
}

async function acceptInvite(page: Page, invite: Invite): Promise<void> {
  await main(page).getByRole('button', { name: 'Accept invite' }).click();
  await expect(heading(page)).toHaveText(invite.accepted);
}

const checkEmailSignIn = (page: Page) =>
  page.locator('app-check-your-email').getByRole('link', { name: 'Sign in', exact: true });

for (const [kind, makeInvite] of [
  ['a staff invite', staffInvite],
  ['a team invite', teamInvite],
] as const) {
  test.describe(`verify email with ${kind}`, () => {
    test('verified in another tab, Sign in in the sign-up tab signs in there and accepts', async ({
      page,
      context,
    }) => {
      const user = newUser('Invitee');
      const invite = await makeInvite(user.email);
      await signUpFromInvite(page, invite, user);

      const verifyTab = await context.newPage();
      await openLink(verifyTab, await verificationLink(user.email));
      await enterPassword(verifyTab, user.password);
      await expectInviteElsewhere(verifyTab);
      await expectAccessible(verifyTab);
      await verifyTab.close();

      const tokens = tokensSettled(page);
      await checkEmailSignIn(page).click();
      await expect(page).toHaveURL(`${baseURL}${invite.path}`, { timeout: 20_000 });
      await tokens;
      await acceptInvite(page, invite);
    });

    test(
      'verified in another browser, Sign in in the sign-up tab fills the email and accepts after signing in',
      VIEWPORT_AGNOSTIC,
      async ({ page, browser, consoleGuard }) => {
        const user = newUser('Invitee');
        const invite = await makeInvite(user.email);
        await signUpFromInvite(page, invite, user);

        const other = await guardedPage(browser, consoleGuard);
        await openLink(other.page, await verificationLink(user.email));
        await enterPassword(other.page, user.password);
        await expectInviteElsewhere(other.page);
        await other.close();

        await checkEmailSignIn(page).click();
        await expect(page).toHaveURL(
          `${baseURL}/sign-in?returnTo=${encodeURIComponent(invite.path)}`,
        );
        await expect(page.locator('#email')).toHaveValue(user.email);
        const tokens = tokensSettled(page);
        await page.locator('#password').fill(user.password);
        await page.getByRole('button', { name: /^Sign in/ }).click();
        await expect(page).toHaveURL(`${baseURL}${invite.path}`, { timeout: 20_000 });
        await tokens;
        await acceptInvite(page, invite);
      },
    );
  });
}
