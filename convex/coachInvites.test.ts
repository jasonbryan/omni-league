/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  COACH_EMAIL_MESSAGES,
  COACH_GONE,
  COACH_INVITED,
  LAST_COACH_MESSAGE,
} from './lib/coachInput';
import { INVITE_LIFETIME_MS, INVITE_RESTORE_WINDOW_MS } from './lib/inviteInput';
import { hashInviteToken } from './lib/inviteToken';
import { insertMembership } from './lib/memberships';
import type { Role } from './lib/roles';
import { NOW, refusal, stubPaymentEnv } from './paymentWorld.setup';
import { CAMP_SLUGS, registrationWorld, TRAINING_SLUGS } from './registrationWorld.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Organization A has a camp with no coach and a training program with one, by name only. The stranger and the traveller have accounts and are on no staff. */
async function world() {
  const base = await registrationWorld();
  const { t, as, a: organizationId, admin, campId, trainingId, sessionId } = base;
  const { camp, training, league } = await t.run(async (ctx) => ({
    camp: (await ctx.db.get('camps', campId))!.programId,
    training: (await ctx.db.get('trainings', trainingId))!.programId,
    league: (await ctx.db.query('leagues').first())!._id,
  }));
  await t.run(async (ctx) => {
    const staff = (await ctx.db.query('memberships').collect()).filter(
      (membership) => membership.organizationId === organizationId,
    );
    await ctx.db.patch('organizations', organizationId, { staffCount: staff.length });
  });
  const asAdmin = as(admin);
  const invite = (
    email: string,
    role: Role,
    assigned: { leagueIds?: Id<'leagues'>[]; programIds?: Id<'programs'>[] } = {},
  ) =>
    as(base.owner).action(api.invites.create, {
      ...{ organizationId, email, role, leagueIds: assigned.leagueIds ?? [] },
      ...(assigned.programIds && { programIds: assigned.programIds }),
    });
  return {
    ...{ t, as, asAdmin, invite, camp, training, league, organizationId, sessionId },
    owner: base.owner,
    admin,
    foreignAdmin: base.foreignAdmin,
    campManager: base.assignedOrganizer,
    stranger: base.stranger,
    traveller: base.traveller,
    add: (programId: Id<'programs'>, email: string, name = 'Sam Ortiz') =>
      asAdmin.action(api.programCoaches.add, { programId, name, email }),
    remove: (programId: Id<'programs'>, programCoachId: Id<'programCoaches'>) =>
      asAdmin.mutation(api.programCoaches.remove, { programId, programCoachId }),
    coaches: (programId: Id<'programs'>) =>
      asAdmin.query(api.programCoaches.listForManagement, { programId }),
    publicNames: async () => (await t.query(api.camps.getPublicPage, CAMP_SLUGS))?.coachNames,
    byToken: (token: string) => t.query(api.invites.getByToken, { token }),
    accept: (who: Person, token: string) => as(who).mutation(api.invites.accept, { token }),
    campRole: async (who: Person) =>
      (await as(who).query(api.camps.getForManagement, CAMP_SLUGS))?.role,
    trainingRole: async (who: Person) =>
      (await as(who).query(api.trainings.getForManagement, TRAINING_SLUGS))?.role,
    registrants: (who: Person) =>
      as(who).query(api.campRegistrations.listForSession, { sessionId }),
    stored: () =>
      t.run(async (ctx) => {
        const { staffCount, pendingInviteCount } = (await ctx.db.get(
          'organizations',
          organizationId,
        ))!;
        return {
          ...{ staffCount, pendingInviteCount },
          invites: await ctx.db.query('invites').collect(),
          coaches: await ctx.db.query('programCoaches').collect(),
          memberships: await ctx.db.query('memberships').collect(),
        };
      }),
    membershipOf: ({ userId }: Person) =>
      t.run((ctx) =>
        ctx.db
          .query('memberships')
          .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', userId))
          .unique(),
      ),
  };
}

type World = Awaited<ReturnType<typeof world>>;

