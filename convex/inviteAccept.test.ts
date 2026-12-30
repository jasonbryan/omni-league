/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { INVITE_LIFETIME_MS } from './lib/inviteInput';
import { insertSeason, insertTenant, defaultDivision } from './lib/tenantWrites';
import { requireLeagueOrganizer, requireOrgAdmin, requireProgramOrganizer } from './lib/access';
import schema from './schema';
import { insertTournamentProgram, modules } from './test.setup';

const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

type Role = 'owner' | 'admin' | 'assigned';

async function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  const ids = await t.run(async (ctx) => {
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [
        {
          name: 'Coed 7v7',
          sport: 'soccer',
          locations: ['Alpha Field'],
          division: defaultDivision('soccer'),
        },
        {
          name: 'Sand 2s',
          sport: 'beachVolleyball',
          locations: ['Alpha Field'],
          division: defaultDivision('beachVolleyball'),
        },
      ],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [{ name: 'B Field', address: '9 B St' }],
      leagues: [
        {
          name: 'Other Sand',
          sport: 'beachVolleyball',
          locations: ['B Field'],
          division: defaultDivision('beachVolleyball'),
        },
      ],
    });
    const leagueIn = async (organizationId: Id<'organizations'>, name: string) =>
      (await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organizationId).eq('name', name),
        )
        .unique())!._id;
    const person = async (
      authUserId: string,
      membership: { organizationId: Id<'organizations'>; role: Role } | null,
    ) => {
      const now = Date.now();
      const account = (await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: 'user',
          data: {
            name: authUserId,
            email: `${authUserId}@example.test`,
            emailVerified: false,
            createdAt: now,
            updatedAt: now,
          },
        },
      } as never)) as { _id: string };
      const userId = await ctx.db.insert('users', {
        authUserId: account._id,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (membership) {
        await ctx.db.insert('memberships', {
          userId,
          organizationId: membership.organizationId,
          role: membership.role,
          leagueIds: [],
        });
      }
      return { authUserId: account._id, userId };
    };
    return {
      organizationA,
      organizationB,
      coed: await leagueIn(organizationA, 'Coed 7v7'),
      sand: await leagueIn(organizationA, 'Sand 2s'),
      other: await leagueIn(organizationB, 'Other Sand'),
      gulf: await insertTournamentProgram(
        ctx,
        organizationA,
        'Gulf Coast Beach Open',
        'gulf-coast-beach-open',
      ),
      winter: await insertTournamentProgram(ctx, organizationA, 'Winter Classic', 'winter-classic'),
      tournamentB: await insertTournamentProgram(ctx, organizationB, 'B Open', 'b-open'),
      ownerA: await person('owner-a', { organizationId: organizationA, role: 'owner' }),
      dana: await person('dana', null),
      eli: await person('eli', null),
      fran: await person('fran', { organizationId: organizationA, role: 'assigned' }),
    };
  });
  const as = (who: { authUserId: string }) => t.withIdentity(identity(who.authUserId));
  return {
    t,
    ...ids,
    asOwnerA: as(ids.ownerA),
    asDana: as(ids.dana),
    asEli: as(ids.eli),
    asFran: as(ids.fran),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const invite = (
  s: Setup,
  email: string,
  role: Role = 'admin',
  leagueIds: Id<'leagues'>[] = [],
  programIds?: Id<'programs'>[],
) =>
  s.asOwnerA.action(api.invites.create, {
    organizationId: s.organizationA,
    email,
    role,
    leagueIds,
    ...(programIds && { programIds }),
  });

const membershipsOf = (s: Setup, userId: Id<'users'>) =>
  s.t.run((ctx) =>
    ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', userId))
      .collect(),
  );

const inviteRow = (s: Setup, inviteId: Id<'invites'>) =>
  s.t.run((ctx) => ctx.db.get('invites', inviteId));

async function refusalCode(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(ConvexError);
    return (e as ConvexError<{ code: string }>).data.code;
  }
  throw new Error('Expected a refusal');
}

