// Tests sign a user up and seed an organization, so they need the local Convex backend.
import type { Locator, Page, Route } from '@playwright/test';
import { describeViolations, axeScan } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { overlayPanes } from './support/overlay';
import {
  overlayStyles,
  SHEET_OVERLAY_STYLES,
  stylesheetsHaveOverlayRules,
} from './support/overlay-styles';
import { signUp } from './support/session';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';
import { homeHeading } from './support/home';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

async function openAdminOverview(page: Page): Promise<void> {
  const user = newUser('Sheet');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Sheet' });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await page.goto(`/app/organizations/${tenant.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(menuButton(page)).toBeVisible();
}

async function makeTall(page: Page): Promise<void> {
  await page.locator('main').evaluate((main) => {
    const spacer = document.createElement('div');
    spacer.style.height = '2000px';
    main.append(spacer);
  });
}

async function activate(page: Page, control: Locator): Promise<void> {
  // Playwright's scrollIntoViewIfNeeded scrolls WebKit's page 67px under a sticky header that is already in view; the DOM call does not.
  // Unlike Playwright's, the DOM call does not wait for the sheet's slide-in, so a tap would miss.
  await control.evaluate(async (element) => {
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' &&
          animation.effect?.getComputedTiming().endTime !== Infinity,
      );
    await Promise.allSettled(running.map((animation) => animation.finished));
    element.scrollIntoView({ block: 'nearest' });
  });
  const box = await control.boundingBox();
  if (!box) throw new Error('control has no box');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Navigation' });
const menuButton = (page: Page) => page.getByRole('button', { name: 'Open navigation' });
const CHUNK = /\/chunk-[^/]+\.js$/;
const loadAlert = (page: Page) => page.locator('app-nav-load-alert [role="alert"]');

