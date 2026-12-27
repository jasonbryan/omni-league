import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from '../lib/previewOrigin';
import { paymentsAvailability } from './availability';

const ACTIVE = { status: 'active' } as const;

beforeEach(() => {
  for (const name of [
    'IS_TEST',
    'STRIPE_SECRET_KEY',
    'PREVIEW_ORIGIN_PATTERN',
    'SITE_URL',
    'AUTH_EMAIL_DISABLED',
  ]) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function expectFollowsTheAccount() {
  expect(paymentsAvailability(ACTIVE)).toBe('available');
  expect(paymentsAvailability(null)).toBe('unavailable');
  for (const status of ['creating', 'onboarding', 'restricted'] as const) {
    expect(paymentsAvailability({ status })).toBe('unavailable');
  }
}

describe('paymentsAvailability', () => {
  test.each([
    ['IS_TEST', 'true'],
    ['STRIPE_SECRET_KEY', 'sk_test_fixture'],
  ])('follows the account with %s set', (name, value) => {
    vi.stubEnv(name, value);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);

    expectFollowsTheAccount();
  });

  test('follows the account on staging with no key', () => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    vi.stubEnv('SITE_URL', STAGING_ORIGIN);
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');

    expectFollowsTheAccount();
  });

  test('is not configured on a preview with no key, whatever the account', () => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);

    expect(paymentsAvailability(ACTIVE)).toBe('not_configured');
    expect(paymentsAvailability(null)).toBe('not_configured');
  });

  test('is unavailable with no key anywhere else, so production never reads as not configured', () => {
    for (const pattern of [undefined, '^https://example.test$']) {
      vi.stubEnv('PREVIEW_ORIGIN_PATTERN', pattern);
      expect(paymentsAvailability(ACTIVE)).toBe('unavailable');
    }
  });
});
