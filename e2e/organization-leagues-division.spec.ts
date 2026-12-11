import type { Locator, Page } from '@playwright/test';
import { axeScan, checkReflow, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { overlayPanes } from './support/overlay';
import { screenshot } from './support/screenshot';
import {
  chooseSelectOption,
  expectActiveOption,
  selectOption,
  selectTrigger,
} from './support/select';
import { signUp } from './support/session';
import { expectOnScreen, PHONE } from './support/sticky-footer';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

const DIVISION_HINT = 'Players filter leagues by these on your public page and in Find a program.';

const FILLED_STATUS =
  'Gender, format, and level were filled in from the name. Change any that are wrong.';

async function openLeagues(page: Page) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Divisions', locations: LOCATIONS });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await page.goto(`/app/organizations/${tenant.slug}/leagues`);
}

async function openLeagueDetails(page: Page) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Division Hint',
    locations: LOCATIONS,
    leagues: [
      {
        name: 'Sunday Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Pelican Shoals Sand Courts'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await page.goto(`/app/organizations/${tenant.slug}/leagues/sunday-coed-4s#details`);
}

const form = (page: Page) => page.locator('#create-league form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft league/ });
const radio = (page: Page, name: string) => form(page).getByRole('radio', { name, exact: true });
const chip = (page: Page, name: string) =>
  form(page)
    .locator('label')
    .filter({ has: page.getByRole('radio', { name, exact: true }) });
const chipFace = (page: Page, name: string) =>
  radio(page, name).locator('xpath=ancestor::brn-radio');
const ageGroup = (page: Page) => selectTrigger(form(page), 'Age group');
const focusRingStyle = (face: Locator) => face.evaluate((el) => getComputedStyle(el).outlineStyle);

test.describe('Leagues: the division', () => {
  test('the choices follow the sport, with the defaults chosen', async ({ page }, testInfo) => {
    await openLeagues(page);
    await expect(form(page)).toContainText('Choose a sport to see its formats and levels.');

    await chooseChip(chip(page, 'Beach volleyball'));
    await expect(radio(page, 'Coed')).toBeChecked();
    await expect(form(page).locator('#format input[type="radio"]')).toHaveCount(5);
    await expect(form(page).locator('#format input:checked')).toHaveCount(0);
    await expect(form(page).locator('#level input[type="radio"]')).toHaveCount(6);
    await expect(radio(page, 'Rec')).toBeChecked();
    await expect(ageGroup(page)).toHaveText('Adult');
    await screenshot(page, testInfo, '300-league-form-defaults');
    await expectAccessible(page);

    await chooseChip(chip(page, 'Soccer'));
    await expect(form(page).locator('#format input[type="radio"]')).toHaveCount(8);
    await expect(form(page).locator('#level input[type="radio"]')).toHaveCount(3);
  });

  test('the create form hint names Find a program', async ({ page }) => {
    await openLeagues(page);
    await expect(form(page).getByRole('group', { name: 'Division' })).toContainText(DIVISION_HINT);
  });

  test('the details form hint names Find a program', async ({ page }) => {
    await openLeagueDetails(page);
    await expect(page.locator('#details').getByRole('group', { name: 'Division' })).toContainText(
      DIVISION_HINT,
    );
  });

  test('leaving Name fills gender, format, and level, and a gender chosen by hand stays', async ({
    page,
  }, testInfo) => {
    await openLeagues(page);
    await chooseChip(chip(page, 'Beach volleyball'));
    await page.locator('#name').fill('Wednesday Women 2s BB');
    await page.locator('#name').blur();
    await expect(radio(page, 'Women')).toBeChecked();
    await expect(radio(page, '2v2')).toBeChecked();
    await expect(radio(page, 'BB')).toBeChecked();
    await expect(form(page).getByRole('status').filter({ hasText: FILLED_STATUS })).toBeVisible();
    await screenshot(page, testInfo, '300-league-form-filled-from-name');
    await expectAccessible(page);

    await chooseChip(chip(page, 'Coed'));
    await page.locator('#name').fill('Thursday Men 3s A');
    await page.locator('#name').blur();
    await expect(radio(page, 'Coed')).toBeChecked();
    await expect(radio(page, '3v3')).toBeChecked();
    await expect(radio(page, 'A')).toBeChecked();
  });

  test('a submit without a format shows the error under Format and focuses its first chip', async ({
    page,
  }, testInfo) => {
    await openLeagues(page);
    await page.locator('#name').fill('Sunday Night Sand');
    await chooseChip(chip(page, 'Beach volleyball'));
    await page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }).click();
    await submit(page).click();
    await expect(page.locator('#format-error')).toHaveText(
      'Choose a format. Players filter leagues by it.',
    );
    await expect(radio(page, '2v2')).toBeFocused();
    await expect(page.getByText('No leagues yet')).toBeVisible();
    await screenshot(page, testInfo, '300-league-form-no-format');
    await expectAccessible(page);

    await chooseChip(chip(page, '4v4'));
    await expect(page.locator('#format-error')).toHaveCount(0);
  });

  test('the minimum roster size is behind a button and is checked against the format', async ({
    page,
  }) => {
    await openLeagues(page);
    await chooseChip(chip(page, 'Beach volleyball'));
    await chooseChip(chip(page, '4v4'));
    await page.getByRole('button', { name: 'Raise the minimum roster size' }).click();
    const minimum = page.getByLabel('Minimum roster size');
    await expect(minimum).toBeFocused();
    await minimum.fill('3');
    await minimum.blur();
    await expect(page.locator('#minimum-roster-size-error')).toHaveText(
      '4v4 needs at least 4 players. Enter 4 or more.',
    );
    await minimum.fill('6');
    await expect(page.locator('#minimum-roster-size-error')).toHaveCount(0);
  });
});

