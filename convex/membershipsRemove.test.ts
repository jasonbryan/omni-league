/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { recountMemberships, insertMembership } from './lib/memberships';
import { insertCoach } from './lib/programCoaches';
import type { Role } from './lib/roles';
import { NOW, refusal, stubPaymentEnv } from './paymentWorld.setup';
import { CAMP_SLUGS, registrationWorld, TRAINING_SLUGS } from './registrationWorld.setup';
import { insertCampProgram } from './test.setup';
import { emailOf, TOURNAMENT_SLUGS, type Person } from './tournamentWorld.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** The stranger coaches the camp, and is the training program's only coach. They are on the staff of organization B too, and coach a camp there. */
async function world() {
  const base = await registrationWorld();
  const { t, as, a, b, stranger, player, rival, campId, trainingId } = base;
  const ids = await t.run(async (ctx) => {
    const camp = (await ctx.db.get('programs', (await ctx.db.get('camps', campId))!.programId))!;
    const training = (await ctx.db.get(
      'programs',
      (await ctx.db.get('trainings', trainingId))!.programId,
    ))!;
    for (const { _id } of await ctx.db.query('programCoaches').collect()) {
      await ctx.db.delete('programCoaches', _id);
    }
    const coach = { userId: stranger.userId };
    await insertCoach(ctx, camp, 'Sam Ortiz', coach);
    await insertCoach(ctx, camp, 'Lee Park');
    await insertCoach(ctx, training, 'Coach Sam', coach);
    const foreignCamp = await insertCampProgram(ctx, b, 'Foreign Camp', 'foreign-camp');
    await insertCoach(ctx, (await ctx.db.get('programs', foreignCamp))!, 'Sam O.', coach);
    await insertMembership(ctx, stranger.userId, a, 'assigned');
    await insertMembership(ctx, stranger.userId, b, 'admin');
    await insertMembership(ctx, player.userId, a, 'owner');
    await insertMembership(ctx, rival.userId, a, 'admin');
    await ctx.db.patch('organizations', a, { staffCount: await recountMemberships(ctx, a) });
    return { camp, training };
  });
  const membershipOf = ({ userId }: Person, organizationId: Id<'organizations'> = a) =>
    t.run((ctx) =>
      ctx.db
        .query('memberships')
        .withIndex('by_userId_and_organizationId', (q) =>
          q.eq('userId', userId).eq('organizationId', organizationId),
        )
        .unique(),
    );
  return {
    ...base,
    ...ids,
    ...{ coach: stranger, secondOwner: player, secondAdmin: rival, membershipOf },
    remove: async (by: Person | null, who: Person, fromRole?: Role) => {
      const { _id: membershipId, role } = (await membershipOf(who))!;
      return (by ? as(by) : t).mutation(api.memberships.remove, {
        ...{ membershipId, fromRole: fromRole ?? role },
      });
    },
    stored: () =>
      t.run(async (ctx) => ({
        memberships: await ctx.db.query('memberships').collect(),
        organizations: await ctx.db.query('organizations').collect(),
        coaches: await ctx.db.query('programCoaches').collect(),
      })),
    staffCount: () =>
      t.run(async (ctx) => ({
        stored: (await ctx.db.get('organizations', a))!.staffCount,
        rows: await recountMemberships(ctx, a),
      })),
    coachesOf: ({ _id }: { _id: Id<'programs'> }) =>
      t.run(async (ctx) =>
        (await ctx.db.query('programCoaches').collect())
          .filter(({ programId }) => programId === _id)
          .map(({ name, userId }) => ({ name, userId })),
      ),
  };
}

