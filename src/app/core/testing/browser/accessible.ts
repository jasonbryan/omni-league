import axe from 'axe-core';
import { expect, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { setScreen, settleLayout } from './screen';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const REFLOW = { width: 320, height: 800 };
const MOST_TABS_IN_ONE_FIELD = 6;
export const TOUCH_TARGET_PX = 44;
const SUBPIXEL = 1 / 64;
const ROW_END_PX = 4;

const describeElement = (element: Element) =>
  `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''} "${(
    element.getAttribute('aria-label') ??
    element.textContent ??
    ''
  )
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 40)}"`;

export const faceOf = (control: HTMLElement): HTMLElement => control.closest('label') ?? control;

const drawnRing = ({ outlineStyle, outlineWidth, outlineColor, boxShadow }: CSSStyleDeclaration) =>
  `${outlineStyle === 'none' ? 'none' : `${outlineStyle} ${outlineWidth} ${outlineColor}`} ${boxShadow}`;

const ringOf = (control: HTMLElement) =>
  [faceOf(control), ...faceOf(control).querySelectorAll('*')]
    .flatMap((part) => [getComputedStyle(part), getComputedStyle(part, '::after')])
    .map(drawnRing)
    .join('|');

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

async function expectTabWalk(root: HTMLElement, stops: HTMLElement[]): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur();
  const resting = stops.map(ringOf);
  const start = document.createElement('div');
  start.tabIndex = -1;
  const still = document.createElement('style');
  still.textContent = '* { transition: none !important; }';
  root.prepend(start, still);
  start.focus();
  let focused: HTMLElement = start;
  try {
    for (const [index, stop] of stops.entries()) {
      focused = await tabToNext(focused);
      const name = describeElement(stop);
      expect(describeElement(focused), `Tab stop ${index + 1}`).toBe(name);
      expect(focused === stop, `Tab stop ${index + 1} is ${name}`).toBe(true);
      expect(ringOf(focused), `focus ring of ${name}`).not.toBe(resting[index]);
      await vi.waitFor(() =>
        expect(isUncovered(faceOf(focused)), `${name} is in view when focused`).toBe(true),
      );
    }
    focused = await tabToNext(focused);
    const left = !root.contains(focused) || focused === stops[0];
    expect(left ? 'left' : describeElement(focused), 'focus after the last Tab stop').toBe('left');
  } finally {
    start.remove();
    still.remove();
  }
}

export async function expectTabOrder(root: HTMLElement, selectors: string[]): Promise<void> {
  const stops = selectors.map((selector) => {
    const matches = root.querySelectorAll<HTMLElement>(selector);
    expect(matches.length, `elements matching ${selector}`).toBe(1);
    return matches[0];
  });
  await expectTabWalk(root, stops);
}

const isShown = (element: HTMLElement) =>
  element.checkVisibility({ visibilityProperty: true }) && !element.closest('[inert]');

function radioGroupStop(radio: HTMLInputElement): HTMLInputElement {
  const group = [
    ...document.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${radio.name}"]`),
  ].filter(({ form, disabled }) => form === radio.form && !disabled);
  return group.find(({ checked }) => checked) ?? group[0];
}

const controlsOf = (root: HTMLElement) =>
  [
    ...root.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [tabindex="0"]',
    ),
  ].filter(
    (control) =>
      isShown(control) &&
      !control.matches(':disabled, [tabindex="-1"], input[type="hidden"]') &&
      (!(control instanceof HTMLInputElement && control.type === 'radio') ||
        radioGroupStop(control) === control),
  );

export async function expectEveryControlInTabOrder(
  root: HTMLElement,
  inMain: number,
): Promise<void> {
  expect(controlsOf(root.querySelector('main')!).length, 'Tab stops in main').toBe(inMain);
  await expectTabWalk(root, controlsOf(root));
}

const CHECKABLE = '[role="checkbox"], input[type="radio"], input[type="checkbox"]';

const rowOf = (checkable: HTMLElement) =>
  checkable.closest<HTMLElement>('[data-slot="field"][data-orientation="horizontal"], label') ??
  checkable;

function touchTargetOf(control: HTMLElement): HTMLElement {
  if (control.matches(CHECKABLE)) return rowOf(control);
  const stretched = getComputedStyle(control, '::after').position === 'absolute';
  return stretched ? ((control.offsetParent as HTMLElement | null) ?? control) : control;
}

function takesTapOnRow(checkable: HTMLElement): boolean {
  const row = rowOf(checkable);
  row.scrollIntoView({ block: 'center' });
  const { right, top, height } = row.getBoundingClientRect();
  const hit = document.elementFromPoint(right - ROW_END_PX, top + height / 2);
  return hit !== null && (checkable.contains(hit) || hit.closest('label')?.control === checkable);
}

const plainText = (element: Element | null) =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

const isTextLink = (control: HTMLElement) =>
  control.closest('nav[aria-label="Breadcrumb"]') !== null ||
  (getComputedStyle(control).display === 'inline' &&
    plainText(control.parentElement) !== plainText(control));

export function expectTouchTargets(root: HTMLElement): void {
  expect(matchMedia('(pointer: coarse)').matches, 'the screen is a touch screen').toBe(true);
  const small = controlsOf(root)
    .filter((control) => !isTextLink(control))
    .map((control) => ({ control, box: touchTargetOf(control).getBoundingClientRect() }))
    .filter(({ box }) => box.width > 1 && box.height > 1)
    .filter(({ box }) => Math.min(box.width, box.height) + SUBPIXEL < TOUCH_TARGET_PX)
    .map(({ control, box }) => `${describeElement(control)} ${box.width}x${box.height}`);
  expect(small, `controls under ${TOUCH_TARGET_PX}px`).toEqual([]);
  const deaf = [...root.querySelectorAll<HTMLElement>(CHECKABLE)]
    .filter((checkable) => isShown(rowOf(checkable)) && !takesTapOnRow(checkable))
    .map(describeElement);
  expect(deaf, 'check boxes and radio buttons whose row takes no tap').toEqual([]);
}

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