/** Adds the address as a coach, and answers with the new invite. */
async function inviteCoach(w: World, programId: Id<'programs'>, email: string, name?: string) {
  const { programCoachId, grant } = await w.add(programId, email, name);
  if (grant?.kind !== 'invited') throw new Error('The address was not invited');
  const { _id: inviteId } = (await w.stored()).invites.at(-1)!;
  return { ...grant, programCoachId, inviteId };
}

const NOBODY = 'sam.ortiz@example.com';

describe('adding a coach by the address of nobody on the staff', () => {
  test('makes one pending invite for the program, with a link that is answered once', async () => {
    const w = await world();
    const { token, expiresAt, email, programCoachId, inviteId } = await inviteCoach(
      w,
      w.camp,
      ` ${NOBODY.toUpperCase()} `,
    );
    expect(email).toBe(NOBODY);
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(expiresAt - INVITE_LIFETIME_MS).toBeCloseTo(NOW, -2);
    const { invites, pendingInviteCount } = await w.stored();
    expect(invites).toMatchObject([
      {
        ...{ _id: inviteId, email: NOBODY, role: 'assigned', leagueIds: [], status: 'pending' },
        tokenHash: await hashInviteToken(token),
      },
    ]);
    expect(pendingInviteCount).toBe(1);
    const invited = { email: NOBODY, expiresAt, keeps: 'nothing' };
    expect(await w.coaches(w.camp)).toEqual([
      { programCoachId, name: 'Sam Ortiz', invite: invited },
    ]);
    expect(
      await w.asAdmin.query(api.invites.listPending, { organizationId: w.organizationId }),
    ).toEqual([
      {
        ...{ inviteId, email: NOBODY, role: 'assigned', leagueNames: [], expiresAt },
        coaches: [{ type: 'camp', name: 'Gulf Skills Camp', slug: 'gulf-skills-camp' }],
      },
    ]);
  });

  test('gives access to a coach on the list the same way', async () => {
    const w = await world();
    const [{ programCoachId, name }] = await w.coaches(w.training);
    const grant = await w.asAdmin.action(api.programCoaches.giveAccess, {
      ...{ programId: w.training, programCoachId, email: NOBODY },
    });
    expect(grant).toMatchObject({ kind: 'invited', email: NOBODY });
    expect(await w.coaches(w.training)).toMatchObject([{ name, invite: { email: NOBODY } }]);
  });

  test('says nothing of the invite to a manager of the program', async () => {
    const w = await world();
    await inviteCoach(w, w.camp, NOBODY);
    const manager = (await w.membershipOf(w.campManager))!;
    await w.t.run((ctx) => ctx.db.patch('memberships', manager._id, { programIds: [w.camp] }));
    const [row] = await w
      .as(w.campManager)
      .query(api.programCoaches.listForManagement, { programId: w.camp });
    expect(Object.keys(row).sort()).toEqual(['name', 'programCoachId']);
  });

  test('its link names the organization, the program, and the expiry, and no address or id', async () => {
    const w = await world();
    const { token, expiresAt } = await inviteCoach(w, w.camp, NOBODY);
    await w.add(w.training, NOBODY, 'S. Ortiz');
    expect(await w.byToken(token)).toEqual({
      ...{ status: 'valid', organizationName: 'Org A', role: 'assigned', leagueNames: [] },
      coaches: [
        { type: 'camp', name: 'Gulf Skills Camp' },
        { type: 'training', name: 'Serving Clinic' },
      ],
      expiresAt,
    });
  });
});

