import { verificationToken } from './testing/token';
import { isPastExpiry, readVerificationClaims } from './verification-token';
import {
  MAX_VERIFICATION_TOKEN_LENGTH,
  isVerificationTokenShape,
} from './verification-token-store';

describe('readVerificationClaims', () => {
  it('reads the email and exp of the payload', () => {
    expect(readVerificationClaims(verificationToken('maya@example.com', 1_800_000_000))).toEqual({
      email: 'maya@example.com',
      exp: 1_800_000_000,
    });
  });

  it.each([
    ['no payload part', 'abc'],
    ['a payload that is not base64url JSON', 'a.!!!.c'],
    ['a payload with no email', `a.${btoa(JSON.stringify({ exp: 1 }))}.c`],
    ['a payload with no exp', `a.${btoa(JSON.stringify({ email: 'x@example.com' }))}.c`],
    ['a JSON array payload', `a.${btoa('[1]')}.c`],
  ])('answers null for %s', (_, token) => {
    expect(readVerificationClaims(token)).toBeNull();
  });

  it('is past expiry from exp on', () => {
    const claims = { email: 'x@example.com', exp: 100 };
    expect(isPastExpiry(claims, 99_999)).toBe(false);
    expect(isPastExpiry(claims, 100_000)).toBe(true);
  });
});

describe('isVerificationTokenShape', () => {
  it('accepts three base64url parts up to the length cap', () => {
    expect(isVerificationTokenShape('aA0-_.bB1.cC2')).toBe(true);
    const long = `a.${'b'.repeat(MAX_VERIFICATION_TOKEN_LENGTH - 4)}.c`;
    expect(long).toHaveLength(MAX_VERIFICATION_TOKEN_LENGTH);
    expect(isVerificationTokenShape(long)).toBe(true);
    expect(isVerificationTokenShape(`${long}c`)).toBe(false);
  });

  it.each(['', 'a.b', 'a.b.c.d', 'a.b.c=', 'a.b+c.d', 'a..c', '<script>.b.c'])(
    'refuses %j',
    (raw) => {
      expect(isVerificationTokenShape(raw)).toBe(false);
    },
  );
});
