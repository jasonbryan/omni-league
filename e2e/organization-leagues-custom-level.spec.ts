import type { Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import {
  chooseSelectOption,
  expectActiveOption,
  selectOption,
  selectTrigger,
} from './support/select';
import { signUp } from './support/session';
import { expectOnScreen, PHONE, settleAfterFocusScroll } from './support/sticky-footer';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];

async function openLeagues(page: Page) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Custom Levels', locations: LOCATIONS });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await page.goto(`/app/organizations/${tenant.slug}/leagues`);
  await chooseChip(chipLabel(page, 'Beach volleyball'));
}

const form = (page: Page) => page.locator('#create-league form');
const level = (page: Page, name: string) =>
  form(page).locator('#level').getByRole('radio', { name, exact: true });
const addLink = (page: Page) => form(page).getByRole('button', { name: 'Add a custom level' });
const panel = (page: Page) => page.locator('#custom-level');
const filtersAs = (page: Page) => selectTrigger(panel(page), 'Filters as');

async function addGold(page: Page) {
  await addLink(page).click();
  await panel(page).getByLabel('Custom level').fill('Gold');
  await chooseSelectOption(page, filtersAs(page), 'A');
  await panel(page).getByRole('button', { name: 'Add level' }).click();
}

test.describe('Leagues: a custom level', () => {
  test('adds Gold mapped to A, chooses it, and the league lists as Gold (A)', async ({
    page,
  }, testInfo) => {
    await openLeagues(page);
    await addGold(page);

    await expect(panel(page)).toHaveCount(0);
    await expect(level(page, 'Gold')).toBeChecked();
    const status = form(page).getByRole('status').filter({ hasText: 'Gold added.' });
    await expect(status).toContainText('Gold added. It filters as A.');
    await expect(status).toBeFocused();
    await expect(form(page).locator('#level-description')).toHaveText(
      'Standard levels for beach volleyball. Your custom levels: Gold (filters as A).',
    );
    await screenshot(page, testInfo, '300-league-form-custom-level-added');
    await expectAccessible(page);

    await page.locator('#name').fill('Sunday Night Sand');
    await chooseChip(chipLabel(form(page), '4v4'));
    await form(page)
      .getByRole('button', { name: /^Create draft league/ })
      .click();
    await expect(page.locator('#leagues-list [data-slot="league-division"]')).toHaveText(
      'Coed · 4v4 · Gold (A)',
    );
  });

  test('Add level without a standard level shows the error, focuses the trigger, and keeps the name', async ({
    page,
  }, testInfo) => {
    await openLeagues(page);
    await addLink(page).click();
    await panel(page).getByLabel('Custom level').fill('Gold');
    await panel(page).getByRole('button', { name: 'Add level' }).click();

    await expect(page.locator('#custom-level-maps-error')).toHaveText(
      'Choose the standard level Gold matches, so players can filter for it.',
    );
    await expect(filtersAs(page)).toBeFocused();
    await expect(panel(page).getByLabel('Custom level')).toHaveValue('Gold');
    await screenshot(page, testInfo, '300-league-form-custom-level-open');
    await expectAccessible(page);
  });

  test('Undo deletes the level and puts the earlier level back', async ({ page }) => {
    await openLeagues(page);
    await chooseChip(chipLabel(form(page).locator('#level'), 'BB'));
    await addGold(page);
    await expect(level(page, 'Gold')).toBeChecked();

    await form(page).getByRole('button', { name: 'Undo' }).click();
    await expect(form(page).getByRole('status').filter({ hasText: 'Gold removed.' })).toBeVisible();
    await expect(level(page, 'Gold')).toHaveCount(0);
    await expect(level(page, 'BB')).toBeChecked();
  });

  test('changing the sport closes the panel and offers no Gold for the new sport', async ({
    page,
  }) => {
    await openLeagues(page);
    await addGold(page);
    await expect(level(page, 'Gold')).toBeChecked();
    await addLink(page).click();

    await chooseChip(chipLabel(form(page), 'Soccer'));
    await expect(panel(page)).toHaveCount(0);
    await expect(level(page, 'Gold')).toHaveCount(0);
    await expect(level(page, 'Rec')).toBeChecked();
  });
});