describe('an address with a pending invite', () => {
  test('to coach another program gets this one on the same invite, with no new link', async () => {
    const w = await world();
    const { token, expiresAt } = await inviteCoach(w, w.camp, emailOf('stranger'));
    const { grant } = await w.add(w.training, emailOf('stranger'));
    expect(grant).toEqual({ kind: 'addedToInvite', email: emailOf('stranger'), expiresAt });
    expect((await w.stored()).invites).toHaveLength(1);
    const accepted = await w.accept(w.stranger, token);
    expect(accepted).toEqual({
      ...{ organizationName: 'Org A', organizationSlug: 'org-a', role: 'assigned' },
      ...{ leagueNames: [], leagues: [] },
      coaches: [
        { type: 'camp', name: 'Gulf Skills Camp', slug: 'gulf-skills-camp' },
        { type: 'training', name: 'Serving Clinic', slug: 'serving-clinic' },
      ],
    });
    expect([await w.campRole(w.stranger), await w.trainingRole(w.stranger)]).toEqual([
      'coach',
      'coach',
    ]);
  });

  test('to manage the same camp is then both, with a manager’s rights', async () => {
    const w = await world();
    const { token } = await w.invite(emailOf('stranger'), 'assigned', { programIds: [w.camp] });
    const { grant } = await w.add(w.camp, emailOf('stranger'));
    expect(grant?.kind).toBe('addedToInvite');
    expect(await w.coaches(w.camp)).toMatchObject([{ invite: { keeps: 'program' } }]);
    await w.accept(w.stranger, token);
    expect(await w.campRole(w.stranger)).toBe('manager');
    expect(await w.coaches(w.camp)).toMatchObject([
      { name: 'Sam Ortiz', access: { email: emailOf('stranger'), keeps: 'program' } },
    ]);
  });

  test('added to two programs at once has one invite', async () => {
    const w = await world();
    const grants = await Promise.all([w.add(w.camp, NOBODY), w.add(w.training, NOBODY)]);
    expect(grants.map(({ grant }) => grant?.kind).sort()).toEqual(['addedToInvite', 'invited']);
    expect((await w.stored()).invites).toHaveLength(1);
  });

  test('to coach this program is refused, and so is giving access to a coach who is invited', async () => {
    const w = await world();
    const { programCoachId } = await inviteCoach(w, w.camp, NOBODY);
    const { programCoachId: nameOnly } = await w.asAdmin.action(api.programCoaches.add, {
      ...{ programId: w.camp, name: 'Priya Nair' },
    });
    const before = await w.stored();
    const invitedHere = {
      ...{ field: 'email', code: 'alreadyInvited' },
      message: COACH_EMAIL_MESSAGES.alreadyInvited(NOBODY),
    };
    const giveAccess = (id: Id<'programCoaches'>, email: string) =>
      w.asAdmin.action(api.programCoaches.giveAccess, {
        ...{ programId: w.camp, programCoachId: id, email },
      });
    expect(await refusal(w.add(w.camp, NOBODY, 'Lee Cole'))).toEqual(invitedHere);
    expect(await refusal(giveAccess(nameOnly, NOBODY))).toEqual(invitedHere);
    expect(await refusal(giveAccess(programCoachId, 'other@example.com'))).toEqual(COACH_INVITED);
    expect(await w.stored()).toEqual(before);
  });
});