describe('invites.getByToken', () => {
  test('a pending invite answers with the organization, role, leagues, and expiry only', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed, s.sand]);
    const answer = await s.t.query(api.invites.getByToken, { token });
    expect(answer).toEqual({
      status: 'valid',
      organizationName: 'Org A',
      role: 'assigned',
      leagueNames: ['Coed 7v7', 'Sand 2s'],
      expiresAt: NOW + INVITE_LIFETIME_MS,
    });
  });

  test('an admin invite lists no leagues', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    expect(await s.t.query(api.invites.getByToken, { token })).toMatchObject({
      status: 'valid',
      role: 'admin',
      leagueNames: [],
    });
  });

  test('it is public: a signed-in caller gets the same answer as an anonymous one', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    expect(await s.asEli.query(api.invites.getByToken, { token })).toEqual(
      await s.t.query(api.invites.getByToken, { token }),
    );
  });

  test('unknown, revoked, expired, and accepted tokens each answer exactly { status: invalid }', async () => {
    const s = await setup();
    const unknown = await s.t.query(api.invites.getByToken, { token: 'nope' });

    const revoked = await invite(s, 'dana@example.test');
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId: revoked.inviteId });

    const expired = await invite(s, 'eli@example.test');
    const accepted = await invite(s, 'fran-new@example.test');
    await s.t.run((ctx) => ctx.db.patch('invites', accepted.inviteId, { status: 'accepted' }));

    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1);
    const answers = [
      unknown,
      await s.t.query(api.invites.getByToken, { token: revoked.token }),
      await s.t.query(api.invites.getByToken, { token: expired.token }),
      await s.t.query(api.invites.getByToken, { token: accepted.token }),
    ];
    for (const answer of answers) expect(answer).toStrictEqual({ status: 'invalid' });
  });

  test('an invite is valid until its expiry and invalid from it (controlled clock)', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS - 1);
    expect(await s.t.query(api.invites.getByToken, { token })).toMatchObject({ status: 'valid' });
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS);
    expect(await s.t.query(api.invites.getByToken, { token })).toStrictEqual({
      status: 'invalid',
    });
  });

  test('a huge or empty token is invalid and is not hashed', async () => {
    const s = await setup();
    expect(await s.t.query(api.invites.getByToken, { token: '' })).toStrictEqual({
      status: 'invalid',
    });
    expect(await s.t.query(api.invites.getByToken, { token: 'a'.repeat(10_000) })).toStrictEqual({
      status: 'invalid',
    });
  });

  test('the answer holds no email, id, or hash', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    const text = JSON.stringify(await s.t.query(api.invites.getByToken, { token }));
    expect(text).not.toContain('dana@example.test');
    expect(text).not.toContain(token);
    expect(text).not.toMatch(/tokenHash|inviteId|organizationId|"_id"/);
  });
});

