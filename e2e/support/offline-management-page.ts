import type { Locator, Page, TestInfo } from '@playwright/test';
import { axeScan, checkReflow, describeViolations } from './a11y';
import { expect } from './fixtures';
import { refuseSocket } from './refuse-socket';
import { screenshot } from './screenshot';

const NOT_SAVED_HEADING = "This page isn't saved on this device";
const NOT_SAVED_TITLE = 'Not saved on this device';
const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";
const SOCKET_WAIT_MS = 5_000;
const RECONNECT_MS = 10_000;

export interface OfflineManagementPage {
  path: string;
  loadingStatus: string;
  loadedHeading: string;
  ownNavigation: string;
  key: string;
}

interface Context {
  page: Page;
  consoleGuard: { logMessages: readonly string[] };
  testInfo: TestInfo;
  isMobile: boolean;
}

const main = (page: Page) => page.getByRole('main');
const column = (page: Page) => page.locator('div.w-64.bg-sidebar');
const menuButton = (page: Page) => page.getByRole('button', { name: 'Open navigation' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Navigation' });

async function reconnectLogged(consoleGuard: Context['consoleGuard']) {
  await expect
    .poll(() =>
      consoleGuard.logMessages.some((message) => message.startsWith('Attempting reconnect')),
    )
    .toBe(true);
}

async function tap(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box) throw new Error('control has no box');
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function withSidebar(
  page: Page,
  isMobile: boolean,
  check: (sidebar: Locator) => Promise<void>,
) {
  if (!isMobile) {
    await check(column(page));
    return;
  }
  await tap(page, menuButton(page));
  await check(sheet(page));
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
}

async function expectAxe(page: Page, label: string) {
  const results = await axeScan(page);
  expect(describeViolations(results.violations), `axe violations: ${label}`).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page) {
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  expect((await checkReflow(page)).passed, 'no horizontal scroll at 320px').toBe(true);
  await page.setViewportSize(viewport);
}

async function expectTitles(page: Page, title: string | RegExp, bar: string) {
  await expect(page).toHaveTitle(title);
  await expect(page.locator('header p')).toHaveText(bar);
}

export async function walkOfflineManagementPage(
  { page, consoleGuard, testInfo, isMobile }: Context,
  target: OfflineManagementPage,
) {
  const socket = await refuseSocket(page);
  await page.goto(target.path);
  await reconnectLogged(consoleGuard);

  await expect(main(page).getByRole('status')).toHaveText(target.loadingStatus);
  await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
  if (!isMobile) {
    await expect(column(page).locator('[data-slot="sidebar-head-skeleton"]')).toBeVisible();
  }

  await page.clock.fastForward(SOCKET_WAIT_MS);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(NOT_SAVED_HEADING);
  await expect(main(page).locator('p').first()).toHaveText(SIGNED_IN_BODY);
  await expect(main(page).getByRole('link', { name: 'Try again' })).toHaveAttribute(
    'href',
    target.path,
  );
  await expect(main(page).getByRole('status')).toHaveCount(0);
  await expect(main(page).locator('[data-slot="skeleton"]')).toHaveCount(0);
  await expectTitles(page, `${NOT_SAVED_TITLE} | Omni League`, NOT_SAVED_TITLE);
  await withSidebar(page, isMobile, async (sidebar) => {
    await expect(
      sidebar.getByRole('navigation', { name: 'Your account' }).getByRole('link'),
    ).toHaveText(['Home', 'Find a program']);
    await expect(sidebar.getByRole('link', { name: 'Account settings' })).toHaveAttribute(
      'href',
      '/app/account',
    );
    await expect(sidebar.getByText('Loading navigation.')).toHaveCount(0);
    await expect(sidebar.locator('[data-slot="sidebar-head-skeleton"]')).toHaveCount(0);
    await expect(sidebar.locator('[aria-current]')).toHaveCount(0);
  });
  await expectAxe(page, `${target.key} offline`);
  await screenshot(page, testInfo, `${target.key}-offline-not-saved`);
  await expectNoHorizontalScroll(page);

  socket.refuse = false;
  await page.clock.fastForward(RECONNECT_MS);
  await expect(
    main(page).getByRole('heading', { level: 1, name: target.loadedHeading }),
  ).toBeVisible();
  await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
  await expectTitles(page, new RegExp(`^${target.loadedHeading} \\| `), target.loadedHeading);
  await withSidebar(page, isMobile, async (sidebar) => {
    await expect(sidebar.getByRole('navigation', { name: target.ownNavigation })).toBeVisible();
    await expect(sidebar.getByRole('navigation', { name: 'Your account' })).toHaveCount(0);
  });
}
