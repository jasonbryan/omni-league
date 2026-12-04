import type { BrowserContext, Locator, Page, Route, WebSocketRoute } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const SITE = 'Omni League';
const NOT_SAVED = 'Not saved on this device';
const NOT_SAVED_HEADING = "This page isn't saved on this device";
const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";
const RECONNECT_MS = 30_000;
const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

interface Tab {
  readonly label: string;
  readonly path: string;
}

const TABS = (base: string): Tab[] => [
  { label: 'Overview', path: base },
  { label: 'Locations', path: `${base}/locations` },
  { label: 'Leagues', path: `${base}/leagues` },
  { label: 'Tournaments', path: `${base}/tournaments` },
  { label: 'Camps', path: `${base}/camps` },
  { label: 'Training', path: `${base}/training` },
  { label: 'Staff', path: `${base}/staff` },
];

/**
 * The auth client asks for the session when the browser reports `online`, and Chromium can fail that
 * request before the network is back, which the console fixture reports.
 */
async function holdSessionChecks(context: BrowserContext): Promise<() => Promise<void>> {
  const held: Route[] = [];
  const pattern = '**/api/auth/get-session';
  await context.route(pattern, (route) => {
    held.push(route);
  });
  return async () => {
    await context.unroute(pattern);
    for (const route of held) await route.continue();
  };
}

/**
 * WebKit's offline emulation leaves an open WebSocket delivering the server's messages, so the tab's
 * queries would still be answered. The route closes the open Convex sockets and refuses new ones, as
 * a lost connection does. Set it before the page opens, because a route sees only later sockets.
 */
async function routeConvexConnection(
  context: BrowserContext,
): Promise<(connected: boolean) => Promise<void>> {
  const open = new Set<WebSocketRoute>();
  let lost = false;
  await context.routeWebSocket(CONVEX_SOCKET, (ws) => {
    if (lost) {
      void ws.close();
      return;
    }
    open.add(ws);
    ws.onClose(() => open.delete(ws));
    ws.connectToServer();
  });
  return async (connected) => {
    lost = !connected;
    if (lost) await Promise.all([...open].map((ws) => ws.close()));
    await context.setOffline(lost);
  };
}

const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;
const main = (page: Page) => page.getByRole('main');
const slimBar = (page: Page) => page.locator('header');
const barText = (page: Page) => slimBar(page).locator('p');

async function orgAdmin(page: Page): Promise<{ tenant: Tenant; base: string }> {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Admin Offline',
    locations: LOCATIONS,
    tournaments: [
      {
        name: 'Gulf Coast Beach Open',
        slug: 'gulf-coast-beach-open',
        locations: ['Redfish Flats Fields'],
        division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
        startDate: dateFromToday(40),
        endDate: dateFromToday(41),
        registrationDeadline: dateFromToday(30),
      },
    ],
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  return { tenant, base: `/app/organizations/${tenant.slug}` };
}

async function adminNav(page: Page, tenant: Tenant): Promise<Locator> {
  if (isDesktop(page)) return page.getByRole('navigation', { name: `${tenant.name} admin` });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Navigation' });
  await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
  return dialog.getByRole('navigation', { name: `${tenant.name} admin` });
}

async function openFromSidebar(page: Page, tenant: Tenant, label: string): Promise<void> {
  const nav = await adminNav(page, tenant);
  await nav
    .getByRole('link')
    .filter({ hasText: new RegExp(`^${label}\\d*$`) })
    .click();
}

async function expectCurrentInSidebar(page: Page, tenant: Tenant, label: string): Promise<void> {
  const nav = await adminNav(page, tenant);
  await expect(nav.locator('[aria-current="page"]')).toHaveText(new RegExp(`^${label}\\d*$`));
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  if (!isDesktop(page)) {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
  }
}