describe('invites.accept', () => {
  test('a manager invite creates a membership for its leagues only, and marks the invite accepted', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test', 'assigned', [s.coed]);
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result).toEqual({
      organizationName: 'Org A',
      organizationSlug: 'org-a',
      role: 'assigned',
      leagueNames: ['Coed 7v7'],
      leagues: [{ name: 'Coed 7v7', slug: 'coed-7v7' }],
    });
    const rows = await membershipsOf(s, s.dana.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: s.organizationA,
      role: 'assigned',
      leagueIds: [s.coed],
    });
    expect((await inviteRow(s, inviteId))?.status).toBe('accepted');

    await s.asDana.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.coed)).resolves.toBeDefined();
      await expect(requireLeagueOrganizer(ctx, s.sand)).rejects.toThrow('Not allowed');
      await expect(requireLeagueOrganizer(ctx, s.other)).rejects.toThrow('Not allowed');
      await expect(requireOrgAdmin(ctx, s.organizationA, 'manageOrganization')).rejects.toThrow(
        'Not allowed',
      );
    });
  });

  test('accepting adds one to the organization’s staff count', async () => {
    const s = await setup();
    const staffCount = () =>
      s.t.run(async (ctx) => (await ctx.db.get('organizations', s.organizationA))?.staffCount);
    const before = await staffCount();
    const { token } = await invite(s, 'dana@example.test');
    await s.asDana.mutation(api.invites.accept, { token });
    expect(await staffCount()).toBe((before ?? 0) + 1);
  });

  test('it returns the organization slug and each league name and slug, keeping leagueNames', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed, s.sand]);
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result.organizationSlug).toBe('org-a');
    expect(result.leagueNames).toEqual(['Coed 7v7', 'Sand 2s']);
    expect(result.leagues).toEqual([
      { name: 'Coed 7v7', slug: 'coed-7v7' },
      { name: 'Sand 2s', slug: 'sand-2s' },
    ]);
  });

  test('an admin accept returns the organization slug and no leagues', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    expect(await s.asDana.mutation(api.invites.accept, { token })).toEqual({
      organizationName: 'Org A',
      organizationSlug: 'org-a',
      role: 'admin',
      leagueNames: [],
      leagues: [],
    });
  });

  test('the slugs are not in what getByToken shows a visitor', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed]);
    const text = JSON.stringify(await s.t.query(api.invites.getByToken, { token }));
    expect(text).not.toMatch(/org-a|coed-7v7|slug/i);
  });

  test('an admin invite makes the caller an admin, which requireOrgAdmin accepts', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    await s.asDana.mutation(api.invites.accept, { token });
    const rows = await membershipsOf(s, s.dana.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'admin', leagueIds: [] });
    await s.asDana.run(async (ctx) => {
      await expect(
        requireOrgAdmin(ctx, s.organizationA, 'manageOrganization'),
      ).resolves.toBeDefined();
      await expect(requireOrgAdmin(ctx, s.organizationB, 'manageOrganization')).rejects.toThrow(
        'Not allowed',
      );
    });
  });

  test('the account email matches the invite case-insensitively', async () => {
    const s = await setup();
    const { token } = await invite(s, '  DANA@Example.TEST ');
    await s.asDana.mutation(api.invites.accept, { token });
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(1);
  });

  test('a different email is refused, nothing is written, and the invite stays pending', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test');
    expect(await refusalCode(s.asEli.mutation(api.invites.accept, { token }))).toBe(
      'emailMismatch',
    );
    expect(await membershipsOf(s, s.eli.userId)).toHaveLength(0);
    expect((await inviteRow(s, inviteId))?.status).toBe('pending');
    await s.asDana.mutation(api.invites.accept, { token });
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(1);
  });

  test('a revoked invite is refused', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test');
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token }))).toBe('invalid');
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(0);
  });

  test('an expired invite (over 14 days) is refused', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS);
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token }))).toBe('invalid');
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(0);
    expect((await inviteRow(s, inviteId))?.status).toBe('pending');
  });

  test('an unknown token is refused', async () => {
    const s = await setup();
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token: 'nope' }))).toBe(
      'invalid',
    );
  });

  test('an invite already accepted is refused, so a second accept never adds a membership', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    await s.asDana.mutation(api.invites.accept, { token });
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token }))).toBe('invalid');
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(1);
  });

  test('two accepts at once create one membership', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    const results = await Promise.allSettled([
      s.asDana.mutation(api.invites.accept, { token }),
      s.asDana.mutation(api.invites.accept, { token }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(1);
  });

  test('a caller who is already a member is refused, keeps one membership, and the invite stays pending', async () => {
    const s = await setup();
    // Fran already organizes in A, so an admin invite for her address cannot be created: the invite
    // is written first and she joins afterwards.
    const { token, inviteId } = await invite(s, 'newcomer@example.test');
    await s.t.run((ctx) => ctx.db.patch('invites', inviteId, { email: 'fran@example.test' }));
    expect(await refusalCode(s.asFran.mutation(api.invites.accept, { token }))).toBe(
      'alreadyMember',
    );
    const rows = await membershipsOf(s, s.fran.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe('assigned');
    expect((await inviteRow(s, inviteId))?.status).toBe('pending');
  });

  test('a member of another organization can accept: one membership per organization', async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.insert('memberships', {
        userId: s.dana.userId,
        organizationId: s.organizationB,
        role: 'admin',
        leagueIds: [],
      }),
    );
    const { token } = await invite(s, 'dana@example.test');
    await s.asDana.mutation(api.invites.accept, { token });
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(2);
  });

  test('leagues deleted since the invite are left out of the membership', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed, s.sand]);
    await s.t.run((ctx) => ctx.db.delete('leagues', s.sand));
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result.leagueNames).toEqual(['Coed 7v7']);
    expect(result.leagues).toEqual([{ name: 'Coed 7v7', slug: 'coed-7v7' }]);
    expect((await membershipsOf(s, s.dana.userId))[0]?.leagueIds).toEqual([s.coed]);
  });

  test('an unauthenticated caller throws and nothing is written', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test');
    await expect(s.t.mutation(api.invites.accept, { token })).rejects.toThrow('Sign in required');
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(0);
    expect((await inviteRow(s, inviteId))?.status).toBe('pending');
  });

  test('a signed-in identity with no users row throws', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    await expect(
      s.t.withIdentity(identity('ghost')).mutation(api.invites.accept, { token }),
    ).rejects.toThrow('Sign in required');
  });
});

