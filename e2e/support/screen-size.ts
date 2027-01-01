const DESKTOP_TAG = '@desktop';
const DESKTOP_PROJECT = 'chromium-desktop';

export const DESKTOP = { tag: DESKTOP_TAG } as const;

export function projectFilter(name: string): { grep: RegExp } | { grepInvert: RegExp } {
  const tag = new RegExp(`${DESKTOP_TAG}\\b`);
  return name === DESKTOP_PROJECT ? { grep: tag } : { grepInvert: tag };
}