describe('memberships.remove', () => {
  test.each([
    ['another owner', 'secondOwner', 'staff'],
    ['an admin', 'admin', 'staff'],
    ['a manager', 'assignedOrganizer', 'tournament'],
    ['a coach', 'coach', 'camp'],
  ] as const)('by an owner ends the access of %s at once', async (_who, key, read) => {
    const w = await world();
    const who = w[key];
    const readAsStaff = async (): Promise<unknown> => {
      const caller = w.as(who);
      if (read === 'camp') return caller.query(api.camps.getForManagement, CAMP_SLUGS);
      if (read === 'tournament') {
        return caller.query(api.tournaments.getForManagement, TOURNAMENT_SLUGS);
      }
      return caller.query(api.memberships.listForOrganization, { organizationId: w.a });
    };
    const before = await w.staffCount();
    expect(before.stored).toBe(before.rows);
    await expect(readAsStaff()).resolves.toBeTruthy();
    expect(await w.remove(w.owner, who)).toBeNull();
    expect(await w.membershipOf(who)).toBeNull();
    expect(await w.staffCount()).toEqual({ stored: before.stored - 1, rows: before.rows - 1 });
    await expect(readAsStaff()).rejects.toThrow(/Not allowed|FORBIDDEN/);
  });

  test.each([
    ['a manager', 'assignedOrganizer'],
    ['a coach', 'coach'],
  ] as const)('by an admin removes %s', async (_who, key) => {
    const w = await world();
    await w.remove(w.admin, w[key]);
    expect(await w.membershipOf(w[key])).toBeNull();
  });

  test('leaves the names of a coach on every program, also as a training program’s only coach, and nothing else of theirs changes', async () => {
    const w = await world();
    const elsewhere = (rows: Awaited<ReturnType<typeof w.stored>>) => ({
      memberships: rows.memberships.filter(({ organizationId }) => organizationId === w.b),
      coaches: rows.coaches.filter(({ organizationId }) => organizationId === w.b),
    });
    const before = elsewhere(await w.stored());
    expect(before.coaches).toMatchObject([{ userId: w.coach.userId }]);
    await w.remove(w.owner, w.coach);
    expect(await w.coachesOf(w.camp)).toEqual([
      { name: 'Sam Ortiz', userId: undefined },
      { name: 'Lee Park', userId: undefined },
    ]);
    expect(await w.coachesOf(w.training)).toEqual([{ name: 'Coach Sam', userId: undefined }]);
    expect(elsewhere(await w.stored())).toEqual(before);
    await expect(
      w.as(w.coach).query(api.memberships.listForOrganization, { organizationId: w.b }),
    ).resolves.toBeDefined();
  });

  test('leaves the other coaches of a program their access', async () => {
    const w = await world();
    await w.t.run((ctx) =>
      insertCoach(ctx, w.camp, 'Another', { userId: w.assignedOrganizer.userId }),
    );
    await w.remove(w.owner, w.coach);
    expect(await w.coachesOf(w.camp)).toContainEqual({
      ...{ name: 'Another', userId: w.assignedOrganizer.userId },
    });
  });

  describe('refuses, and writes nothing,', () => {
    test.each([
      ['an admin on an owner', 'admin', 'owner'],
      ['an admin on another admin', 'admin', 'secondAdmin'],
      ['a manager', 'assignedOrganizer', 'coach'],
      ['a coach', 'coach', 'assignedOrganizer'],
      ['an admin of another organization', 'foreignAdmin', 'coach'],
      ['someone on no staff', 'guardian', 'coach'],
    ] as const)('%s', async (_who, by, who) => {
      const w = await world();
      const before = await w.stored();
      await expect(w.remove(w[by], w[who])).rejects.toThrow(/Not allowed/);
      expect(await w.stored()).toEqual(before);
    });

    test('an owner of another organization', async () => {
      const w = await world();
      await w.t.run(async (ctx) => {
        const { userId } = w.foreignAdmin;
        const held = (await ctx.db.query('memberships').collect()).find(
          (row) => row.userId === userId,
        )!;
        await ctx.db.patch('memberships', held._id, { role: 'owner' });
      });
      const before = await w.stored();
      await expect(w.remove(w.foreignAdmin, w.coach)).rejects.toThrow(/Not allowed/);
      expect(await w.stored()).toEqual(before);
    });

    test('a signed-out caller', async () => {
      const w = await world();
      const before = await w.stored();
      await expect(w.remove(null, w.coach)).rejects.toThrow(/Sign in required/);
      expect(await w.stored()).toEqual(before);
    });

    test('an owner on themselves', async () => {
      const w = await world();
      const before = await w.stored();
      await expect(refusal(w.remove(w.owner, w.owner))).resolves.toMatchObject({ code: 'ownRole' });
      expect(await w.stored()).toEqual(before);
    });

    test('an old role', async () => {
      const w = await world();
      const before = await w.stored();
      await expect(refusal(w.remove(w.owner, w.secondAdmin, 'assigned'))).resolves.toMatchObject({
        code: 'roleChanged',
      });
      expect(await w.stored()).toEqual(before);
    });

    test('someone who is already removed', async () => {
      const w = await world();
      const { _id: membershipId } = (await w.membershipOf(w.coach))!;
      const args = { membershipId, fromRole: 'assigned' as const };
      await w.as(w.owner).mutation(api.memberships.remove, args);
      const before = await w.stored();
      await expect(w.as(w.owner).mutation(api.memberships.remove, args)).rejects.toThrow(
        /Not allowed/,
      );
      expect(await w.stored()).toEqual(before);
    });
  });

  test('of two owners who remove each other, the first stays', async () => {
    const w = await world();
    const other = (await w.membershipOf(w.owner))!;
    await w.remove(w.owner, w.secondOwner);
    await expect(
      w
        .as(w.secondOwner)
        .mutation(api.memberships.remove, { membershipId: other._id, fromRole: 'owner' }),
    ).rejects.toThrow(/Not allowed/);
    const owners = (await w.stored()).memberships.filter(
      ({ organizationId, role }) => organizationId === w.a && role === 'owner',
    );
    expect(owners.map(({ userId }) => userId)).toEqual([w.owner.userId]);
  });

  test('someone who is invited again can accept, and has only what the new invite gives', async () => {
    const w = await world();
    await w.remove(w.owner, w.coach);
    const { token } = await w.as(w.owner).action(api.invites.create, {
      ...{ organizationId: w.a, email: emailOf(w.coach.name), role: 'assigned' },
      ...{ leagueIds: [], programIds: [w.training._id] },
    });
    await w.as(w.coach).mutation(api.invites.accept, { token });
    expect(await w.membershipOf(w.coach)).toMatchObject({
      ...{ role: 'assigned', leagueIds: [], programIds: [w.training._id] },
    });
    const asCoach = w.as(w.coach);
    expect((await asCoach.query(api.trainings.getForManagement, TRAINING_SLUGS))?.role).toBe(
      'manager',
    );
    await expect(asCoach.query(api.camps.getForManagement, CAMP_SLUGS)).rejects.toThrow();
    expect(await w.coachesOf(w.training)).toEqual([{ name: 'Coach Sam', userId: undefined }]);
  });
});
