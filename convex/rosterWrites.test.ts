/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import {
  addRosterEntry,
  insertFreeAgent,
  insertPlacedFreeAgent,
  insertTeamWithCaptain,
  removeRosterEntry,
} from './lib/rosterWrites';
import { TEAM_MESSAGES } from './lib/teamInput';
import { insertSeason, insertTenant, type NewSeason, defaultDivision } from './lib/tenantWrites';
import schema from './schema';
import { modules } from './test.setup';

const SEASON: NewSeason = {
  name: 'Summer 2030',
  slug: 'summer-2030',
  startDate: '2030-06-01',
  endDate: '2030-08-30',
  registrationDeadline: '2030-05-20',
  playersPerSide: 4,
  minimumRosterSize: 4,
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const organizationId = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Beach', address: '1 Alpha St' }],
      leagues: [
        {
          name: 'Coed 4s',
          sport: 'beachVolleyball',
          locations: ['Alpha Beach'],
          division: defaultDivision('beachVolleyball'),
        },
      ],
    });
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organizationId).eq('slug', 'coed-4s'),
      )
      .unique())!;
    const summer = await insertSeason(ctx, league, SEASON, 'published');
    const fall = await insertSeason(
      ctx,
      league,
      { ...SEASON, name: 'Fall 2030', slug: 'fall-2030' },
      'published',
    );
    const user = (name: string) =>
      ctx.db.insert('users', { authUserId: name, name, adultConfirmedAt: 1 });
    return {
      summer,
      fall,
      ana: await user('ana'),
      ben: await user('ben'),
      cy: await user('cy'),
    };
  });
  return { t, ...ids };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const seasonOf = async (ctx: MutationCtx, id: Id<'seasons'>) => (await ctx.db.get('seasons', id))!;
const teamOf = async (ctx: MutationCtx, id: Id<'teams'>) => (await ctx.db.get('teams', id))!;

function refusalOf(failure: unknown): unknown {
  return failure instanceof ConvexError ? failure.data : failure;
}

async function expectCountersMatchRecount({ t }: Setup): Promise<void> {
  await t.run(async (ctx) => {
    const entries = await ctx.db.query('rosterEntries').collect();
    for (const team of await ctx.db.query('teams').collect()) {
      const rostered = entries.filter((e) => e.teamId === team._id && e.status === 'rostered');
      expect(team.rosterCount).toBe(rostered.length);
    }
    const teams = await ctx.db.query('teams').collect();
    for (const season of await ctx.db.query('seasons').collect()) {
      expect(season.teamCount).toBe(teams.filter((team) => team.seasonId === season._id).length);
    }
  });
}

