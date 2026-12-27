import axe from 'axe-core';
import { expect } from 'vitest';
import { userEvent } from 'vitest/browser';
import { setScreen, settleLayout } from './screen';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const REFLOW = { width: 320, height: 800 };
// A date or time field takes one Tab for each of its parts and one for its picker button.
const MOST_TABS_IN_ONE_FIELD = 6;

const describeElement = (element: Element) =>
  `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''} "${(
    element.getAttribute('aria-label') ??
    element.textContent ??
    ''
  )
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 40)}"`;

/** A chip's radio is visually hidden: its label is what the user sees. */
export const faceOf = (control: HTMLElement): HTMLElement => control.closest('label') ?? control;

const ringOf = (control: HTMLElement) =>
  [faceOf(control), ...faceOf(control).querySelectorAll('*')]
    .map((part) => {
      const style = getComputedStyle(part);
      return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} ${style.boxShadow}`;
    })
    .join('|');

/** Whether the centre of any of the element's line boxes is on screen with nothing over it. */
export function isUncovered(element: HTMLElement): boolean {
  return [element.getBoundingClientRect(), ...element.getClientRects()].some((box) => {
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit !== null && element.contains(hit);
  });
}

async function tabToNext(from: Element | null): Promise<HTMLElement> {
  for (let press = 0; press < MOST_TABS_IN_ONE_FIELD; press++) {
    await userEvent.tab();
    if (document.activeElement !== from) break;
  }
  await settleLayout();
  return document.activeElement as HTMLElement;
}

export async function expectNoAxeViolations(root: HTMLElement): Promise<void> {
  const { violations } = await axe.run(root, { runOnly: AXE_TAGS });
  expect(
    violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(', ')}`),
    'axe violations',
  ).toEqual([]);
}

/**
 * Tabs from the top through the stops the test names, one selector each: in that order with no
 * other stop (2.4.3), each with a focus ring (2.4.7) and uncovered (2.4.11), then out of the page (2.1.2).
 */
export async function expectTabOrder(root: HTMLElement, selectors: string[]): Promise<void> {
  const stops = selectors.map((selector) => {
    const matches = root.querySelectorAll<HTMLElement>(selector);
    expect(matches.length, `elements matching ${selector}`).toBe(1);
    return matches[0];
  });
  (document.activeElement as HTMLElement | null)?.blur();
  const resting = stops.map(ringOf);
  const start = document.createElement('div');
  start.tabIndex = -1;
  root.prepend(start);
  start.focus();
  let focused: HTMLElement = start;
  try {
    for (const [index, stop] of stops.entries()) {
      focused = await tabToNext(focused);
      const selector = selectors[index];
      expect(describeElement(focused), `Tab stop ${index + 1}, ${selector}`).toBe(
        describeElement(stop),
      );
      expect(focused === stop, `Tab stop ${index + 1} is ${selector}`).toBe(true);
      expect(ringOf(focused), `focus ring of ${selector}`).not.toBe(resting[index]);
      expect(isUncovered(faceOf(focused)), `${selector} is in view when focused`).toBe(true);
    }
    focused = await tabToNext(focused);
    expect(
      root.contains(focused) ? describeElement(focused) : 'outside',
      'focus after the last Tab stop',
    ).toBe('outside');
  } finally {
    start.remove();
  }
}

/** No horizontal scroll at 320px (1.4.10). Leaves the screen at that width. */
export async function expectReflow(): Promise<void> {
  await setScreen(REFLOW);
  await settleLayout();
  const { scrollWidth, clientWidth } = document.documentElement;
  expect(scrollWidth, 'content width at 320px').toBeLessThanOrEqual(clientWidth);
}

export async function expectAccessible(root: HTMLElement, tabStops: string[]): Promise<void> {
  await expectNoAxeViolations(root);
  await expectTabOrder(root, tabStops);
  await expectReflow();
}