describe('accepting', () => {
  test('makes the person a coach who manages nothing, and refuses another account', async () => {
    const w = await world();
    const { token, inviteId } = await inviteCoach(w, w.camp, emailOf('stranger'));
    expect(await refusal(w.accept(w.traveller, token))).toEqual({ code: 'emailMismatch' });
    expect(await w.membershipOf(w.traveller)).toBeNull();
    const { staffCount } = await w.stored();

    await w.accept(w.stranger, token);
    const membership = (await w.membershipOf(w.stranger))!;
    expect(membership).toMatchObject({ role: 'assigned', leagueIds: [] });
    expect(membership).not.toHaveProperty('programIds');
    const after = await w.stored();
    expect(after.staffCount).toBe(staffCount + 1);
    expect(after.invites.find(({ _id }) => _id === inviteId)?.status).toBe('accepted');
    const [row] = after.coaches.filter(({ programId }) => programId === w.camp);
    expect(row.userId).toBe(w.stranger.userId);
    expect(row).not.toHaveProperty('inviteId');
    expect(await w.campRole(w.stranger)).toBe('coach');
    expect(await w.registrants(w.stranger)).toEqual([]);
  });

  test('links an admin’s place as a coach too', async () => {
    const w = await world();
    const { token } = await w.invite(emailOf('stranger'), 'admin');
    await w.add(w.camp, emailOf('stranger'));
    expect(await w.accept(w.stranger, token)).toMatchObject({
      ...{ role: 'admin', coaches: [{ name: 'Gulf Skills Camp' }] },
    });
    expect(await w.coaches(w.camp)).toMatchObject([{ access: { email: emailOf('stranger') } }]);
  });

  test('is refused as invalid once everything the invite was for has gone', async () => {
    const w = await world();
    const { token, programCoachId } = await inviteCoach(w, w.camp, emailOf('stranger'));
    await w.t.run((ctx) => ctx.db.delete('programCoaches', programCoachId));
    expect(await w.byToken(token)).toEqual({ status: 'invalid' });
    expect(await refusal(w.accept(w.stranger, token))).toEqual({ code: 'invalid' });
    expect(await w.membershipOf(w.stranger)).toBeNull();
  });
});

describe('an invite that no longer works', () => {
  test('when it is revoked links nobody and leaves the name, and works again after Undo', async () => {
    const w = await world();
    const { token, inviteId, programCoachId } = await inviteCoach(w, w.camp, emailOf('stranger'));
    await w.asAdmin.mutation(api.invites.revoke, { inviteId });
    expect(await refusal(w.accept(w.stranger, token))).toEqual({ code: 'invalid' });
    expect(await w.coaches(w.camp)).toEqual([{ programCoachId, name: 'Sam Ortiz' }]);
    expect(await w.publicNames()).toEqual(['Sam Ortiz']);

    vi.setSystemTime(NOW + INVITE_RESTORE_WINDOW_MS);
    await w.asAdmin.mutation(api.invites.restore, { inviteId });
    expect(await w.coaches(w.camp)).toMatchObject([{ invite: { email: emailOf('stranger') } }]);
    await w.accept(w.stranger, token);
    expect(await w.campRole(w.stranger)).toBe('coach');
  });

  test('when it is revoked is not restored once the coach has been removed or invited again', async () => {
    const w = await world();
    const gone = { code: 'leaguesGone' };
    const first = await inviteCoach(w, w.camp, NOBODY);
    await w.asAdmin.mutation(api.invites.revoke, { inviteId: first.inviteId });
    await w.remove(w.camp, first.programCoachId);
    const restore = (inviteId: Id<'invites'>) =>
      refusal(w.asAdmin.mutation(api.invites.restore, { inviteId }));
    expect(await restore(first.inviteId)).toMatchObject(gone);

    const second = await inviteCoach(w, w.camp, NOBODY);
    await w.asAdmin.mutation(api.invites.revoke, { inviteId: second.inviteId });
    await w.asAdmin.action(api.programCoaches.giveAccess, {
      ...{ programId: w.camp, programCoachId: second.programCoachId, email: 'new@example.com' },
    });
    expect(await restore(second.inviteId)).toMatchObject(gone);
  });

  test('when it has expired links nobody, keeps the name, and is revoked before a new one', async () => {
    const w = await world();
    const { token, inviteId, programCoachId, expiresAt } = await inviteCoach(
      w,
      w.camp,
      emailOf('stranger'),
    );
    vi.setSystemTime(expiresAt);
    expect(await refusal(w.accept(w.stranger, token))).toEqual({ code: 'invalid' });
    expect(await w.publicNames()).toEqual(['Sam Ortiz']);
    const again = () =>
      w.asAdmin.action(api.programCoaches.giveAccess, {
        ...{ programId: w.camp, programCoachId, email: emailOf('stranger') },
      });
    expect(await refusal(again())).toEqual({
      ...{ field: 'email', code: 'inviteExpired' },
      message: COACH_EMAIL_MESSAGES.inviteExpired(emailOf('stranger')),
    });
    await w.asAdmin.mutation(api.invites.revoke, { inviteId });
    expect((await again()).kind).toBe('invited');
  });

  test('when it has expired ends as the coach is invited at another address', async () => {
    const w = await world();
    const { programCoachId, expiresAt } = await inviteCoach(w, w.camp, NOBODY);
    vi.setSystemTime(expiresAt);
    await w.asAdmin.action(api.programCoaches.giveAccess, {
      ...{ programId: w.camp, programCoachId, email: 'new@example.com' },
    });
    const { invites, pendingInviteCount } = await w.stored();
    expect(invites.map(({ email, status }) => [email, status])).toEqual([
      [NOBODY, 'revoked'],
      ['new@example.com', 'pending'],
    ]);
    expect(pendingInviteCount).toBe(1);
  });
});