describe('rosterWrites, called directly', () => {
  test('a team starts with its captain as its only rostered entry, and the counters move by one', async () => {
    const s = await setup();
    const teamId = await s.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      }),
    );
    await s.t.run(async (ctx) => {
      const team = await teamOf(ctx, teamId);
      expect(team).toMatchObject({ name: 'Sand Sharks', sortName: 'sand sharks', rosterCount: 1 });
      const entries = await ctx.db.query('rosterEntries').collect();
      expect(entries).toEqual([
        expect.objectContaining({
          teamId,
          userId: s.ana,
          status: 'rostered',
          source: 'captain',
          addedByUserId: s.ana,
        }),
      ]);
      expect((await seasonOf(ctx, s.summer)).teamCount).toBe(1);
    });
    await expectCountersMatchRecount(s);
  });

  test('refuses a second rostered entry for the same user on the same team', async () => {
    const s = await setup();
    const failure = await s.t
      .run(async (ctx) => {
        const teamId = await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
          name: 'Sand Sharks',
          captainUserId: s.ana,
        });
        await addRosterEntry(ctx, await teamOf(ctx, teamId), {
          userId: s.ana,
          source: 'invite',
          addedByUserId: s.ana,
        });
      })
      .catch(refusalOf);
    expect(failure).toEqual({
      code: 'alreadyOnTeam',
      teamName: 'Sand Sharks',
      message: 'Already on the team.',
    });
    await s.t.run(async (ctx) => {
      expect(await ctx.db.query('rosterEntries').collect()).toEqual([]);
    });
  });

  test('refuses a rostered entry on another team of the same season, naming the first team', async () => {
    const s = await setup();
    const teamId = await s.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      }),
    );
    const other = await s.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Net Results',
        captainUserId: s.ben,
      }),
    );
    await s.t.run(async (ctx) =>
      addRosterEntry(ctx, await teamOf(ctx, teamId), {
        userId: s.cy,
        source: 'invite',
        addedByUserId: s.ana,
      }),
    );
    const failure = await s.t
      .run(async (ctx) =>
        addRosterEntry(ctx, await teamOf(ctx, other), {
          userId: s.cy,
          source: 'placement',
          addedByUserId: s.ben,
        }),
      )
      .catch(refusalOf);
    expect(failure).toEqual({
      code: 'alreadyOnAnotherTeam',
      teamName: 'Sand Sharks',
      message: 'Already on Sand Sharks in this season.',
    });
    await expectCountersMatchRecount(s);
  });

  test('adds the same user to a team of another season', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
      await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.fall), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
    });
    await s.t.run(async (ctx) => {
      expect(await ctx.db.query('teams').collect()).toHaveLength(2);
      expect((await seasonOf(ctx, s.fall)).teamCount).toBe(1);
    });
    await expectCountersMatchRecount(s);
  });

  test('a removed entry keeps its row, lowers the count, and no longer blocks another team', async () => {
    const s = await setup();
    const teamId = await s.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      }),
    );
    await s.t.run(async (ctx) => {
      await addRosterEntry(ctx, await teamOf(ctx, teamId), {
        userId: s.cy,
        source: 'invite',
        addedByUserId: s.ana,
      });
      const entry = (await ctx.db.query('rosterEntries').collect()).find((e) => e.userId === s.cy)!;
      await removeRosterEntry(ctx, entry, s.ana);
      await removeRosterEntry(ctx, entry, s.ana);
    });
    await s.t.run(async (ctx) => {
      const removed = (await ctx.db.query('rosterEntries').collect()).find(
        (e) => e.userId === s.cy,
      );
      expect(removed).toMatchObject({ status: 'removed', removedByUserId: s.ana });
      expect(removed?.removedAt).toBeGreaterThan(0);
      expect((await teamOf(ctx, teamId)).rosterCount).toBe(1);
      await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Net Results',
        captainUserId: s.cy,
      });
    });
    await expectCountersMatchRecount(s);
  });

  test('a season with no team count is recounted when a team registers, and the release backfill sets the rest', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('seasons', s.summer, { teamCount: undefined });
      await ctx.db.patch('seasons', s.fall, { teamCount: undefined });
      await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
    });
    expect((await s.t.action(internal.releaseBackfill.run, {})).backfilled.teamCounts).toBe(1);
    expect((await s.t.action(internal.releaseBackfill.run, {})).backfilled.teamCounts).toBe(0);
    await expectCountersMatchRecount(s);
  });
});