test.describe('Leagues: the division chips', () => {
  test('a click on the visible chip chooses it, in every group', async ({ page }) => {
    await openLeagues(page);
    await chip(page, 'Soccer').click();
    await expect(radio(page, 'Soccer')).toBeChecked();
    await expect(radio(page, 'Beach volleyball')).not.toBeChecked();

    await chip(page, 'Women').click();
    await expect(radio(page, 'Women')).toBeChecked();
    await expect(radio(page, 'Coed')).not.toBeChecked();

    await chip(page, '7v7').click();
    await expect(radio(page, '7v7')).toBeChecked();

    await chip(page, 'Intermediate').click();
    await expect(radio(page, 'Intermediate')).toBeChecked();
    await expect(radio(page, 'Rec')).not.toBeChecked();

    await chip(page, '9v9').click();
    await expect(radio(page, '9v9')).toBeChecked();
    await expect(radio(page, '7v7')).not.toBeChecked();
  });

  test('a chip is at least 44px tall on a touch screen and shows a ring when focused by keyboard', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    const box = await chipFace(page, '2v2').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(coarse ? 44 : 36);

    await radio(page, '2v2').focus();
    await page.keyboard.press('ArrowRight');
    expect(await focusRingStyle(chipFace(page, '3v3'))).not.toBe('none');
    expect(await focusRingStyle(chipFace(page, '2v2'))).toBe('none');
  });

  test('Tab enters a chip group once, the arrow keys move and choose, and Space chooses', async ({
    page,
  }) => {
    await openLeagues(page);
    await page.locator('#slug').focus();
    await page.keyboard.press(tabKey(page));
    await expect(radio(page, 'Beach volleyball')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(radio(page, 'Beach volleyball')).toBeChecked();
    await expect(radio(page, 'Coed')).toBeChecked();

    await page.keyboard.press('ArrowRight');
    await expect(radio(page, 'Soccer')).toBeFocused();
    await expect(radio(page, 'Soccer')).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(radio(page, 'Beach volleyball')).toBeChecked();
    // The browser checks the chip before the app swaps the Format chips to the sport's own.
    await expect(radio(page, '2v2')).toBeAttached();

    await page.keyboard.press(tabKey(page));
    await expect(radio(page, 'Coed')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(radio(page, 'Men')).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(radio(page, 'Women')).toBeChecked();

    // None is chosen in Format, so Tab lands on its first chip and Space chooses it.
    await page.keyboard.press(tabKey(page));
    await expect(radio(page, '2v2')).toBeFocused();
    await expect(radio(page, '2v2')).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(radio(page, '2v2')).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(radio(page, '3v3')).toBeChecked();

    await page.keyboard.press(tabKey(page));
    await expect(
      form(page).getByRole('button', { name: 'Raise the minimum roster size' }),
    ).toBeFocused();
    await page.keyboard.press(tabKey(page));
    await expect(radio(page, 'Rec')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(radio(page, 'B')).toBeChecked();
    await page.keyboard.press(tabKey(page));
    await expect(form(page).getByRole('button', { name: 'Add a custom level' })).toBeFocused();
    await page.keyboard.press(tabKey(page));
    await expect(ageGroup(page)).toBeFocused();
  });

  test('a screen reader hears each group by its legend, each chip by its label, and the hint', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    const format = form(page).getByRole('group', { name: 'Format' });
    await expect(format).toHaveAccessibleDescription(
      'Players on each side. It sets the minimum roster size of every season of this league.',
    );
    await expect(format.getByRole('radio')).toHaveCount(5);
    await expect(form(page).getByRole('group', { name: 'Gender' })).toHaveAccessibleDescription(
      'Shown as Boys and Girls for youth age groups.',
    );
    await expect(form(page).getByRole('group', { name: 'Level' })).toHaveAccessibleDescription(
      'Standard levels for beach volleyball.',
    );
    await expect(form(page).getByRole('group', { name: 'Sport' })).toHaveAccessibleDescription(
      'The division options below are this sport’s.',
    );
    await expect(ageGroup(page)).toHaveText('Adult');

    await submit(page).click();
    await expect(format).toHaveAccessibleDescription(
      /Choose a format\. Players filter leagues by it\.$/,
    );
    for (const chipName of ['2v2', '3v3']) {
      await expect(radio(page, chipName)).toHaveAttribute('aria-describedby', 'format-error');
      await expect(radio(page, chipName)).not.toHaveAttribute('aria-invalid');
    }
    await expect(
      form(page).getByRole('alert').filter({ hasText: 'Choose a format' }),
    ).toBeVisible();
  });

  test('each chip group is a radiogroup named by its legend, holding one radio per chip', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    const counts = { Sport: 3, Gender: 3, Format: 5, Level: 6 };
    for (const [legend, count] of Object.entries(counts)) {
      const group = form(page).getByRole('radiogroup', { name: legend, exact: true });
      await expect(group).toHaveCount(1);
      await expect(group.getByRole('radio')).toHaveCount(count);
    }
    await expect(form(page).getByRole('radiogroup')).toHaveCount(Object.keys(counts).length);
  });

  test('pressing the text of a chip chooses it', async ({ page }) => {
    await openLeagues(page);
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    const textCentre = await chip(page, 'Soccer').evaluate((label) => {
      label.scrollIntoView({ block: 'center', behavior: 'instant' });
      const range = document.createRange();
      range.selectNodeContents(
        [...label.querySelectorAll('*')]
          .flatMap((element) => [...element.childNodes])
          .find(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === 'Soccer',
          )!,
      );
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    if (coarse) await page.touchscreen.tap(textCentre.x, textCentre.y);
    else await page.mouse.click(textCentre.x, textCentre.y);
    await expect(radio(page, 'Soccer')).toBeChecked();
  });

  test('a name left before the sport is chosen fills in once the sport is chosen', async ({
    page,
  }) => {
    await openLeagues(page);
    await page.locator('#name').fill('Wednesday Women 2s BB');
    await page.locator('#name').blur();
    await expect(form(page).getByRole('status').filter({ hasText: FILLED_STATUS })).toHaveCount(0);

    await chip(page, 'Beach volleyball').click();
    await expect(radio(page, 'Women')).toBeChecked();
    await expect(radio(page, '2v2')).toBeChecked();
    await expect(radio(page, 'BB')).toBeChecked();
    await expect(form(page).getByRole('status').filter({ hasText: FILLED_STATUS })).toBeVisible();
  });

  test('leaving Name again fills only what the organizer has not chosen', async ({ page }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    await page.locator('#name').fill('Wednesday Women 2s BB');
    await page.locator('#name').blur();
    await chip(page, '5v5').click();

    await page.locator('#name').fill('Thursday Men 3s A');
    await page.locator('#name').blur();
    await expect(radio(page, 'Men')).toBeChecked();
    await expect(radio(page, '5v5')).toBeChecked();
    await expect(radio(page, 'A')).toBeChecked();
  });

  test('changing the sport after a fill clears the format it no longer offers and keeps gender', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    await page.locator('#name').fill('Wednesday Women 2s BB');
    await page.locator('#name').blur();

    await chip(page, 'Soccer').click();
    await expect(radio(page, 'Women')).toBeChecked();
    await expect(form(page).locator('#format input:checked')).toHaveCount(0);
    await expect(radio(page, 'Rec')).toBeChecked();
    await expect(
      form(page).getByRole('group', { name: 'Division' }).getByRole('status'),
    ).toContainText('Gender was filled in from the name. Change any that are wrong.');
  });

  test('pressing Enter in Name fills the format from the name first, so the league is created', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    await page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }).click();
    await page.locator('#name').fill('Sunday Coed 4s');
    await page.locator('#name').press('Enter');
    await expect(page.locator('#format-error')).toHaveCount(0);
    const row = page.locator('#leagues-list > li').first();
    await expect(row.locator('h3')).toHaveText('Sunday Coed 4s');
    await expect(row.locator('[data-slot="league-division"]')).toHaveText('Coed · 4v4 · Rec');
  });

  test('a name edit that no longer states a filled value returns it to its default, and a hand-chosen one stays', async ({
    page,
  }) => {
    await openLeagues(page);
    await chip(page, 'Beach volleyball').click();
    await page.locator('#name').fill('Wednesday Women 2s BB');
    await page.locator('#name').blur();
    await expect(radio(page, 'BB')).toBeChecked();

    await page.locator('#name').fill('Wednesday Women 4s');
    await page.locator('#name').blur();
    await expect(radio(page, 'Women')).toBeChecked();
    await expect(radio(page, '4v4')).toBeChecked();
    await expect(radio(page, 'Rec')).toBeChecked();
    await expect(
      form(page).getByRole('group', { name: 'Division' }).getByRole('status'),
    ).toContainText('Gender and format were filled in from the name.');

    await chip(page, 'A').click();
    await page.locator('#name').fill('Wednesday night');
    await page.locator('#name').blur();
    await expect(radio(page, 'Coed')).toBeChecked();
    await expect(form(page).locator('#format input:checked')).toHaveCount(0);
    await expect(radio(page, 'A')).toBeChecked();
    await expect(form(page).getByText('filled in from the name')).toHaveCount(0);
  });
});

