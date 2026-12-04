import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { MAX_MINOR_NAME_LENGTH } from '../../convex/lib/minorName';
import { MAX_USER_NAME_LENGTH } from '../../convex/lib/userName';
import { newUser, seedUser, type TestUser } from './users';

export const LIMIT_MINOR_NAME = 'Christopher Montgomery-Li';
export const LIMIT_GUARDIAN_NAME = 'Elizabeth Rodriguez-Smith';
export const LIMIT_EMAIL_LENGTH = 40;

/** The bound real guardian lines meet: a 25-character guardian name and a 40-character email. */
export async function seedLimitGuardian(): Promise<TestUser> {
  const runId = randomBytes(4).toString('hex');
  return seedUser({
    ...newUser('Guardian'),
    name: LIMIT_GUARDIAN_NAME,
    email: `elizabeth.rodrigue.${runId}@example.test`,
  });
}

export const MAX_MINOR_NAME =
  'Bartholomew Maximilian Alexander Montgomery-Wolfeschlegelsteinhausen'.slice(
    0,
    MAX_MINOR_NAME_LENGTH,
  );
export const MAX_GUARDIAN_NAME = 'Elizabeth Rodriguez-Smith '
  .repeat(4)
  .slice(0, MAX_USER_NAME_LENGTH);

export async function seedMaxGuardian(): Promise<TestUser> {
  return seedUser({ ...newUser('Guardian'), name: MAX_GUARDIAN_NAME });
}

export async function pinnedEdge(cell: Locator) {
  return cell.evaluate((element) => {
    const edge = getComputedStyle(element, '::before');
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--border)';
    document.body.append(probe);
    const border = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      position: edge.position,
      top: edge.top,
      bottom: edge.bottom,
      insetInlineStart: edge.insetInlineStart,
      width: edge.width,
      hasContent: edge.content !== 'none' && edge.content !== 'normal',
      backgroundIsBorder: edge.backgroundColor === border,
    };
  });
}

export const PINNED_EDGE = {
  position: 'absolute',
  top: '0px',
  bottom: '0px',
  insetInlineStart: '0px',
  width: '1px',
  hasContent: true,
  backgroundIsBorder: true,
} as const;

export async function showFromStart(region: Locator): Promise<void> {
  await region.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
    element.scrollLeft = 0;
  });
}

/**
 * Whether the first line of the text in `target` is uncovered: `elementFromPoint` at 2px inside each
 * end of the text, at its middle height, returns `target` or its cell.
 */
export function isUncovered(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
    });
    const range = document.createRange();
    range.selectNodeContents(walker.nextNode() ?? element);
    const line = range.getClientRects()[0] ?? element.getBoundingClientRect();
    const cell = element.closest('td, th') ?? element;
    return [line.left + 2, line.right - 2].every((x) => {
      const hit = document.elementFromPoint(x, line.top + line.height / 2);
      return hit !== null && (element.contains(hit) || cell.contains(hit));
    });
  });
}

export async function scrollsInsideItsRegion(region: Locator): Promise<boolean> {
  return region.evaluate((element) => element.scrollWidth > element.clientWidth);
}

export async function isCoarsePointer(page: Page): Promise<boolean> {
  return page.evaluate(() => matchMedia('(pointer: coarse)').matches);
}