describe('removing a coach', () => {
  test('who has nothing else ends their membership and what they read', async () => {
    const w = await world();
    const { token, programCoachId } = await inviteCoach(w, w.camp, emailOf('stranger'));
    const { staffCount } = await w.stored();
    await w.accept(w.stranger, token);
    expect(await w.coaches(w.camp)).toMatchObject([{ access: { keeps: 'nothing' } }]);
    expect((await w.remove(w.camp, programCoachId)).endedAccess).toBe(true);
    expect(await w.membershipOf(w.stranger)).toBeNull();
    expect((await w.stored()).staffCount).toBe(staffCount);
    await expect(w.registrants(w.stranger)).rejects.toThrow('Not allowed');
  });

  test.each(['manages a league', 'coaches another program'])(
    'who also %s takes only the camp away',
    async (also) => {
      const w = await world();
      const leagueIds = also === 'manages a league' ? [w.league] : [];
      await w.t.run((ctx) =>
        insertMembership(ctx, w.stranger.userId, w.organizationId, 'assigned', { leagueIds }),
      );
      const { programCoachId } = await w.add(w.camp, emailOf('stranger'));
      if (leagueIds.length === 0) await w.add(w.training, emailOf('stranger'));
      expect(await w.coaches(w.camp)).toMatchObject([{ access: { keeps: 'other' } }]);
      const { staffCount } = await w.stored();
      await w.remove(w.camp, programCoachId);
      expect(await w.membershipOf(w.stranger)).toMatchObject({ role: 'assigned', leagueIds });
      expect((await w.stored()).staffCount).toBe(staffCount);
      await expect(w.registrants(w.stranger)).rejects.toThrow('Not allowed');
    },
  );

  test.each(['owner', 'admin'] as const)('who is an %s keeps the role', async (role) => {
    const w = await world();
    const { programCoachId } = await w.add(w.camp, emailOf(w[role].name));
    expect(await w.coaches(w.camp)).toMatchObject([{ access: { keeps: 'program' } }]);
    const before = await w.stored();
    await w.remove(w.camp, programCoachId);
    const after = await w.stored();
    expect(after.memberships).toEqual(before.memberships);
    expect(after.staffCount).toBe(before.staffCount);
  });

  test('who is invited for nothing else ends the invite', async () => {
    const w = await world();
    const { token, programCoachId } = await inviteCoach(w, w.camp, emailOf('stranger'));
    expect((await w.remove(w.camp, programCoachId)).endedAccess).toBe(true);
    const { invites, pendingInviteCount } = await w.stored();
    expect(invites).toMatchObject([{ status: 'revoked', revokedAt: expect.any(Number) as number }]);
    expect(pendingInviteCount).toBe(0);
    expect(await w.byToken(token)).toEqual({ status: 'invalid' });
  });

  test.each([
    ['an owner', 'owner', 'program'],
    ['an admin', 'admin', 'program'],
    ['a manager of a league', 'assigned', 'other'],
  ] as const)('who is invited as %s leaves the invite pending', async (_, role, keeps) => {
    const w = await world();
    const { token } = await w.invite(NOBODY, role, {
      leagueIds: role === 'assigned' ? [w.league] : [],
    });
    const { programCoachId } = await w.add(w.camp, NOBODY);
    expect(await w.coaches(w.camp)).toMatchObject([{ invite: { keeps } }]);
    await w.remove(w.camp, programCoachId);
    expect((await w.stored()).invites).toMatchObject([{ status: 'pending' }]);
    expect(await w.byToken(token)).toMatchObject({ status: 'valid', role });
  });

  test('with an expired invite ends that invite too, and says no access ended', async () => {
    const w = await world();
    const { programCoachId, expiresAt } = await inviteCoach(w, w.camp, NOBODY);
    vi.setSystemTime(expiresAt);
    expect((await w.remove(w.camp, programCoachId)).endedAccess).toBe(false);
    expect((await w.stored()).pendingInviteCount).toBe(0);
  });
});

