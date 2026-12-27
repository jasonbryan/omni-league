/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import schema from './schema';
import { modules } from './test.setup';

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert('users', { authUserId: 'auth-a', name: 'A', adultConfirmedAt: 0 });
    await ctx.db.insert('users', { authUserId: 'auth-b', name: 'B', adultConfirmedAt: 0 });
  });
  return { t, a: t.withIdentity(identity('auth-a')), b: t.withIdentity(identity('auth-b')) };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('payments.configured', () => {
  test('is not configured with no key and no IS_TEST', async () => {
    for (const key of [undefined, '']) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      const { a } = await setup();
      expect(await a.query(api.payments.configured, {})).toEqual({
        configured: false,
        simulated: false,
      });
    }
  });

  test('is configured and not simulated under IS_TEST, with no key', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const { a } = await setup();
    expect(await a.query(api.payments.configured, {})).toEqual({
      configured: true,
      simulated: false,
    });
  });

  test('is configured and not simulated when the key is set', async () => {
    // Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    const { a } = await setup();
    expect(await a.query(api.payments.configured, {})).toEqual({
      configured: true,
      simulated: false,
    });
  });

  test('answers every signed-in user the same, since it takes no tenant', async () => {
    const { a, b } = await setup();
    expect(await b.query(api.payments.configured, {})).toEqual(
      await a.query(api.payments.configured, {}),
    );
  });

  test('throws Sign in required for an unauthenticated caller', async () => {
    const { t } = await setup();
    await expect(t.query(api.payments.configured, {})).rejects.toThrow('Sign in required');
  });

  test('throws Sign in required for an identity with no user row', async () => {
    const { t } = await setup();
    await expect(
      t.withIdentity(identity('auth-unknown')).query(api.payments.configured, {}),
    ).rejects.toThrow('Sign in required');
  });
});