describe('invites.getByToken with tournaments', () => {
  test('names the tournaments of the invite, and an invite with none has no field for them', async () => {
    const s = await setup();
    const withTournaments = await invite(
      s,
      'dana@example.test',
      'assigned',
      [s.coed],
      [s.gulf, s.winter],
    );
    expect(await s.t.query(api.invites.getByToken, { token: withTournaments.token })).toEqual({
      status: 'valid',
      organizationName: 'Org A',
      role: 'assigned',
      leagueNames: ['Coed 7v7'],
      tournamentNames: ['Gulf Coast Beach Open', 'Winter Classic'],
      expiresAt: NOW + INVITE_LIFETIME_MS,
    });
    const tournamentOnly = await invite(s, 'eli@example.test', 'assigned', [], [s.gulf]);
    expect(await s.t.query(api.invites.getByToken, { token: tournamentOnly.token })).toMatchObject({
      leagueNames: [],
      tournamentNames: ['Gulf Coast Beach Open'],
    });
  });

  test('the slugs are not in what it shows a visitor', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [], [s.gulf]);
    const text = JSON.stringify(await s.t.query(api.invites.getByToken, { token }));
    expect(text).not.toMatch(/gulf-coast-beach-open|slug/i);
  });
});

describe('invites.accept with tournaments', () => {
  test('a tournament-only invite creates a membership that runs that tournament only', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [], [s.gulf]);
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result).toEqual({
      organizationName: 'Org A',
      organizationSlug: 'org-a',
      role: 'assigned',
      leagueNames: [],
      leagues: [],
      tournamentNames: ['Gulf Coast Beach Open'],
      tournaments: [{ name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' }],
    });
    const [membership] = await membershipsOf(s, s.dana.userId);
    expect(membership).toMatchObject({
      role: 'assigned',
      leagueIds: [],
      programIds: [s.gulf],
    });
    await s.asDana.run(async (ctx) => {
      await expect(requireProgramOrganizer(ctx, s.gulf)).resolves.toBeDefined();
      await expect(requireProgramOrganizer(ctx, s.winter)).rejects.toThrow('Not allowed');
      await expect(requireProgramOrganizer(ctx, s.tournamentB)).rejects.toThrow('Not allowed');
      await expect(requireOrgAdmin(ctx, s.organizationA, 'manageOrganization')).rejects.toThrow(
        'Not allowed',
      );
    });
  });

  test('leagues and tournaments are granted together', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed], [s.gulf]);
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result.leagues).toEqual([{ name: 'Coed 7v7', slug: 'coed-7v7' }]);
    expect(result.tournaments).toEqual([
      { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
    ]);
    expect((await membershipsOf(s, s.dana.userId))[0]).toMatchObject({
      leagueIds: [s.coed],
      programIds: [s.gulf],
    });
  });

  test('an invite with no tournaments leaves the membership and the answer as they were', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed]);
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect('tournaments' in result).toBe(false);
    expect('tournamentNames' in result).toBe(false);
    expect('programIds' in (await membershipsOf(s, s.dana.userId))[0]).toBe(false);
  });

  test('a tournament deleted since the invite is left out of the grant', async () => {
    const s = await setup();
    const { token } = await invite(
      s,
      'dana@example.test',
      'assigned',
      [s.coed],
      [s.gulf, s.winter],
    );
    await s.t.run(async (ctx) => {
      await ctx.db.delete('programs', s.winter);
    });
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result.tournaments).toEqual([
      { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
    ]);
    expect((await membershipsOf(s, s.dana.userId))[0]?.programIds).toEqual([s.gulf]);
  });

  test('a tournament of another organization named in the stored invite is left out of the grant', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test', 'assigned', [], [s.gulf]);
    await s.t.run((ctx) =>
      ctx.db.patch('invites', inviteId, { programIds: [s.gulf, s.tournamentB] }),
    );
    await s.asDana.mutation(api.invites.accept, { token });
    expect((await membershipsOf(s, s.dana.userId))[0]?.programIds).toEqual([s.gulf]);
  });

  test('an admin accept grants no programs', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect('tournaments' in result).toBe(false);
    expect('programIds' in (await membershipsOf(s, s.dana.userId))[0]).toBe(false);
  });
});