/** Age group renders once a sport is chosen. */
async function openAgeGroup(page: Page) {
  await openLeagues(page);
  await chooseChip(chip(page, 'Beach volleyball'));
}

test.describe('Leagues: the Age group select', () => {
  const ADULT_OPTIONS = ['Adult', '30+', '35+', '40+', '50+', '55+', '60+'];

  test('lists its options in an Adult group and a Youth group, in today’s order', async ({
    page,
  }) => {
    await openAgeGroup(page);
    await ageGroup(page).click();
    const adult = page.getByRole('group', { name: 'Adult', exact: true });
    const youth = page.getByRole('group', { name: 'Youth', exact: true });
    await expect(adult.getByRole('option')).toHaveText(ADULT_OPTIONS);
    await expect(youth.getByRole('option')).toHaveText(
      Array.from({ length: 14 }, (_, index) => `U${index + 6}`),
    );
    await expect(selectOption(page, 'Adult')).toHaveAttribute('aria-selected', 'true');
  });

  test('draws the list in the overlay container, and a pointer choice shows its label', async ({
    page,
  }) => {
    await openAgeGroup(page);
    await ageGroup(page).click();
    expect(await overlayPanes(page)).toEqual([{ inContainer: true, inPopover: false }]);
    await selectOption(page, 'U12').click();
    await expect(ageGroup(page)).toHaveText('U12');
    await expect(ageGroup(page)).toBeFocused();
    await expect(page.getByRole('listbox')).toHaveCount(0);
  });

  test('Enter, Space, ArrowDown, and ArrowUp open the list on the chosen option, with focus on the trigger', async ({
    page,
  }) => {
    await openAgeGroup(page);
    const trigger = ageGroup(page);
    await chooseSelectOption(page, trigger, '40+');
    await trigger.focus();
    for (const key of ['Enter', 'Space', 'ArrowDown', 'ArrowUp']) {
      await page.keyboard.press(key);
      await expect(trigger, key).toHaveAttribute('aria-expanded', 'true');
      await expect(trigger, key).toBeFocused();
      await expectActiveOption(trigger, '40+');
      await page.keyboard.press('Escape');
      await expect(trigger, key).toHaveAttribute('aria-expanded', 'false');
      await expect(trigger, key).toBeFocused();
    }
  });

  test('the arrows, Home, End, and a typed letter move the active option, and Enter chooses it', async ({
    page,
  }) => {
    await openAgeGroup(page);
    const trigger = ageGroup(page);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expectActiveOption(trigger, 'Adult');
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, '30+');
    await page.keyboard.press('End');
    await expectActiveOption(trigger, 'U19');
    await page.keyboard.press('Home');
    await expectActiveOption(trigger, 'Adult');
    await page.keyboard.press('u');
    await expectActiveOption(trigger, 'U6');
    await page.keyboard.press('ArrowUp');
    await expectActiveOption(trigger, '60+');
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(trigger).toHaveText('60+');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
  });

  test('Space chooses the active option and closes, and Escape closes without choosing', async ({
    page,
  }) => {
    await openAgeGroup(page);
    const trigger = ageGroup(page);
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, 'Adult');
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, '30+');
    await page.keyboard.press('Space');
    await expect(trigger).toHaveText('30+');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, '30+');
    await page.keyboard.press('ArrowDown');
    await expectActiveOption(trigger, '35+');
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveText('30+');
    await expect(trigger).toBeFocused();
  });

  test('Tab closes the list without choosing and moves on', async ({ page }) => {
    await openAgeGroup(page);
    const trigger = ageGroup(page);
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press(tabKey(page));
    await expect(trigger).toHaveText('Adult');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).not.toBeFocused();
  });

  test('a choice made offline works, and Create offline shows the offline alert with the choice kept', async ({
    page,
    context,
  }) => {
    await openLeagues(page);
    await page.locator('#name').fill('Sunday Night Sand');
    await chooseChip(chip(page, 'Beach volleyball'));
    await chooseChip(chip(page, '4v4'));
    await page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }).click();
    await context.setOffline(true);
    try {
      await chooseSelectOption(page, ageGroup(page), 'U12');
      await expect(submit(page)).toHaveAttribute('aria-disabled', 'true');
      // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
      await submit(page).click({ force: true });
      await expect(form(page).getByRole('alert')).toContainText(
        "You're offline. Nothing was sent.",
      );
      await expect(ageGroup(page)).toHaveText('U12');
    } finally {
      await context.setOffline(false);
    }
  });

  test('on a phone the open list stays in the viewport, shows the chosen option, and is not covered by the footer', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await openAgeGroup(page);
    await chooseSelectOption(page, ageGroup(page), 'U15');
    await ageGroup(page).focus();
    await page.keyboard.press('Enter');
    const content = page.locator('[data-slot="select-content"]');
    await expectOnScreen(page, content);
    const chosen = selectOption(page, 'U15');
    const [list, row] = await Promise.all([content.boundingBox(), chosen.boundingBox()]);
    expect(row!.y).toBeGreaterThanOrEqual(list!.y);
    expect(row!.y + row!.height).toBeLessThanOrEqual(list!.y + list!.height);
    expect(await checkReflow(page)).toMatchObject({ passed: true });
  });

  test('a press where the list is fading out reaches the page beneath it', async ({ page }) => {
    await openAgeGroup(page);
    await ageGroup(page).click();
    const reached = await selectOption(page, 'U12').evaluate(
      (option: HTMLElement) =>
        new Promise<{ state: string | null; hitList: boolean }>((resolve) => {
          const content = option.closest<HTMLElement>('[data-slot="select-content"]')!;
          const box = option.getBoundingClientRect();
          new MutationObserver((_, observer) => {
            if (content.getAttribute('data-state') !== 'closed') return;
            observer.disconnect();
            const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            resolve({
              state: content.isConnected ? 'closed' : null,
              hitList: Boolean(hit?.closest('.cdk-overlay-container')),
            });
          }).observe(content, { attributeFilter: ['data-state'] });
          option.click();
        }),
    );
    expect(reached).toEqual({ state: 'closed', hitList: false });
    await expect(ageGroup(page)).toHaveText('U12');
  });

  test('passes axe with the list closed and with it open', async ({ page }) => {
    await openAgeGroup(page);
    await expectAccessible(page);
    await ageGroup(page).click();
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
