import { describe, expect, test } from 'vitest';
import {
  DEFAULT_DAILY_LIMIT,
  authEmailMode,
  crossesMonthlyWarning,
  eventStatus,
  nextUtcMidnight,
  outranks,
  parseDailyLimit,
  previousUtcDay,
  recipientHash,
  suppressionReason,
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

describe('previousUtcDay', () => {
  test('is the whole UTC day before the one that holds now', () => {
    expect(previousUtcDay(Date.UTC(2026, 11, 7, 0, 15))).toEqual({
      utcDate: '2026-12-06',
      start: Date.UTC(2026, 11, 6),
      end: Date.UTC(2026, 11, 7),
    });
  });

  test('crosses a month and a year boundary', () => {
    expect(previousUtcDay(Date.UTC(2027, 0, 1, 0, 15)).utcDate).toBe('2026-12-31');
    expect(previousUtcDay(Date.UTC(2026, 2, 1, 0, 15)).utcDate).toBe('2026-02-28');
  });
});

describe('outranks', () => {
  const order = ['queued', 'sent', 'delivery_delayed', 'delivered'] as const;

  test.each(
    order.flatMap((current, index) => order.slice(index + 1).map((next) => [next, current])),
  )('%s replaces %s', (next, current) => {
    expect(outranks(next, current)).toBe(true);
    expect(outranks(current, next)).toBe(false);
  });

  test.each(['bounced', 'complained', 'failed'] as const)(
    '%s replaces every earlier status and is replaced by none',
    (final) => {
      for (const earlier of order) {
        expect(outranks(final, earlier)).toBe(true);
        expect(outranks(earlier, final)).toBe(false);
      }
    },
  );

  test('the first of bounced, complained, and failed stays', () => {
    for (const current of ['bounced', 'complained', 'failed'] as const) {
      for (const next of ['bounced', 'complained', 'failed'] as const) {
        expect(outranks(next, current)).toBe(false);
      }
    }
  });

  test.each([
    'skipped_limited',
    'skipped_capped',
    'skipped_suppressed',
    'failed_config',
    'suppressed',
  ] as const)('nothing replaces %s, which no event can reach', (current) => {
    expect(outranks('failed', current)).toBe(false);
  });
});

describe('eventStatus', () => {
  test.each([
    ['email.sent', 'sent'],
    ['email.delivered', 'delivered'],
    ['email.delivery_delayed', 'delivery_delayed'],
    ['email.bounced', 'bounced'],
    ['email.complained', 'complained'],
    ['email.failed', 'failed'],
  ] as const)('%s sets %s', (type, status) => {
    expect(eventStatus(type)).toBe(status);
  });

  test.each(['email.opened', 'email.clicked'] as const)('%s sets nothing', (type) => {
    expect(eventStatus(type)).toBeNull();
  });
});

describe('suppressionReason', () => {
  test.each(['Permanent', 'permanent', 'PERMANENT'])(
    'a %s bounce suppresses as bounced',
    (type) => {
      expect(suppressionReason('email.bounced', type)).toBe('bounced');
    },
  );

  test.each(['Transient', 'Undetermined', 'Temporary', ''])(
    'a %j bounce suppresses nothing',
    (type) => {
      expect(suppressionReason('email.bounced', type)).toBeNull();
    },
  );

  test('a complaint suppresses as complained', () => {
    expect(suppressionReason('email.complained', undefined)).toBe('complained');
  });

  test.each(['email.sent', 'email.delivered', 'email.delivery_delayed', 'email.failed'] as const)(
    '%s suppresses nothing',
    (type) => {
      expect(suppressionReason(type, undefined)).toBeNull();
    },
  );
});

describe('crossesMonthlyWarning', () => {
  test('is true on the day the month-to-date count first reaches 2,400', () => {
    expect(crossesMonthlyWarning(2400, 90)).toBe(true);
    expect(crossesMonthlyWarning(2450, 90)).toBe(true);
  });

  test('is false before 2,400 and on later days', () => {
    expect(crossesMonthlyWarning(2399, 90)).toBe(false);
    expect(crossesMonthlyWarning(2490, 90)).toBe(false);
    expect(crossesMonthlyWarning(2400, 0)).toBe(false);
  });
});
