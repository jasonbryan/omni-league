/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from './_generated/api';
import schema from './schema';
import { modules } from './test.setup';

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  resendTest.register(t, 'resend');
  return t;
}

type T = ReturnType<typeof setup>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function seedAuthEmailRows(t: T) {
  await t.run(async (ctx) => {
    await ctx.db.insert('testEmailOutbox', {
      kind: 'verify-email',
      to: 'first@example.com',
      url: 'https://example.convex.site/first',
      createdAt: NOW,
    });
    await ctx.db.insert('testEmailOutbox', {
      kind: 'reset-password',
      to: 'second@example.com',
      url: 'https://example.convex.site/second',
      createdAt: NOW + 1,
    });
    await ctx.db.insert('authEmailSends', {
      kind: 'verify-email',
      recipientHash: 'hash',
      status: 'queued',
      countsTowardLimits: true,
      createdAt: NOW,
    });
    await ctx.db.insert('authEmailSuppressions', {
      recipientHash: 'hash',
      reason: 'bounced',
      createdAt: NOW,
    });
    await ctx.db.insert('authEmailDailyCounts', { utcDate: '2026-12-06', count: 1 });
  });
}

describe('testing:readOutbox', () => {
  test('returns only the rows for the address it is given, under IS_TEST', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const t = setup();
    await seedAuthEmailRows(t);
    expect(await t.query(internal.testing.readOutbox, { to: 'second@example.com' })).toEqual([
      {
        kind: 'reset-password',
        to: 'second@example.com',
        url: 'https://example.convex.site/second',
        createdAt: NOW + 1,
      },
    ]);
    expect(
      await t.query(internal.testing.readOutbox, {
        to: 'first@example.com',
        kind: 'reset-password',
      }),
    ).toEqual([]);
  });

  test('returns what enqueue wrote under IS_TEST', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const t = setup();
    await t.mutation(internal.authEmail.enqueue, {
      kind: 'verify-email',
      to: 'player@example.com',
      url: 'https://example.convex.site/api/auth/verify-email?token=t&callbackURL=%2F',
    });
    expect(await t.query(internal.testing.readOutbox, { to: 'player@example.com' })).toEqual([
      {
        kind: 'verify-email',
        to: 'player@example.com',
        url: 'https://example.convex.site/api/auth/verify-email?token=t&callbackURL=%2F',
        createdAt: NOW,
      },
    ]);
  });

  test.each([
    ['unset', undefined],
    ['"false"', 'false'],
    ['"TRUE"', 'TRUE'],
  ])('throws with IS_TEST %s', async (_, value) => {
    vi.stubEnv('IS_TEST', value);
    const t = setup();
    await seedAuthEmailRows(t);
    await expect(t.query(internal.testing.readOutbox, { to: 'first@example.com' })).rejects.toThrow(
      /IS_TEST/,
    );
  });
});

describe('testing:reset', () => {
  test('clears the outbox and the authEmail tables', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const t = setup();
    await seedAuthEmailRows(t);
    await t.action(internal.testing.reset, {});
    const counts = await t.run(async (ctx) => ({
      testEmailOutbox: (await ctx.db.query('testEmailOutbox').collect()).length,
      authEmailSends: (await ctx.db.query('authEmailSends').collect()).length,
      authEmailSuppressions: (await ctx.db.query('authEmailSuppressions').collect()).length,
      authEmailDailyCounts: (await ctx.db.query('authEmailDailyCounts').collect()).length,
    }));
    expect(counts).toEqual({
      testEmailOutbox: 0,
      authEmailSends: 0,
      authEmailSuppressions: 0,
      authEmailDailyCounts: 0,
    });
  });
});
