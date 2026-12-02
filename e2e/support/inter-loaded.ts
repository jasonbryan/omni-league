import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * `load` fires before the `.woff2` arrives, and the fallback font wraps text differently, so a box
 * read before Inter loads moves when it lands. `fonts.load` resolves at once when no face matches,
 * so the loaded face is asserted too. It works on a page with JavaScript off.
 */
export async function interLoaded(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.load('16px "Inter Variable"'));
  expect(
    await page.evaluate(() =>
      [...document.fonts].some(
        (face) => face.family.includes('Inter Variable') && face.status === 'loaded',
      ),
    ),
  ).toBe(true);
}
