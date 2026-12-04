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

export const DEMO_GUARDIAN_NAME = 'Demo Guardian';
export const DEMO_EMAIL_LENGTH = 30;

/** Every hex digit but `1` and `f`, which are narrow enough in Inter to take the line under 340px. */
const WIDE_HEX_DIGITS = '023456789abcde';

/** A guardian line as wide as the demo data's: "Demo Guardian" and a 30-character email. */
export async function seedDemoWidthGuardian(): Promise<TestUser> {
  const runId = Array.from(
    randomBytes(8),
    (byte) => WIDE_HEX_DIGITS[byte % WIDE_HEX_DIGITS.length],
  ).join('');
  const email = `guardian.${runId}@example.test`;
  if (email.length !== DEMO_EMAIL_LENGTH) {
    throw new Error(
      `The demo-width email has ${email.length} characters, not ${DEMO_EMAIL_LENGTH}.`,
    );
  }
  return seedUser({ ...newUser('Guardian'), name: DEMO_GUARDIAN_NAME, email });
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

export const ENTRY_ROWS = 'tbody tr:not([data-slot="detail-row"])';

export function detailRowAfter(entryRow: Locator): Locator {
  return entryRow.locator('xpath=following-sibling::tr[1][@data-slot="detail-row"]');
}

/** The width of an element's text, not of its box. */
export function waitlistLineWidth(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  });
}

/** An entry runs from its row's top to the bottom of its detail row, or of its own row when it has none. */
export function waitlistEntryExtent(entryRow: Locator) {
  return entryRow.evaluate((row) => {
    const next = row.nextElementSibling;
    const last = next?.getAttribute('data-slot') === 'detail-row' ? next : row;
    const { top } = row.getBoundingClientRect();
    const promote = row.querySelector('td:last-child')!.getBoundingClientRect();
    const button = row.querySelector('button')?.getBoundingClientRect();
    return {
      top,
      bottom: last.getBoundingClientRect().bottom,
      height: last.getBoundingClientRect().bottom - top,
      rowHeight: row.getBoundingClientRect().height,
      detailHeight: last === row ? null : last.getBoundingClientRect().height,
      promote: { x: promote.x, top: promote.top, height: promote.height },
      button: button ? { top: button.top, bottom: button.bottom } : null,
    };
  });
}

const TABLE_ROLES = new Set(['row', 'rowheader', 'cell', 'button']);

/** The table roles of an accessibility snapshot, in order and nesting, without their names or text. */
export async function ariaTableShape(target: Locator): Promise<string[]> {
  return (await target.ariaSnapshot()).split('\n').flatMap((line) => {
    const [, indent, role] = /^(\s*)- '?([\w-]+)/.exec(line) ?? [];
    return role !== undefined && TABLE_ROLES.has(role) ? [`${indent}- ${role}`] : [];
  });
}
