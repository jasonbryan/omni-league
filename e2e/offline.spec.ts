// `page.clock` skips the 5-second wait and the client's reconnect back-off, so the test takes a few
// seconds of real time.
import type { Page } from '@playwright/test';
import { axeScan, describeViolations } from './support/a11y';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated } from './support/hydrated';
import { dateFromToday, newTenant, seedTenant } from './support/tenant';
import { formatGameDay } from '../convex/lib/leagueGameInput';
import { convexRun } from './support/convex';
import { seedBatch } from './support/seed-batch';
import { seedTournament } from './support/tournament';
import { newUser } from './support/users';

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

async function firstReconnectLogged(consoleGuard: { logMessages: readonly string[] }) {
  await expect
    .poll(() => consoleGuard.logMessages.some((text) => text.startsWith('Attempting reconnect')))
    .toBe(true);
}

async function scrollPaddingTop(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
}

test.describe('offline note', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: needs the local Convex backend');
  test('shows while the socket is refused or the browser is offline, and clears when it returns', async ({
    page,
    context,
    consoleGuard,
  }, testInfo) => {
    const tenant = await seedTenant({
      locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
      leagues: [{ name: 'Alpha League', sport: 'soccer', locations: ['Alpha Field'] }],
    });
    const status = page.locator('header + [role="status"]');
    const note = status.locator('[data-offline-note]');

    // Field wifi with no internet: every Convex socket is closed at once while navigator.onLine
    // stays true. The handler never calls connectToServer() while refusing: Playwright would
    // otherwise open a mocked socket, which counts as connected. Playwright has no unroute for
    // WebSocket routes, so "unrouting" switches the handler to pass sockets to the server.
    let refuse = true;
    await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
      if (refuse) {
        void ws.close();
      } else {
        ws.connectToServer();
      }
    });
    await page.clock.install();

    await page.goto(tenant.path);
    await firstReconnectLogged(consoleGuard);
    await expect(note).toBeHidden();
    await page.clock.fastForward(5_000);
    await expect(note).toBeVisible();
    await expect(note).toHaveText("You're offline. Changes need a connection.");
    await expect.poll(() => scrollPaddingTop(page)).toBe('108px');

    // Each fast-forward fires the client's pending reconnect at most once.
    refuse = false;
    await page.clock.fastForward(10_000);
    await expect(note).toBeHidden();
    await expect(status).toHaveText('Back online.');
    await expect.poll(() => scrollPaddingTop(page)).toBe('72px');

    await context.setOffline(true);
    await expect(note).toBeVisible({ timeout: 2_000 });
    await expect(note).toHaveText("You're offline. Changes need a connection.");

    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: width === 360 ? 800 : 720 });
      await expect(note).toBeVisible();
      expect(await status.boundingBox()).toMatchObject({ x: 0, y: 65, width });
      const results = await axeScan(page);
      expect(describeViolations(results.violations), `axe violations at ${width}px`).toEqual([]);
      const path = testInfo.outputPath(`offline-note-${width}.png`);
      await page.screenshot({ path });
      await testInfo.attach(`offline-note-${width}.png`, { path, contentType: 'image/png' });
    }
    // At 320px the note wraps to two lines (56px), so the scroll offset follows its measured
    // height.
    await page.setViewportSize({ width: 320, height: 800 });
    await expect.poll(async () => (await note.boundingBox())?.height).toBe(56);
    const noteBox = await status.boundingBox();
    expect(noteBox).toMatchObject({ y: 65, height: 56 });
    await expect.poll(() => scrollPaddingTop(page)).toBe('128px');
    // The header cancels the same amount on itself (shell.ts).
    expect(
      await page.locator('header').evaluate((header) => getComputedStyle(header).scrollMarginTop),
    ).toBe('-128px');
    // The overview has no control of its own, so the test adds a button to main between two
    // spacers: the page can then scroll the button to any offset.
    await page.locator('main').evaluate((main) => {
      const spacer = (height: string) => {
        const element = document.createElement('div');
        element.style.height = height;
        return element;
      };
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Focus target';
      const target = document.createElement('div');
      target.id = 'e2e-focus-target';
      target.append(spacer('1000px'), button, spacer('2000px'));
      main.append(target);
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const button = page.locator('#e2e-focus-target button');
    await expect.poll(async () => (await button.boundingBox())?.y ?? 0).toBeLessThan(0);
    // Chromium centres a focused element it scrolls to, in the scrollport less the padding.
    await button.focus();
    await expect(button).toBeFocused();
    expect((await button.boundingBox())?.y).toBeGreaterThanOrEqual(56 + 56 + 16);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await button.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    expect((await button.boundingBox())?.y).toBe(56 + 56 + 16);
    await page.evaluate(() => {
      document.getElementById('e2e-focus-target')?.remove();
      window.scrollTo(0, 0);
    });
    await page.setViewportSize({ width: 360, height: 800 });

    await context.setOffline(false);
    await page.clock.fastForward(10_000);
    await expect(note).toBeHidden();
  });
});

