import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { MAX_MINOR_NAME_LENGTH } from '../../convex/lib/minorName';
import { MAX_USER_NAME_LENGTH } from '../../convex/lib/userName';
import { newUser, seedUser, type TestUser } from './users';

export const LIMIT_MINOR_NAME = 'Christopher Montgomery-Li';
export const LIMIT_GUARDIAN_NAME = 'Elizabeth Rodriguez-Smith';
export const LIMIT_EMAIL_LENGTH = 40;

/** A minor at the longest name the waitlist is built for: a 25-character name, with a guardian whose name is 25 characters and email 40. */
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

/** A minor and a guardian at the longest names the server accepts. */
export async function seedMaxGuardian(): Promise<TestUser> {
  return seedUser({ ...newUser('Guardian'), name: MAX_GUARDIAN_NAME });
}

/** The edge of the pinned column shows where the column starts, so the text under it reads as covered. */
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

/** The region at `scrollLeft` 0 and in view, which is where a desktop reader first sees it. */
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
