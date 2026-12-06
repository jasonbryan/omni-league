import { describe, expect, test } from 'vitest';
import {
  DEFAULT_DAILY_LIMIT,
  authEmailMode,
  nextUtcMidnight,
  parseDailyLimit,
  recipientHash,
  utcDay,
} from './authEmail';

describe('recipientHash', () => {
  test('is the hex SHA-256 of the trimmed, lower-cased address', async () => {
    // printf 'player@example.com' | shasum -a 256
    const expected = '46b06dcd1ce7d8bdf29ce2677575bd21fd7b3879416d5b810dcc78b77e932b02';
    expect(await recipientHash('player@example.com')).toBe(expected);
    expect(await recipientHash(' Player@Example.COM ')).toBe(expected);
  });

  test('differs for different addresses', async () => {
    expect(await recipientHash('a@example.com')).not.toBe(await recipientHash('b@example.com'));
  });
});

describe('parseDailyLimit', () => {
  test('is 95 and valid when unset', () => {
    expect(parseDailyLimit(undefined)).toEqual({ limit: DEFAULT_DAILY_LIMIT, valid: true });
    expect(DEFAULT_DAILY_LIMIT).toBe(95);
  });

  test.each([
    ['1', 1],
    ['2000', 2000],
  ])('reads %s as %d', (raw, limit) => {
    expect(parseDailyLimit(raw)).toEqual({ limit, valid: true });
  });

  test.each(['abc', '0', '-5', '9.5', '', ' 5', '1e3', '0x10'])(
    'falls back to 95 for %j and marks it invalid',
    (raw) => {
      expect(parseDailyLimit(raw)).toEqual({ limit: DEFAULT_DAILY_LIMIT, valid: false });
    },
  );
});

describe('authEmailMode', () => {
  test.each([
    [undefined, 'enabled'],
    ['true', 'disabled'],
    ['yes', 'invalid'],
    ['TRUE', 'invalid'],
    ['true ', 'invalid'],
    ['', 'invalid'],
    ['false', 'invalid'],
  ] as const)('%j is %s', (raw, mode) => {
    expect(authEmailMode(raw)).toBe(mode);
  });
});

describe('UTC day', () => {
  test('changes at 00:00 UTC', () => {
    expect(utcDay(Date.UTC(2026, 11, 6, 23, 59, 59, 999))).toBe('2026-12-06');
    expect(utcDay(Date.UTC(2026, 11, 7, 0, 0, 0, 0))).toBe('2026-12-07');
  });

  test('the next midnight is the start of the next UTC day', () => {
    expect(nextUtcMidnight(Date.UTC(2026, 11, 6, 15, 30))).toBe(Date.UTC(2026, 11, 7));
    expect(nextUtcMidnight(Date.UTC(2026, 11, 7))).toBe(Date.UTC(2026, 11, 8));
  });
});
