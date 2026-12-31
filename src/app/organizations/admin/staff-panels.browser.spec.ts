import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import { expectNoAxeViolations, expectTouchTargets } from '../../core/testing/browser/accessible';
import { openScreen } from '../../core/testing/browser/open-screen';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { screenNamed } from '../../testing/screens/screen-list';
import { MEMBERS } from './testing/staff-fixtures';
import { clearOverlays, LIST_MEMBERS, openStaff } from './testing/staff-page';

const SIZES = [
  { size: '320px', screen: { width: 320, height: 640 }, isTouch: true },
  { size: '360px', screen: PHONE, isTouch: true },
  { size: '1280px', screen: DESKTOP, isTouch: false },
];
const DIALOG = '[role="dialog"]';
const CONFIRM = '[role="alertdialog"]';
const TARGET_PX = 44;

/** A role is as high as its label and description, or as a touch target. */
function expectTightRoles(panel: HTMLElement, count: number) {
  const roles = [...panel.querySelectorAll('hlm-radio-group > [data-slot="field"]')];
  expect(roles).toHaveLength(count);
  for (const role of roles) {
    const words = role.querySelector('[data-slot="field-content"]')!.getBoundingClientRect();
    const { height } = role.getBoundingClientRect();
    expect(height).toBeLessThanOrEqual(Math.max(words.height, TARGET_PX) + 1);
  }
}

/** On touch each row is a whole target, so the rows need no gap between them. */
function expectAssignmentRows(panel: HTMLElement, isTouch: boolean) {
  const groups = [...panel.querySelectorAll('app-staff-assignment-picker fieldset')].map((group) =>
    [...group.querySelectorAll('[data-slot="field"]')].map((row) => row.getBoundingClientRect()),
  );
  const gaps = groups.flatMap((rows) =>
    rows.slice(1).map(({ top }, index) => Math.round(top) - Math.round(rows[index].bottom)),
  );
  expect(gaps.length).toBeGreaterThan(0);
  expect(new Set(gaps)).toEqual(new Set([isTouch ? 0 : 12]));
}

describe('AdminStaff on a screen', () => {
  let root: HTMLElement;

  const buttonNamed = (name: string, inside: ParentNode = document) =>
    [...inside.querySelectorAll<HTMLElement>('button')].find((button) =>
      button.textContent.includes(name),
    )!;

  async function press(name: string, inside: ParentNode, opens: string): Promise<HTMLElement> {
    await userEvent.click(buttonNamed(name, inside));
    await vi.waitFor(() => expect(document.querySelector(opens)).not.toBeNull());
    await settleLayout();
    return document.querySelector<HTMLElement>(opens)!;
  }

  async function expectFits(part: HTMLElement, isTouch: boolean) {
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
    const wide = [part, ...part.querySelectorAll<HTMLElement>('*')].filter((element) => {
      const { overflowX } = getComputedStyle(element);
      return overflowX !== 'visible' && overflowX !== 'hidden'
        ? element.scrollWidth > element.clientWidth
        : element.getBoundingClientRect().right > innerWidth + 1;
    });
    expect(wide.map(({ tagName, className }) => `${tagName} ${className}`)).toEqual([]);
    await expectNoAxeViolations(part);
    if (isTouch) expectTouchTargets(part);
  }

  describe.each(SIZES)('at $size', ({ screen, isTouch }) => {
    beforeEach(async () => {
      await setScreen(screen);
      if (isTouch) await useTouch();
      root = await openScreen(screenNamed('the admin staff tab'));
      await settleLayout();
    });

    it('the lists fit, and each row is one target as wide as its card', async () => {
      const main = root.querySelector<HTMLElement>('main')!;
      await expectFits(main, isTouch);
      for (const row of main.querySelectorAll<HTMLElement>('[data-row]')) {
        const { height, width } = row.getBoundingClientRect();
        expect(height).toBeGreaterThanOrEqual(44);
        expect(width).toBe(row.closest('ul')!.getBoundingClientRect().width);
      }
    });

    it('the member panel and the question before a removal fit', async () => {
      const panel = await press('Priya Natarajan', root, DIALOG);
      await expectFits(panel, isTouch);
      expectTightRoles(panel, 4);
      expectAssignmentRows(panel, isTouch);
      const dialog = await press('Remove from staff', panel, CONFIRM);
      await expectFits(dialog, isTouch);
    });

    it('the invite panel and the question before a revoke fit', async () => {
      const panel = await press('priya.nair@example.com', root, DIALOG);
      await expectFits(panel, isTouch);
      await expectFits(await press('Revoke invite', panel, CONFIRM), isTouch);
    });

    it('the panel that invites someone fits', async () => {
      const panel = await press('Invite staff', root, DIALOG);
      await expectFits(panel, isTouch);
      expectTightRoles(panel, 3);
    });
  });

  it('a summary fills its line on a phone, and is balanced beside the name on a desktop', async () => {
    root = await openScreen(screenNamed('the admin staff tab'));
    const summary = root.querySelector('[data-slot="row-summary"]')!;
    const wrap = () => getComputedStyle(summary).getPropertyValue('text-wrap-style');
    await setScreen(PHONE);
    expect(wrap()).toBe('auto');
    await setScreen(DESKTOP);
    expect(wrap()).toBe('balance');
  });

  describe('a removal that fails after Back, in a long list on a phone', () => {
    const LAST = 'mem_15';
    const MANY = Array.from({ length: 15 }, (_, index) => ({
      ...MEMBERS[2],
      ...{ membershipId: `mem_${index + 1}`, name: `Person ${index + 1}` },
    }));

    afterEach(clearOverlays);

    it.each([
      ['with focus back on the row', true],
      ['at once', false],
    ])('brings its alert into view, %s', async (_, isLater) => {
      await setScreen(PHONE);
      const o = await openStaff({ lists: { [LIST_MEMBERS]: MANY } });
      await o.press(o.row(LAST));
      await settleLayout();
      await o.press(o.button('Remove from staff', o.find(DIALOG)!));
      await settleLayout();
      await o.press(o.button('Remove from staff', o.find(CONFIRM)!));
      TestBed.inject(Location).back();
      if (isLater) await vi.waitFor(() => expect(document.activeElement).toBe(o.row(LAST)));
      o.call(0).reject(new ConvexError({ code: 'roleChanged' }));
      await vi.waitFor(() =>
        expect(document.activeElement?.textContent).toContain('Person 15 could not be removed.'),
      );
      await settleLayout();
      const alert = document.activeElement!;
      expect(alert.getAttribute('role')).toBe('alert');
      const { top, bottom } = alert.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(innerHeight);
    });
  });
});
