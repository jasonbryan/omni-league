/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { api } from './_generated/api';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { addRosterEntry } from './lib/rosterWrites';
import { findOrganizationBySlug } from './lib/seasonLookup';
import { findTournamentBySlugs } from './lib/tournamentLookup';
import {
  checkoutEvent,
  deliver,
  disputeEvent,
  paymentWorld,
  refundEvent,
  stubPaymentEnv,
} from './paymentWorld.setup';
import {
  OPEN_NOW,
  TOURNAMENT_SLUGS,
  tournamentWorld,
  type Person,
  type TournamentWorld,
} from './tournamentWorld.setup';

afterEach(() => {
  vi.useRealTimers();
});

const refusalOf = (failure: unknown) =>
  failure instanceof ConvexError ? (failure.data as Record<string, unknown>) : failure;

const ANY_ID = expect.any(String) as string;

const NEEDS_ONE = [{ kind: 'players', text: 'Needs 1 more player' }];

const register = (s: TournamentWorld, who: Person, name: string, tournamentSlug?: string) =>
  s.as(who).mutation(api.teams.registerForTournament, {
    ...TOURNAMENT_SLUGS,
    ...(tournamentSlug && { tournamentSlug }),
    name,
  });

const list = (s: Pick<TournamentWorld, 't' | 'as'>, who: Person | null, slugs = TOURNAMENT_SLUGS) =>
  (who ? s.as(who) : s.t).query(api.teams.listForTournamentOrganizer, slugs);

// Dig Dynasty's captain account is deleted, so its row has no captain name.
async function registered() {
  vi.useFakeTimers({ now: OPEN_NOW });
  const s = await tournamentWorld();
  const { teamId: crabsId } = await register(s, s.captain, 'Sand Crabs');
  const { teamId: netId } = await register(s, s.rival, 'Net Results');
  const { teamId: digId } = await register(s, s.guardian, 'Dig Dynasty');
  await register(s, s.traveller, 'Elsewhere', 'second-open');
  await s.t.run(async (ctx) => {
    const crabs = (await ctx.db.get('teams', crabsId))!;
    await addRosterEntry(ctx, crabs, {
      userId: s.player.userId,
      source: 'invite',
      addedByUserId: s.captain.userId,
    });
    await ctx.db.patch('teams', crabsId, { pendingInviteCount: 1 });
    await ctx.db.delete('users', s.guardian.userId);
  });
  return { s, crabsId, netId, digId };
}