describe('invites.accept: edge cases', () => {
  async function refusal(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (e) {
      return e instanceof ConvexError ? e.data : (e as Error).message;
    }
    throw new Error('Expected a refusal');
  }

  test('unknown, revoked, expired, and accepted tokens are refused with identical data: no oracle', async () => {
    const s = await setup();
    const revoked = await invite(s, 'dana@example.test');
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId: revoked.inviteId });
    const expired = await invite(s, 'eli@example.test');
    const accepted = await invite(s, 'fran-new@example.test');
    await s.t.run((ctx) => ctx.db.patch('invites', accepted.inviteId, { status: 'accepted' }));
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1);

    const refusals = [
      await refusal(s.asDana.mutation(api.invites.accept, { token: 'unknown-token' })),
      await refusal(s.asDana.mutation(api.invites.accept, { token: revoked.token })),
      await refusal(s.asEli.mutation(api.invites.accept, { token: expired.token })),
      await refusal(s.asDana.mutation(api.invites.accept, { token: accepted.token })),
    ];
    for (const r of refusals) expect(r).toStrictEqual({ code: 'invalid' });
  });

  test('the different-email refusal carries only its code, never the invited address', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    const data = await refusal(s.asEli.mutation(api.invites.accept, { token }));
    expect(data).toStrictEqual({ code: 'emailMismatch' });
  });

  test('the client cannot widen the grant: extra arguments (leagueIds, role, email) are rejected', async () => {
    const s = await setup();
    const { token, inviteId } = await invite(s, 'dana@example.test', 'assigned', [s.coed]);
    for (const extra of [
      { leagueIds: [s.sand] },
      { role: 'admin' },
      { email: 'eli@example.test' },
    ]) {
      await expect(s.asDana.mutation(api.invites.accept, { token, ...extra })).rejects.toThrow();
    }
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(0);
    expect((await inviteRow(s, inviteId))?.status).toBe('pending');
    await s.asDana.mutation(api.invites.accept, { token });
    expect((await membershipsOf(s, s.dana.userId))[0]?.leagueIds).toEqual([s.coed]);
  });

  test('two different callers racing for one invite: only the invited address gets a membership', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test');
    const results = await Promise.allSettled([
      s.asEli.mutation(api.invites.accept, { token }),
      s.asDana.mutation(api.invites.accept, { token }),
      s.asEli.mutation(api.invites.accept, { token }),
      s.asDana.mutation(api.invites.accept, { token }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await membershipsOf(s, s.eli.userId)).toHaveLength(0);
    expect(await membershipsOf(s, s.dana.userId)).toHaveLength(1);
  });

  test('a league moved to another organization since the invite is left out of the grant', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed, s.sand]);
    await s.t.run((ctx) => ctx.db.patch('leagues', s.sand, { organizationId: s.organizationB }));
    const result = await s.asDana.mutation(api.invites.accept, { token });
    expect(result.leagueNames).toEqual(['Coed 7v7']);
    expect(result.leagues).toEqual([{ name: 'Coed 7v7', slug: 'coed-7v7' }]);
    expect((await membershipsOf(s, s.dana.userId))[0]?.leagueIds).toEqual([s.coed]);
    await s.asDana.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.sand)).rejects.toThrow('Not allowed');
    });
  });

  test('an invite whose every league is gone is invalid, and gives no membership with nothing to run', async () => {
    const s = await setup();
    const { token } = await invite(s, 'dana@example.test', 'assigned', [s.coed]);
    await s.t.run((ctx) => ctx.db.delete('leagues', s.coed));
    expect(await s.t.query(api.invites.getByToken, { token })).toEqual({ status: 'invalid' });
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token }))).toBe('invalid');
    expect(await membershipsOf(s, s.dana.userId)).toEqual([]);
  });
});

