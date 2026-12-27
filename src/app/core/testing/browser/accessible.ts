import axe from 'axe-core';
import { expect } from 'vitest';
import { userEvent } from 'vitest/browser';
import { setScreen, settleLayout } from './screen';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const REFLOW = { width: 320, height: 800 };
const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]';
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

/** One radio group is one Tab stop: its checked radio, or its first. */
function isGroupStop(radio: HTMLInputElement): boolean {
  const group = [
    ...(radio.form ?? document).querySelectorAll<HTMLInputElement>(
      `input[type="radio"][name="${CSS.escape(radio.name)}"]`,
    ),
  ];
  return radio === (group.find((candidate) => candidate.checked) ?? group[0]);
}

function tabStops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert]') &&
      element.checkVisibility({ visibilityProperty: true }) &&
      !(
        element instanceof HTMLInputElement &&
        element.type === 'radio' &&
        element.name &&
        !isGroupStop(element)
      ),
  );
}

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

/** Tabs from the top: every stop in DOM order (2.4.3), with a focus ring (2.4.7), uncovered (2.4.11). */
export async function expectTabOrder(root: HTMLElement): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur();
  const stops = tabStops(root);
  const resting = new Map(stops.map((stop) => [stop, ringOf(stop)]));
  const start = document.createElement('div');
  start.tabIndex = -1;
  root.prepend(start);
  start.focus();
  const failures: string[] = [];
  const order: string[] = [];
  let focused: HTMLElement = start;
  for (const expected of stops) {
    focused = await tabToNext(focused);
    order.push(describeElement(focused));
    if (focused !== expected) break;
    if (ringOf(focused) === resting.get(focused)) {
      failures.push(`no focus ring: ${describeElement(focused)}`);
    }
    if (!isUncovered(faceOf(focused))) failures.push(`covered: ${describeElement(focused)}`);
  }
  start.remove();
  expect(order, 'Tab order').toEqual(stops.map(describeElement));
  expect(failures, 'focused controls').toEqual([]);
}

/** No horizontal scroll at 320px (1.4.10). Leaves the screen at that width. */
export async function expectReflow(): Promise<void> {
  await setScreen(REFLOW);
  await settleLayout();
  const { scrollWidth, clientWidth } = document.documentElement;
  expect(scrollWidth, 'content width at 320px').toBeLessThanOrEqual(clientWidth);
}

export async function expectAccessible(root: HTMLElement): Promise<void> {
  await expectNoAxeViolations(root);
  await expectTabOrder(root);
  await expectReflow();
}
