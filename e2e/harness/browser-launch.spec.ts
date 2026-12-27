import { chromiumExecutable, CLOUD_SESSION_CHROMIUM } from '../support/env';
import { expect, test } from '../support/fixtures';

const PINNED = '/browsers/pinned/chrome';

test.describe('the browser a run launches', () => {
  test('keeps the pinned Chromium wherever it is installed', () => {
    expect(chromiumExecutable({ pinned: PINNED, exists: () => true })).toBeUndefined();
  });

  test('takes the session Chromium only when the pinned one is missing', () => {
    const only = (path: string) => (candidate: string) => candidate === path;
    expect(chromiumExecutable({ pinned: PINNED, exists: only(CLOUD_SESSION_CHROMIUM) })).toBe(
      CLOUD_SESSION_CHROMIUM,
    );
    expect(chromiumExecutable({ pinned: PINNED, exists: () => false })).toBeUndefined();
  });
});