describe('an invite for one season', () => {
  const FALL = { name: 'Fall 2030', leagueName: 'Coed 7v7' };

  async function invitedToFall() {
    const s = await setup();
    const seasonId = await s.t.run(async (ctx) =>
      insertSeason(
        ctx,
        (await ctx.db.get('leagues', s.coed))!,
        {
          name: 'Fall 2030',
          slug: 'fall-2030',
          startDate: '2030-06-01',
          endDate: '2030-08-30',
          registrationDeadline: '2030-05-20',
          playersPerSide: 7,
          minimumRosterSize: 7,
        },
        'published',
      ),
    );
    const { token } = await s.asOwnerA.action(api.invites.create, {
      organizationId: s.organizationA,
      email: 'dana@example.test',
      role: 'assigned',
      leagueIds: [],
      seasonIds: [seasonId],
    });
    return { s, seasonId, token };
  }

  test('names the season and its league, and accepting it gives that season alone', async () => {
    const { s, seasonId, token } = await invitedToFall();
    expect(await s.t.query(api.invites.getByToken, { token })).toMatchObject({
      status: 'valid',
      leagueNames: [],
      seasons: [FALL],
    });
    expect(await s.asDana.mutation(api.invites.accept, { token })).toMatchObject({
      leagues: [],
      seasons: [{ ...FALL, slug: 'fall-2030', leagueSlug: 'coed-7v7' }],
    });
    expect(await membershipsOf(s, s.dana.userId)).toMatchObject([
      { role: 'assigned', leagueIds: [], seasonIds: [seasonId] },
    ]);
    expect(await s.asDana.query(api.organizations.listMine, {})).toMatchObject([
      { leagues: [], seasons: [{ ...FALL, slug: 'fall-2030', leagueSlug: 'coed-7v7' }] },
    ]);
    await s.asDana.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.coed)).rejects.toThrow('Not allowed');
    });
  });

  test('is invalid once the season is gone, and gives no membership', async () => {
    const { s, seasonId, token } = await invitedToFall();
    await s.t.run((ctx) => ctx.db.delete('seasons', seasonId));
    expect(await s.t.query(api.invites.getByToken, { token })).toEqual({ status: 'invalid' });
    expect(await refusalCode(s.asDana.mutation(api.invites.accept, { token }))).toBe('invalid');
    expect(await membershipsOf(s, s.dana.userId)).toEqual([]);
  });
});