test.describe('Leagues: the Filters as select', () => {
  const TRIGGER_GAP_ABOVE_FOOTER_PX = 6;
  const MESSAGE = 'Choose the standard level Gold matches, so players can filter for it.';

  async function openPanel(page: Page) {
    await openLeagues(page);
    await addLink(page).click();
    await panel(page).getByLabel('Custom level').fill('Gold');
  }

  test('shows its placeholder, and a level chosen by the keyboard shows its label', async ({
    page,
  }) => {
    await openPanel(page);
    const trigger = filtersAs(page);
    await expect(trigger).toHaveText('Choose a standard level');

    // WebKit makes the option under a resting pointer active when the list opens there.
    await page.mouse.move(0, 0);
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, 'Rec');
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, 'B');
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveText('B');
    await expect(trigger).toBeFocused();
    await expect(page.locator('#custom-level-maps-error')).toHaveCount(0);
  });

  test('a level chosen by a pointer press shows its label and is marked selected when the list reopens', async ({
    page,
  }) => {
    await openPanel(page);
    await chooseSelectOption(page, filtersAs(page), 'AA');
    await filtersAs(page).click();
    await expect(selectOption(page, 'AA')).toHaveAttribute('aria-selected', 'true');
    await expect(selectOption(page, 'A')).toHaveAttribute('aria-selected', 'false');
  });

  test('shows the error when focus leaves by Tab with the list closed, and clears it when a level is chosen', async ({
    page,
  }) => {
    await openPanel(page);
    await filtersAs(page).focus();
    await page.keyboard.press(tabKey(page));
    await expect(page.locator('#custom-level-maps-error')).toHaveText(MESSAGE);

    await chooseSelectOption(page, filtersAs(page), 'A');
    await expect(page.locator('#custom-level-maps-error')).toHaveCount(0);
  });

  test('shows the error when focus leaves by Tab with the list open, and closes the list', async ({
    page,
  }) => {
    await openPanel(page);
    await filtersAs(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press(tabKey(page));
    await expect(page.locator('#custom-level-maps-error')).toHaveText(MESSAGE);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  });

  test('shows the error when a press elsewhere takes focus while the list is open', async ({
    page,
  }) => {
    await openPanel(page);
    await filtersAs(page).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.getByRole('heading', { name: 'Create a league' }).click();
    await expect(page.locator('#custom-level-maps-error')).toHaveText(MESSAGE);
  });

  test('opening the list, or closing it with Escape while focus stays, shows no error', async ({
    page,
  }) => {
    await openPanel(page);
    await filtersAs(page).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(page.locator('#custom-level-maps-error')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(filtersAs(page)).toBeFocused();
    await expect(page.locator('#custom-level-maps-error')).toHaveCount(0);
  });

  test('works offline, and Add level offline shows the offline alert with the choice kept', async ({
    page,
    context,
  }) => {
    await openPanel(page);
    await context.setOffline(true);
    try {
      await chooseSelectOption(page, filtersAs(page), 'A');
      const add = panel(page).getByRole('button', { name: 'Add level' });
      await expect(add).toHaveAttribute('aria-disabled', 'true');
      // On a phone the sticky footer can cover the button; a user scrolls it into view before pressing.
      await add.evaluate((button) =>
        button.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      await expectOnScreen(page, add);
      // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
      await add.click({ force: true });
      await expect(panel(page).getByRole('alert')).toContainText(
        "You're offline. Nothing was sent.",
      );
      await expect(filtersAs(page)).toHaveText('A');
      await expect(panel(page).getByLabel('Custom level')).toHaveValue('Gold');
    } finally {
      await context.setOffline(false);
    }
  });

  test('a mouse press on Filters as opens the list when the form lifts its description above the sticky footer', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await openPanel(page);
    const trigger = filtersAs(page);
    const footer = form(page).locator('[data-slot="form-footer"]');
    const description = page.locator('#custom-level-maps-description');
    const start = await Promise.all([trigger.boundingBox(), footer.boundingBox()]);
    const lift = start[0]!.y + start[0]!.height - (start[1]!.y - TRIGGER_GAP_ABOVE_FOOTER_PX);
    await page.evaluate((top) => window.scrollBy({ top, behavior: 'instant' }), lift);
    await settleAfterFocusScroll(page);
    const [triggerBox, footerBox, descriptionBox] = await Promise.all([
      trigger.boundingBox(),
      footer.boundingBox(),
      description.boundingBox(),
    ]);
    const gapAboveFooter = footerBox!.y - (triggerBox!.y + triggerBox!.height);
    expect(gapAboveFooter).toBeGreaterThanOrEqual(4);
    expect(gapAboveFooter).toBeLessThanOrEqual(8);
    expect(descriptionBox!.y).toBeGreaterThanOrEqual(footerBox!.y);

    await page.mouse.move(
      triggerBox!.x + triggerBox!.width / 2,
      triggerBox!.y + triggerBox!.height / 2,
    );
    await page.mouse.down();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.mouse.up();

    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  test('passes axe with its list open', async ({ page }) => {
    await openPanel(page);
    await filtersAs(page).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page
      .locator('[data-slot="select-content"]')
      .evaluate((element) =>
        Promise.all(
          element.getAnimations({ subtree: true }).map((animation) => animation.finished),
        ),
      );
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
  });
});
