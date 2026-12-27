/**
 * Every test runs once, on a phone. A test of something only a desktop shows passes `DESKTOP`, and
 * runs on a desktop instead.
 *
 * Imported by `playwright.config.ts`, so it imports nothing from `@playwright/test`.
 */
const DESKTOP_TAG = '@desktop';
const DESKTOP_PROJECT = 'chromium-desktop';

export const DESKTOP = { tag: DESKTOP_TAG } as const;

export function projectFilter(name: string): { grep: RegExp } | { grepInvert: RegExp } {
  const tag = new RegExp(`${DESKTOP_TAG}\\b`);
  return name === DESKTOP_PROJECT ? { grep: tag } : { grepInvert: tag };
}