describe('teams.listForTournamentOrganizer', () => {
  test('lists every team in name order with its captain, roster count, and pending invites, and the tournament total', async () => {
    const { s, crabsId, netId, digId } = await registered();
    const expected = {
      rows: [
        {
          teamId: digId,
          name: 'Dig Dynasty',
          captainName: '',
          rosterCount: 1,
          pendingInviteCount: 0,
          confirmed: false,
          reasons: NEEDS_ONE,
        },
        {
          teamId: netId,
          name: 'Net Results',
          captainName: 'Name rival',
          rosterCount: 1,
          pendingInviteCount: 0,
          confirmed: false,
          reasons: NEEDS_ONE,
        },
        {
          teamId: crabsId,
          name: 'Sand Crabs',
          captainName: 'Name captain',
          rosterCount: 2,
          pendingInviteCount: 1,
          confirmed: true,
          reasons: [],
        },
      ],
      teamCount: 3,
    };
    for (const who of [s.admin, s.assignedOrganizer]) {
      expect(await list(s, who)).toEqual(expected);
    }
  });

  test('gives each row its team price, due, then processing, then paid, to the people who run the tournament', async () => {
    vi.useFakeTimers({ now: OPEN_NOW });
    stubPaymentEnv();
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const world = await paymentWorld({ parent: 'tournament', teamPriceCents: 8_000 });
    await world.addTeam(world.rival, 'Net Results');
    const states = async (who: Person) =>
      (await list(world, who))!.rows.map(({ name, teamPrice }) => [name, teamPrice]);
    const unpaid = ['Net Results', 'due'];
    expect(await states(world.admin)).toEqual([unpaid, ['Sand Sharks', 'due']]);

    await world.start();
    const payment = await world.onlyPayment();
    expect(await states(world.admin)).toEqual([unpaid, ['Sand Sharks', 'due']]);
    await deliver(
      world,
      checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
    );
    expect(await states(world.admin)).toEqual([unpaid, ['Sand Sharks', 'processing']]);
    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
    for (const who of [world.admin, world.assignedOrganizer]) {
      expect(await states(who)).toEqual([unpaid, ['Sand Sharks', 'paid']]);
    }
    expect(await list(world, world.otherOrganizer).catch(refusalOf)).toEqual({
      code: FORBIDDEN_CODE,
    });
  });

  test('says why a team is not confirmed, and keeps a refunded or disputed team confirmed', async () => {
    vi.useFakeTimers({ now: OPEN_NOW });
    stubPaymentEnv();
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const world = await paymentWorld({ parent: 'tournament', teamPriceCents: 8_000 });
    const row = async () => {
      const { confirmed, reasons, teamPriceAdjustment } = (await list(
        world,
        world.assignedOrganizer,
      ))!.rows[0];
      return { confirmed, reasons: reasons.map(({ text }) => text), teamPriceAdjustment };
    };
    expect(await row()).toEqual({
      confirmed: false,
      reasons: ['Needs 1 more player', 'Team price due'],
    });

    await world.start();
    const payment = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed'));
    expect(await row()).toEqual({ confirmed: false, reasons: ['Needs 1 more player'] });
    await world.join(world.player);
    expect(await row()).toEqual({ confirmed: true, reasons: [] });

    await deliver(world, refundEvent(await world.onlyPayment(), { amount_refunded: 2_000 }));
    await deliver(world, disputeEvent(await world.onlyPayment(), 'created'));
    expect(await row()).toEqual({
      confirmed: true,
      reasons: [],
      teamPriceAdjustment: 'Team price: Partly refunded ($20.00) · Disputed',
    });
  });

  test('lists the teams of a full tournament and leaves the waiting team out', async () => {
    vi.useFakeTimers({ now: OPEN_NOW });
    const s = await tournamentWorld();
    const people = [s.captain, s.rival, s.rivalPlayer, s.guardian];
    for (const [index, who] of people.entries()) await register(s, who, `Team ${index + 1}`);
    expect(
      await s.as(s.traveller).mutation(api.teams.registerForTournamentOrWaitlist, {
        ...TOURNAMENT_SLUGS,
        name: 'Late Lobsters',
      }),
    ).toEqual({ status: 'waitlisted', position: 1 });
    const answer = (await list(s, s.admin))!;
    expect(answer.teamCount).toBe(4);
    expect(answer.rows.map((row) => row.name)).toEqual(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
  });

  test('lists nothing for a tournament with no teams', async () => {
    const { s } = await registered();
    expect(await list(s, s.admin, { ...TOURNAMENT_SLUGS, tournamentSlug: 'draft-open' })).toEqual({
      rows: [],
      teamCount: 0,
    });
  });

  test('lists only the teams of the tournament asked for', async () => {
    const { s } = await registered();
    const other = { ...TOURNAMENT_SLUGS, tournamentSlug: 'second-open' };
    expect(await list(s, s.admin, other)).toEqual({
      rows: [
        {
          teamId: ANY_ID,
          name: 'Elsewhere',
          captainName: 'Name traveller',
          rosterCount: 1,
          pendingInviteCount: 0,
          confirmed: false,
          reasons: NEEDS_ONE,
        },
      ],
      teamCount: 1,
    });
  });

  test('reads at most 128 teams, in name order, however many rows the tournament holds', async () => {
    const { s } = await registered();
    const tournamentId = await s.t.run(async (ctx) => {
      const organization = (await findOrganizationBySlug(ctx, 'org-a'))!;
      return (await findTournamentBySlugs(ctx, organization, 'draft-open'))!.tournament._id;
    });
    await s.t.run(async (ctx) => {
      const { organizationId } = (await ctx.db.get('tournaments', tournamentId))!;
      for (let i = 0; i < 130; i++) {
        const name = `Team ${String(i).padStart(3, '0')}`;
        await ctx.db.insert('teams', {
          organizationId,
          tournamentId,
          name,
          sortName: name.toLowerCase(),
          captainUserId: s.captain.userId,
          rosterCount: 1,
          pendingInviteCount: 0,
          createdAt: 0,
        });
      }
    });
    const answer = (await list(s, s.admin, { ...TOURNAMENT_SLUGS, tournamentSlug: 'draft-open' }))!;
    expect(answer.rows).toHaveLength(128);
    expect([answer.rows[0].name, answer.rows[127].name]).toEqual(['Team 000', 'Team 127']);
  });

  test.each([
    'foreignAdmin',
    'otherOrganizer',
    'leagueOrganizer',
    'stranger',
    'captain',
    'player',
  ] as const)('refuses %s', async (who) => {
    const { s } = await registered();
    expect(await list(s, s[who]).catch(refusalOf)).toEqual({ code: FORBIDDEN_CODE });
  });

  test('refuses a signed-out caller', async () => {
    const { s } = await registered();
    expect(await list(s, null).catch(refusalOf)).toEqual({ code: FORBIDDEN_CODE });
  });

  test('answers null for an unknown tournament to staff, and refuses everyone else', async () => {
    const { s } = await registered();
    const unknown = { ...TOURNAMENT_SLUGS, tournamentSlug: 'nope' };
    expect(await list(s, s.admin, unknown)).toBeNull();
    expect(await list(s, s.stranger, unknown).catch(refusalOf)).toEqual({ code: FORBIDDEN_CODE });
    expect(await list(s, s.admin, { ...unknown, orgSlug: 'nope' })).toBeNull();
  });
});