test.describe('a tournament page offline', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: needs the local Convex backend');

  test('a page viewed online opens from its saved copy with the note, and one never viewed shows the not-saved view', async ({
    page,
    context,
    consoleGuard,
  }) => {
    const tenant = await seedTenant({
      name: 'E2E Offline Tournament',
      locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    });
    const seed = (name: string, slug: string) =>
      seedTournament(tenant, {
        name,
        slug,
        locations: ['Alpha Field'],
        startDate: dateFromToday(30),
        endDate: dateFromToday(31),
        registrationDeadline: dateFromToday(20),
      });
    const viewed = await seed('Viewed Open', 'viewed-open');
    const never = await seed('Never Viewed Open', 'never-viewed-open');
    const note = page.locator('app-saved-copy-note');

    await gotoHydrated(page, consoleGuard, viewed);
    await expect(page.getByRole('heading', { level: 1, name: 'Viewed Open' })).toBeVisible();
    await expect(note).toHaveCount(0);
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').first().click();
    await expect(page).toHaveURL(tenant.path);

    await context.setOffline(true);
    await expect(page.locator('header + [role="status"] [data-offline-note]')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(viewed);
    await expect(page.getByRole('heading', { level: 1, name: 'Viewed Open' })).toBeVisible();
    await expect(note).toBeVisible();
    await expect(page.locator('#registration')).toContainText('Registration open · closes');

    // The router follows a history entry the way it follows Back, so the page opens without a request.
    await page.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, never);
    await expect(
      page.getByRole('heading', { level: 1, name: "This page isn't saved on this device" }),
    ).toBeVisible();
    await expect(note).toHaveCount(0);
    const results = await axeScan(page);
    expect(describeViolations(results.violations)).toEqual([]);

    await context.setOffline(false);
  });
});

test.describe('a season page offline', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: needs the local Convex backend');

  test('a season viewed online opens from its saved copies, with its schedule, standings, and the note', async ({
    page,
    context,
    consoleGuard,
  }) => {
    const { tenant, args } = newTenant({
      name: 'E2E Offline Season',
      locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
      leagues: [{ name: 'Coed 2s', sport: 'beachVolleyball', locations: ['Alpha Beach'] }],
    });
    const slugs = { leagueSlug: 'coed-2s', seasonSlug: 'spring-open' };
    const people = Array.from({ length: 4 }, () => newUser('Player'));
    const [first, second, third, fourth] = people.map(({ email }) => email);
    const date = dateFromToday(7);
    await seedBatch({
      tenant: args,
      accounts: people,
      seasons: [
        {
          leagueSlug: slugs.leagueSlug,
          name: 'Spring Open',
          slug: slugs.seasonSlug,
          startDate: dateFromToday(1),
          endDate: dateFromToday(60),
          playersPerSide: 2,
        },
      ],
      teams: [
        { ...slugs, name: 'Shore Thing', captainEmail: first, playerEmails: [second] },
        { ...slugs, name: 'Sandstorm', captainEmail: third, playerEmails: [fourth] },
      ],
    });
    await convexRun('testing:seedPublishedGame', {
      organizationSlug: tenant.slug,
      ...slugs,
      teamAName: 'Shore Thing',
      teamBName: 'Sandstorm',
      date,
      startTime: '18:00',
    });
    const season = `${tenant.path}/leagues/coed-2s/seasons/spring-open`;
    const schedule = page.locator('section#schedule');
    const note = page.locator('app-saved-copy-note');

    const standings = page.locator('section#standings');

    await gotoHydrated(page, consoleGuard, season);
    await expect(schedule).toContainText('Shore Thing v Sandstorm');
    await expect(standings).toContainText('Standings appear after the first result.');
    await expect(note).toHaveCount(0);
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').first().click();
    await expect(page).toHaveURL(tenant.path);

    await context.setOffline(true);
    await expect(page.locator('header + [role="status"] [data-offline-note]')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(season);
    await expect(note).toBeVisible();
    await expect(schedule.getByRole('heading', { level: 3 })).toHaveText(formatGameDay(date));
    await expect(schedule.getByRole('listitem')).toContainText('6:00 PM');
    await expect(schedule.getByRole('listitem')).toContainText('Shore Thing v Sandstorm');
    await expect(standings).toContainText('Standings appear after the first result.');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);

    await context.setOffline(false);
  });
});
