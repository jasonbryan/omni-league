// Tests sign a user up and seed an organization, so they need the local Convex backend.
import type { Locator, Page } from '@playwright/test';
import { TOKEN_PATH } from './support/auth-tokens';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { DESKTOP } from './support/screen-size';
import { signUp } from './support/session';
import { screenshot } from './support/screenshot';
import { seedTenant } from './support/tenant';
import { newUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];
const LEAGUES = [
  { name: 'Coed 7v7 Rec', sport: 'soccer' as const, locations: ['Redfish Flats Fields'] },
  {
    name: 'Draft Softball',
    sport: 'softball' as const,
    locations: ['Redfish Flats Fields'],
    status: 'draft' as const,
  },
];
const ASSIGNED = 'coed-7v7-rec';

type Role = 'orgAdmin' | 'leagueOrganizer';

async function member(page: Page, role: Role) {
  const user = newUser(role === 'orgAdmin' ? 'Admin' : 'Organizer');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Shell', locations: LOCATIONS, leagues: LEAGUES });
  if (role === 'orgAdmin') {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  } else {
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: user.email,
      leagueSlugs: [ASSIGNED],
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const accountLink = (page: Page, user: TestUser) =>
  page.getByRole('link', { name: new RegExp(`^Account settings: ${user.name}`) });
const menuButton = (page: Page) => page.getByRole('button', { name: 'Open navigation' });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Navigation' });

async function isAfterInDocument(earlier: Locator, later: Locator): Promise<boolean> {
  const handle = await later.elementHandle();
  return earlier.evaluate(
    (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
    handle,
  );
}

async function tap(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box) throw new Error('control has no box');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

test.describe('the app shell', () => {
  test.describe('from 1024px', DESKTOP, () => {
    test('an org admin on Overview has no top bar, the admin sidebar in order, and the account at its foot', async ({
      page,
    }, testInfo) => {
      const { user, tenant, base } = await member(page, 'orgAdmin');
      await page.goto(base);
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

      await expect(page.locator('header')).toBeHidden();
      await expect(page.getByRole('banner')).toHaveCount(0);

      const nav = page.getByRole('navigation', { name: `${tenant.name} admin` });
      await expect(nav.getByRole('link')).toHaveText([
        /Switch organization/,
        'Overview',
        /^Leagues\s*2$/,
        'Tournaments',
        'Camps',
        'Training',
        /^Locations\s*2$/,
        /^Staff\s*1$/,
        'Details',
        'Payments',
        'View public page',
      ]);
      const [head, overview, , , , , , , , , publicPage] = await nav.getByRole('link').all();
      await expect(head).toHaveAttribute('href', '/app');
      await expect(head).toContainText(tenant.name);
      await expect(overview).toHaveAttribute('aria-current', 'page');
      await expect(publicPage).toHaveAttribute('href', tenant.path);
      await expect(nav.locator('[aria-current]')).toHaveCount(1);

      const row = accountLink(page, user);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('href', '/app/account');
      await expect(row).toContainText(user.name);
      await expect(row).toContainText(user.email);
      expect(await isAfterInDocument(nav, row)).toBe(true);
      await screenshot(page, testInfo, 'app-shell-admin');
    });

    test('a league organizer sees their own sidebar and none of the admin area', async ({
      page,
    }, testInfo) => {
      const { user, tenant, base } = await member(page, 'leagueOrganizer');
      await page.goto(`${base}/leagues/${ASSIGNED}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Coed 7v7 Rec' })).toBeVisible();
      await expect(page.locator('header')).toBeHidden();

      const nav = page.getByRole('navigation', { name: `${tenant.name} leagues` });
      const head = nav.getByRole('link').first();
      await expect(head).toHaveAttribute('href', '/app');
      await expect(head).toContainText(tenant.name);
      await expect(head).toContainText('League organizer');
      await expect(nav.getByRole('list', { name: 'Your leagues' }).getByRole('link')).toHaveText([
        'Coed 7v7 Rec',
      ]);
      await expect(nav.getByRole('link', { name: 'Public page' })).toHaveAttribute(
        'href',
        tenant.path,
      );
      for (const absent of ['Overview', 'Leagues', 'Locations', 'Staff', 'Details']) {
        await expect(nav.getByRole('link', { name: absent, exact: true })).toHaveCount(0);
      }
      await expect(nav.getByRole('link', { name: 'View public page' })).toHaveCount(0);
      await expect(
        nav.getByRole('link', { name: /^(Leagues|Locations|Staff)\s*\d+$/ }),
      ).toHaveCount(0);

      const row = accountLink(page, user);
      await expect(row).toBeVisible();
      await expect(row).toContainText(user.email);
      await screenshot(page, testInfo, 'app-shell-organizer');
    });
  });

  test.describe('below 1024px', () => {
    test('the sheet focuses Close, holds the page behind, and gives focus back to the menu button on Escape and on Close', async ({
      page,
    }) => {
      const { user, tenant, base } = await member(page, 'orgAdmin');
      await page.goto(base);
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

      await tap(page, menuButton(page));
      const close = dialogOf(page).getByRole('button', { name: 'Close navigation' });
      await expect(close).toBeFocused();
      await expect(page.getByRole('main')).toHaveCount(0);
      const nav = dialogOf(page).getByRole('navigation', { name: `${tenant.name} admin` });
      await expect(nav).toBeVisible();
      await expect(accountLink(page, user)).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(dialogOf(page)).toHaveCount(0);
      await expect(menuButton(page)).toBeFocused();

      await tap(page, menuButton(page));
      await expect(close).toBeFocused();
      await tap(page, close);
      await expect(dialogOf(page)).toHaveCount(0);
      await expect(menuButton(page)).toBeFocused();
    });
  });

  test.describe('on a shared device', () => {
    test.describe('Sign out while the session check is still out', () => {
      const SESSION_PATH = '/api/auth/get-session';
      const SIGN_OUT_PATH = '/api/auth/sign-out';
      const PAGE_READS_ANSWER_MS = 100;
      const LATE_FLIP_MS = 1_500;

      type ReleasePoint = 'once sent' | 'while held' | 'after answered';

      const isPath = (path: string) => (url: URL) => url.pathname === path;

      async function keptSessionWithHeldCheck(
        page: Page,
        options: { signOutStatus: 200 | 500; holdSignOut: boolean; laterCheckStatus?: 503 },
      ) {
        const heldUntilOpened = () => {
          let release!: () => void;
          const opened = new Promise<void>((resolve) => (release = resolve));
          return { release, opened };
        };
        const check = heldUntilOpened();
        const signOut = heldUntilOpened();
        const checkFetched = heldUntilOpened();
        const signOutReached = heldUntilOpened();
        const signOutAnswered = heldUntilOpened();

        let checks = 0;
        await page.route(isPath(SESSION_PATH), async (route) => {
          checks += 1;
          if (checks > 1) {
            if (options.laterCheckStatus === undefined) {
              await route.continue();
              return;
            }
            await route.fulfill({
              response: await route.fetch(),
              status: options.laterCheckStatus,
              body: '',
            });
            return;
          }
          const answer = await route.fetch();
          checkFetched.release();
          await check.opened;
          await route.fulfill({ response: answer });
        });
        await page.route(isPath(SIGN_OUT_PATH), async (route) => {
          signOutReached.release();
          if (options.holdSignOut) await signOut.opened;
          if (options.signOutStatus === 200) {
            await route.continue();
          } else {
            await route.fulfill({
              status: 500,
              headers: {
                'access-control-allow-origin': new URL(baseURL).origin,
                'access-control-allow-credentials': 'true',
                'content-type': 'application/json',
              },
              body: '{"message":"boom"}',
            });
          }
          signOutAnswered.release();
        });

        await page.goto('/app/account');
        await checkFetched.opened;
        return {
          releaseCheck: check.release,
          releaseSignOut: signOut.release,
          signOutReached: signOutReached.opened,
          signOutAnswered: signOutAnswered.opened,
        };
      }

      async function expectSignedOutForGood(page: Page, tokenRequestsAfterSignOut: string[]) {
        await expect(page).toHaveURL(`${baseURL}/`);
        await page.waitForTimeout(LATE_FLIP_MS);
        expect(tokenRequestsAfterSignOut).toEqual([]);
        await expect(page.locator('header a[href^="/sign-in"]')).toBeVisible();
      }

      function tokenRequestsAfterSignOut(page: Page): string[] {
        const sent: string[] = [];
        let signOutSent = false;
        page.on('request', (request) => {
          const { pathname } = new URL(request.url());
          if (pathname === SIGN_OUT_PATH) signOutSent = true;
          else if (pathname === TOKEN_PATH && signOutSent) sent.push(request.url());
        });
        return sent;
      }

      async function signOutReleasing(
        page: Page,
        point: ReleasePoint,
        held: Awaited<ReturnType<typeof keptSessionWithHeldCheck>>,
      ) {
        await page.getByRole('button', { name: 'Sign out' }).click();
        await held.signOutReached;
        if (point === 'once sent') {
          held.releaseCheck();
        } else if (point === 'while held') {
          held.releaseCheck();
          await page.waitForTimeout(PAGE_READS_ANSWER_MS);
          held.releaseSignOut();
        } else {
          await held.signOutAnswered;
          held.releaseCheck();
        }
      }

      test('a check answered once /sign-out is sent leaves the user signed out with no token request', async ({
        page,
      }) => {
        await signUp(page, newUser('Once'));
        const tokens = tokenRequestsAfterSignOut(page);
        const held = await keptSessionWithHeldCheck(page, {
          signOutStatus: 200,
          holdSignOut: false,
        });
        await signOutReleasing(page, 'once sent', held);
        await expectSignedOutForGood(page, tokens);
      });
    });
  });
});

// Words, so that the page's own text wraps at 320px; only the bar truncates.
// A team name is taken once per season, and the 360px test already holds LONG_TEAM there.
// The seeded name gains a space and eight characters, which stays within the 100-character limit.