async function expectNotSavedView(
  page: Page,
  tenant: Tenant,
  tab: string,
  retryHref: string,
): Promise<void> {
  const view = main(page);
  await expect(view.getByRole('heading', { level: 1 }), tab).toHaveText(NOT_SAVED_HEADING);
  await expect(view.locator('p').first(), tab).toHaveText(SIGNED_IN_BODY);
  await expect(view.locator('ng-icon[name="lucideWifiOff"]'), tab).toBeVisible();
  await expect(view.getByRole('link', { name: 'Try again' }), tab).toHaveAttribute(
    'href',
    retryHref,
  );
  await expect(view.getByRole('status'), tab).toHaveCount(0);
  await expect(view.locator('[data-slot="skeleton"]'), tab).toHaveCount(0);
  await expect(page, tab).toHaveTitle(`${NOT_SAVED} | ${SITE}`);
  if (!isDesktop(page)) await expect(barText(page), tab).toHaveText(NOT_SAVED);
  await expectCurrentInSidebar(page, tenant, tab);
}

test.describe('admin area tabs opened offline', () => {
  test.slow();

  test('each tab shows the not-saved view inside the area, with the sidebar and the current marker, and the tab loads in place when the connection returns', async ({
    page,
    context,
  }, testInfo) => {
    const { tenant, base } = await orgAdmin(page);
    const tabs = TABS(base);
    // Locations asks only for the location list, which the sidebar's counts already hold, so it has an answer offline.
    const withoutAnswer = tabs.filter((tab) => tab.label !== 'Locations');

    const setConnected = await routeConvexConnection(context);
    await page.goto(base);
    for (const tab of tabs) {
      if (tab.label !== 'Overview') await openFromSidebar(page, tenant, tab.label);
      await expect(main(page).getByRole('heading', { level: 1, name: tab.label })).toBeVisible();
    }
    // Details reads only the area's data, and a link to the current tab would not recreate it.
    await openFromSidebar(page, tenant, 'Details');
    await expect(main(page).getByRole('heading', { level: 1, name: 'Details' })).toBeVisible();

    const releaseSessionChecks = await holdSessionChecks(context);
    await setConnected(false);
    for (const tab of withoutAnswer) {
      await openFromSidebar(page, tenant, tab.label);
      await expect(page).toHaveURL(`${baseURL}${tab.path}`);
      await expectNotSavedView(page, tenant, tab.label, tab.path);
      await expect(page.getByRole('main')).toHaveCount(1);
    }

    await expectAccessible(page);
    await screenshot(page, testInfo, 'admin-tab-offline-not-saved');

    await setConnected(true);
    await releaseSessionChecks();
    const last = withoutAnswer.at(-1)!;
    await expect(main(page).getByRole('heading', { level: 1, name: last.label })).toBeVisible({
      timeout: RECONNECT_MS,
    });
    await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
    await expect(page).toHaveTitle(`${last.label} | ${tenant.name} | ${SITE}`);
    if (!isDesktop(page)) await expect(barText(page)).toHaveText(last.label);
    await expect(page).toHaveURL(`${baseURL}${last.path}`);
  });

  test('Tournaments at ?copyOf= keeps copyOf in Try again and drops other parameters, and the copy loads when the connection returns', async ({
    page,
    context,
  }) => {
    const { tenant, base } = await orgAdmin(page);
    const tournaments = `${base}/tournaments`;

    const setConnected = await routeConvexConnection(context);
    await page.goto(`${tournaments}?copyOf=gulf-coast-beach-open&other=1`);
    await expect(page.locator('#name')).toHaveValue('Gulf Coast Beach Open');
    await openFromSidebar(page, tenant, 'Details');
    await expect(main(page).getByRole('heading', { level: 1, name: 'Details' })).toBeVisible();

    const releaseSessionChecks = await holdSessionChecks(context);
    await setConnected(false);
    await page.goBack();
    await expect(page).toHaveURL(`${baseURL}${tournaments}?copyOf=gulf-coast-beach-open&other=1`);
    await expectNotSavedView(
      page,
      tenant,
      'Tournaments',
      `${tournaments}?copyOf=gulf-coast-beach-open`,
    );

    await setConnected(true);
    await releaseSessionChecks();
    await expect(page.locator('#name')).toHaveValue('Gulf Coast Beach Open', {
      timeout: RECONNECT_MS,
    });
    await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
    await expect(page).toHaveTitle(`Tournaments | ${tenant.name} | ${SITE}`);
  });
});