test.describe('the phone sheet on the admin area', () => {
  test.skip(({ isMobile }) => !isMobile, 'the phone sheet runs at phone widths only');

  test('no stylesheet holds an overlay rule until the sheet opens', async ({ page }) => {
    await openAdminOverview(page);
    expect(await stylesheetsHaveOverlayRules(page)).toBe(false);
    await activate(page, menuButton(page));
    await expect(dialogOf(page).locator('[data-slot="sheet-content"]')).toBeVisible();
    expect(await stylesheetsHaveOverlayRules(page)).toBe(true);
  });

  test('the open sheet container, pane, and backdrop keep their position, layer, and dimming', async ({
    page,
  }) => {
    await openAdminOverview(page);
    await activate(page, menuButton(page));
    await expect(dialogOf(page).locator('[data-slot="sheet-content"]')).toBeVisible();
    expect(await overlayStyles(page)).toEqual(SHEET_OVERLAY_STYLES);
  });

  test('320: the first press on the loaded page opens it in the overlay container, not the popover top layer, with no console warning', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openAdminOverview(page);
    await activate(page, menuButton(page));
    const sheet = dialogOf(page).locator('[data-slot="sheet-content"]');
    await expect(sheet).toBeVisible();
    expect(await overlayPanes(page)).toEqual([{ inContainer: true, inPopover: false }]);
    await expect(dialogOf(page).getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await sheet.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    const box = await sheet.boundingBox();
    expect(box?.x).toBe(0);
    expect(box?.height).toBe(await page.evaluate(() => window.innerHeight));
    expect(await page.locator('app-shell-sheet').count()).toBe(0);
  });

  test('a navigation away while it is open leaves no overlay or scroll block', async ({ page }) => {
    await openAdminOverview(page);
    await makeTall(page);
    await activate(page, menuButton(page));
    await expect(dialogOf(page).locator('[data-slot="sheet-content"]')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains('cdk-global-scrollblock')),
      )
      .toBe(true);

    await page.evaluate(() => {
      document.querySelector<HTMLAnchorElement>('nav a[href="/app"]')?.click();
    });
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(homeHeading(page)).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.locator('.cdk-overlay-backdrop')).toHaveCount(0);
    await expect(page.locator('.cdk-overlay-pane')).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains('cdk-global-scrollblock'),
      ),
    ).toBe(false);
    expect(await page.locator('app-shell-sheet, hlm-sheet').count()).toBe(0);
  });

  test('opens and closes while the offline note shows, with no console warning', async ({
    page,
    context,
  }) => {
    await openAdminOverview(page);
    const sheet = dialogOf(page).locator('[data-slot="sheet-content"]');
    const note = page.locator('header + [role="status"]').locator('[data-offline-note]');

    // The first press loads the sheet's chunk while online: setOffline blocks that request too.
    await activate(page, menuButton(page));
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);

    await context.setOffline(true);
    await expect(note).toBeVisible({ timeout: 2_000 });
    const noteBefore = await note.boundingBox();

    await activate(page, menuButton(page));
    await expect(sheet).toBeVisible();
    await expect(dialogOf(page).getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await sheet.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    expect((await sheet.boundingBox())?.width).toBe(288);
    await expect(note).toBeVisible();
    expect(await note.boundingBox()).toEqual(noteBefore);
    expect(await page.locator('app-shell-sheet').count()).toBe(0);
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeFocused();
    await expect(note).toBeVisible();
    await expect(page.locator('.cdk-overlay-backdrop')).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains('cdk-global-scrollblock'),
      ),
    ).toBe(false);

    await activate(page, menuButton(page));
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test('keeps Tab inside the open sheet, and closing it leaves the page scrolled where it was', async ({
    page,
  }) => {
    await openAdminOverview(page);
    // The counts and the two lists arrive from separate queries and shift the layout until all have loaded.
    await expect(page.locator('main [data-slot="overview-counts"] a')).toHaveCount(3);
    await expect(page.getByRole('status').filter({ hasText: /^Loading/ })).toHaveCount(0);
    await makeTall(page);
    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, 300));
        return page.evaluate(() => window.scrollY);
      })
      .toBe(300);
    const close = dialogOf(page).getByRole('button', { name: 'Close navigation' });
    const closers: [string, () => Promise<void>][] = [
      ['Escape', () => page.keyboard.press('Escape')],
      ['Close', () => activate(page, close)],
      ['the scrim', () => page.touchscreen.tap(340, 400)],
    ];
    for (const [how, closeSheet] of closers) {
      await activate(page, menuButton(page));
      await expect(close).toBeFocused();
      await closeSheet();
      await expect(dialogOf(page), how).toHaveCount(0);
      await expect(menuButton(page), how).toBeFocused();
      expect(await page.evaluate(() => window.scrollY), how).toBe(300);
    }

    await activate(page, menuButton(page));
    await expect(close).toBeFocused();
    const insideDialog = () =>
      page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    const stops = (await dialogOf(page).locator('a[href], button').count()) + 2;
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < stops; i++) {
        await page.keyboard.press(key);
        expect(await insideDialog(), `${key} #${i + 1}`).toBe(true);
      }
    }
  });

  test('closing it with Escape or Close on a tab reached from a sheet link returns focus to Open navigation', async ({
    page,
  }) => {
    await openAdminOverview(page);
    await activate(page, menuButton(page));
    await activate(page, dialogOf(page).getByRole('link', { name: 'Locations' }));
    await expect(page).toHaveURL(/\/locations$/);
    await expect(
      page.getByRole('main').getByRole('heading', { level: 1, name: 'Locations' }),
    ).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(0);

    const close = dialogOf(page).getByRole('button', { name: 'Close navigation' });
    const closers: [string, () => Promise<void>][] = [
      ['Escape', () => page.keyboard.press('Escape')],
      ['Close', () => activate(page, close)],
    ];
    for (const [how, closeSheet] of closers) {
      await activate(page, menuButton(page));
      await expect(close, how).toBeFocused();
      await closeSheet();
      await expect(dialogOf(page), how).toHaveCount(0);
      await expect(menuButton(page), how).toBeFocused();
    }
  });

  test('loading another page while the sheet chunk loads leaves no error', async ({ page }) => {
    await openAdminOverview(page);
    const held: Route[] = [];
    let holding = true;
    await page.route(CHUNK, async (route) => {
      if (holding) held.push(route);
      else await route.fallback();
    });

    await activate(page, menuButton(page));
    await expect.poll(() => held.length).toBeGreaterThan(0);
    holding = false;
    await page.goto('/app/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();

    await Promise.allSettled(held.map((route) => route.fallback()));
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test.describe('when the sheet chunk fails to load', () => {
    // Chromium logs the aborted chunk as a failed resource; WebKit logs nothing for it.
    test.use({
      expectedFailedRequests: async ({ browserName }, use) => {
        await use(
          browserName === 'chromium' ? [{ status: 'net::ERR_FAILED', path: /\/chunk-/ }] : [],
        );
      },
    });

    test('the tap shows the alert with focus and opens no dialog, and Try again opens the sheet once the code loads', async ({
      page,
    }, testInfo) => {
      await openAdminOverview(page);
      const aborted: string[] = [];
      await page.route(CHUNK, async (route) => {
        aborted.push(route.request().url());
        await route.abort();
      });
      const failed = page.waitForEvent('requestfailed', (request) => CHUNK.test(request.url()));

      await activate(page, menuButton(page));
      await failed;
      const alert = loadAlert(page);
      await expect(alert).toBeVisible();
      await expect(alert).toBeFocused();
      await expect(alert).toContainText("Navigation couldn't load.");
      await expect(dialogOf(page)).toHaveCount(0);
      await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');

      for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(alert).toBeVisible();
        expect(describeViolations((await axeScan(page)).violations), `axe at ${width}px`).toEqual(
          [],
        );
        for (const name of ['Try again', 'Reload']) {
          const box = await alert.getByRole('button', { name }).boundingBox();
          expect(box?.height, `${name} height at ${width}px`).toBeGreaterThanOrEqual(44);
        }
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        'no horizontal scroll at 320px',
      ).toBe(true);
      const path = testInfo.outputPath('nav-load-alert-320.png');
      await page.screenshot({ path });
      await testInfo.attach('nav-load-alert-320.png', { path, contentType: 'image/png' });

      await page.unroute(CHUNK);
      const requestedAgain = page.waitForRequest((request) => aborted.includes(request.url()));
      await activate(page, alert.getByRole('button', { name: 'Try again' }));
      await requestedAgain;
      await expect(dialogOf(page).locator('nav a').first()).toBeVisible();
      await expect(alert).toHaveCount(0);
    });
  });

  test.describe('when the sheet chunk fails to load offline', () => {
    // Chromium logs the chunk that a request offline could not fetch; WebKit's is routed to fail without a log.
    test.use({
      expectedFailedRequests: async ({ browserName }, use) => {
        await use(
          browserName === 'chromium'
            ? [{ status: 'net::ERR_INTERNET_DISCONNECTED', path: /\/chunk-/ }]
            : [],
        );
      },
    });

    test('the alert says the user is offline with no Reload, and Try again opens the sheet once the connection is back', async ({
      page,
      context,
      browserName,
    }) => {
      await openAdminOverview(page);
      // WebKit logs a chunk that fails offline as an internal error the console fixture cannot allow; a route abort fails it quietly.
      if (browserName === 'webkit') await page.route(CHUNK, (route) => route.abort());
      const note = page.locator('header + [role="status"]').locator('[data-offline-note]');
      await context.setOffline(true);
      await expect(note).toBeVisible({ timeout: 2_000 });

      await activate(page, menuButton(page));
      const alert = loadAlert(page);
      await expect(alert).toBeVisible();
      await expect(alert).toBeFocused();
      await expect(alert).toContainText("You're offline.");
      await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(alert.getByRole('button', { name: 'Reload' })).toHaveCount(0);
      expect(describeViolations((await axeScan(page)).violations)).toEqual([]);

      await context.setOffline(false);
      await page.unroute(CHUNK);
      await expect(note).toBeHidden({ timeout: 15_000 });
      await activate(page, alert.getByRole('button', { name: 'Try again' }));
      await expect(dialogOf(page).locator('nav a').first()).toBeVisible();
      await expect(alert).toHaveCount(0);
    });
  });
});
