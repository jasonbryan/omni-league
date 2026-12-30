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

const SIZES = [
  { size: '320px', screen: { width: 320, height: 640 }, isTouch: true },
  { size: '360px', screen: PHONE, isTouch: true },
  { size: '1280px', screen: DESKTOP, isTouch: false },
];
const DIALOG = '[role="dialog"]';
const CONFIRM = '[role="alertdialog"]';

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
      const dialog = await press('Remove from staff', panel, CONFIRM);
      await expectFits(dialog, isTouch);
    });

    it('the invite panel fits', async () => {
      await expectFits(await press('priya.nair@example.com', root, DIALOG), isTouch);
    });
  });
});