describe('rosterWrites: one place per person per season, free agents included', () => {
  const WAITING = { code: 'waitingFreeAgent', message: TEAM_MESSAGES.waitingFreeAgent };

  async function withTeamAndWaitingFreeAgent(s: Setup) {
    return s.t.run(async (ctx) => {
      const teamId = await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
      await insertFreeAgent(ctx, await seasonOf(ctx, s.summer), s.ben);
      return teamId;
    });
  }

  test.each(['captain', 'invite'] as const)(
    'refuses a waiting free agent an entry with source %s, and writes nothing',
    async (source) => {
      const s = await setup();
      const teamId = await withTeamAndWaitingFreeAgent(s);
      const failure = await s.t
        .run(async (ctx) =>
          addRosterEntry(ctx, await teamOf(ctx, teamId), {
            userId: s.ben,
            source,
            addedByUserId: s.ana,
          }),
        )
        .catch((error: unknown) => error);
      expect(refusalOf(failure)).toEqual(WAITING);
      await s.t.run(async (ctx) => {
        expect(await ctx.db.query('rosterEntries').collect()).toHaveLength(1);
        expect((await teamOf(ctx, teamId)).rosterCount).toBe(1);
      });
    },
  );

  test('refuses a waiting free agent a team of their own, and writes no team', async () => {
    const s = await setup();
    await withTeamAndWaitingFreeAgent(s);
    const failure = await s.t
      .run(async (ctx) =>
        insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
          name: 'Net Results',
          captainUserId: s.ben,
        }),
      )
      .catch((error: unknown) => error);
    expect(refusalOf(failure)).toEqual(WAITING);
    await s.t.run(async (ctx) => {
      expect(await ctx.db.query('teams').collect()).toHaveLength(1);
      expect((await seasonOf(ctx, s.summer)).teamCount).toBe(1);
    });
    await expectCountersMatchRecount(s);
  });

  test('a placement adds the waiting free agent, and another season is not blocked', async () => {
    const s = await setup();
    const teamId = await withTeamAndWaitingFreeAgent(s);
    await s.t.run(async (ctx) => {
      await addRosterEntry(ctx, await teamOf(ctx, teamId), {
        userId: s.ben,
        source: 'placement',
        addedByUserId: s.ana,
      });
      await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.fall), {
        name: 'Fall Team',
        captainUserId: s.ben,
      });
    });
    await expectCountersMatchRecount(s);
  });

  test('a free agent is no roster entry and changes no count', async () => {
    const s = await setup();
    const teamId = await withTeamAndWaitingFreeAgent(s);
    await s.t.run(async (ctx) => {
      const freeAgents = await ctx.db.query('freeAgents').collect();
      expect(freeAgents).toEqual([
        expect.objectContaining({ seasonId: s.summer, userId: s.ben, status: 'waiting' }),
      ]);
      const entries = await ctx.db.query('rosterEntries').collect();
      expect(entries.map((entry) => entry.userId)).toEqual([s.ana]);
      expect((await teamOf(ctx, teamId)).rosterCount).toBe(1);
    });
    await expectCountersMatchRecount(s);
  });
});

describe('rosterWrites: insertPlacedFreeAgent', () => {
  async function withTeamAndWaiting(s: Setup) {
    return s.t.run(async (ctx) => {
      const teamId = await insertTeamWithCaptain(ctx, await seasonOf(ctx, s.summer), {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
      await insertFreeAgent(ctx, await seasonOf(ctx, s.summer), s.ben);
      return teamId;
    });
  }

  test('writes the placement entry and the placed row, and counts the entry', async () => {
    const s = await setup();
    const teamId = await s.t.run(async (ctx) => {
      const season = await seasonOf(ctx, s.summer);
      const id = await insertTeamWithCaptain(ctx, season, {
        name: 'Sand Sharks',
        captainUserId: s.ana,
      });
      await insertPlacedFreeAgent(ctx, await teamOf(ctx, id), s.ben);
      return id;
    });
    await s.t.run(async (ctx) => {
      expect(await ctx.db.query('freeAgents').collect()).toEqual([
        expect.objectContaining({ userId: s.ben, status: 'placed', placedTeamId: teamId }),
      ]);
      expect((await teamOf(ctx, teamId)).rosterCount).toBe(2);
    });
    await expectCountersMatchRecount(s);
  });

  test('refuses a person who already has a free-agent row, and writes nothing', async () => {
    const s = await setup();
    const teamId = await withTeamAndWaiting(s);
    const failure = await s.t
      .run(async (ctx) => insertPlacedFreeAgent(ctx, await teamOf(ctx, teamId), s.ben))
      .catch((error: unknown) => error);
    expect(refusalOf(failure)).toEqual({
      code: 'alreadyFreeAgent',
      message: TEAM_MESSAGES.alreadyFreeAgent,
    });
    await s.t.run(async (ctx) => {
      expect(await ctx.db.query('freeAgents').collect()).toHaveLength(1);
      expect(await ctx.db.query('rosterEntries').collect()).toHaveLength(1);
    });
  });
});