describe('the only coach of a training program', () => {
  test('is not removed, and loses the access while the name stays', async () => {
    const w = await world();
    const [{ programCoachId, name }] = await w.coaches(w.training);
    const giveAccess = await w.asAdmin.action(api.programCoaches.giveAccess, {
      ...{ programId: w.training, programCoachId, email: emailOf('stranger') },
    });
    if (giveAccess.kind !== 'invited') throw new Error('The address was not invited');
    await w.accept(w.stranger, giveAccess.token);
    expect(await refusal(w.remove(w.training, programCoachId))).toEqual({
      ...{ code: 'lastCoach', message: LAST_COACH_MESSAGE },
    });
    expect(await w.trainingRole(w.stranger)).toBe('coach');

    const coach = { programId: w.training, programCoachId };
    await w.asAdmin.mutation(api.programCoaches.endAccess, coach);
    expect(await w.membershipOf(w.stranger)).toBeNull();
    await expect(w.trainingRole(w.stranger)).rejects.toThrow();
    expect(await w.coaches(w.training)).toEqual([{ programCoachId, name }]);
    const page = await w.t.query(api.trainings.getPublicPage, TRAINING_SLUGS);
    expect(page?.coachNames).toEqual([name]);
  });

  test('who is gone is said to be gone by endAccess', async () => {
    const w = await world();
    const { programCoachId } = await w.add(w.training, NOBODY);
    await w.remove(w.training, programCoachId);
    const coach = { programId: w.training, programCoachId };
    expect(await refusal(w.asAdmin.mutation(api.programCoaches.endAccess, coach))).toEqual(
      COACH_GONE,
    );
  });
});

test('nobody but an owner or admin of the organization invites a coach or ends an invite, and nothing is written', async () => {
  const w = await world();
  const { programCoachId, token } = await inviteCoach(w, w.camp, emailOf('stranger'));
  await w.accept(w.stranger, token);
  const { programCoachId: nameOnly } = await w.asAdmin.action(api.programCoaches.add, {
    ...{ programId: w.camp, name: 'Priya Nair' },
  });
  const manager = (await w.membershipOf(w.campManager))!;
  await w.t.run((ctx) => ctx.db.patch('memberships', manager._id, { programIds: [w.camp] }));
  const before = await w.stored();
  const programId = w.camp;
  const refused = [
    [w.t, 'Sign in required'],
    [w.as(w.campManager), 'Not allowed'],
    [w.as(w.stranger), 'Not allowed'],
    [w.as(w.foreignAdmin), 'Not allowed'],
  ] as const;
  for (const [caller, message] of refused) {
    const email = NOBODY;
    const one = { programId, programCoachId };
    for (const attempt of [
      () => caller.action(api.programCoaches.add, { programId, name: 'Lee Cole', email }),
      () =>
        caller.action(api.programCoaches.giveAccess, {
          ...{ programId, programCoachId: nameOnly, email },
        }),
      () => caller.mutation(api.programCoaches.remove, one),
      () => caller.mutation(api.programCoaches.endAccess, one),
    ]) {
      await expect(attempt()).rejects.toThrow(message);
    }
  }
  expect(await w.stored()).toEqual(before);
});
