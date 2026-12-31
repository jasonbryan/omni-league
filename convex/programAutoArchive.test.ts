/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AFTER_THE_LAST_DAY, archiveWorld, type ArchiveWorld } from './archiveWorld.setup';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import crons from './crons';
import { AUTO_ARCHIVED_TYPES, comingAutoArchiveDay } from './lib/autoArchive';
import { addCalendarDays } from './lib/registration';
import { insertDraftTournament, publishTournament } from './lib/tenantWrites';
import { stubPaymentEnv } from './paymentWorld.setup';
import * as programAutoArchive from './programAutoArchive';
import { NEW_TOURNAMENT, OPEN_NOW, type Person } from './tournamentWorld.setup';

const { AUTO_ARCHIVE_BATCH, ...runFunctions } = programAutoArchive;

type AutoArchivedType = (typeof AUTO_ARCHIVED_TYPES)[number];

/** The last day of each published program that `archiveWorld` makes and the run can archive. */
const LAST_DAY: Record<AutoArchivedType, string> = {
  tournament: '2030-06-02',
  camp: '2030-06-14',
  training: '2030-06-18',
};

const RUN_TIME = 'T12:11:00Z';

/** What the cron does on a day, with everything it schedules. */
async function runOn({ t }: Pick<ArchiveWorld, 't'>, date: string) {
  vi.setSystemTime(Date.parse(date + RUN_TIME));
  await t.mutation(internal.programAutoArchive.start, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

const statusOf = async (w: ArchiveWorld, programId: Id<'programs'>) =>
  (await w.programOf(programId))!.status;

const patchProgram = (w: ArchiveWorld, type: AutoArchivedType, fields: Partial<Doc<'programs'>>) =>
  w.t.run((ctx) => ctx.db.patch('programs', w.programs.published[type], fields));

beforeEach(() => {
  vi.useFakeTimers({ now: OPEN_NOW });
  stubPaymentEnv();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(AUTO_ARCHIVED_TYPES)('a finished %s', (type) => {
  const lastDay = LAST_DAY[type];
  const runDay = addCalendarDays(lastDay, 8);

  test('stays for 7 full days after its finish day, and the next day’s run archives it as Archive by hand does', async () => {
    const byHand = await archiveWorld();
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await runOn(w, addCalendarDays(lastDay, 7));
    expect(await statusOf(w, programId)).toBe('published');
    await runOn(w, runDay);
    expect(await w.programOf(programId)).toMatchObject({
      status: 'archived',
      archivedFrom: 'published',
      archivedAutomatically: true,
    });

    const slugsArchived = (await w.rows()).programs
      .filter(({ status }) => status === 'archived')
      .map(({ slug }) => slug);
    for (const program of (await byHand.rows()).programs) {
      if (slugsArchived.includes(program.slug)) await byHand.archive(program._id);
    }
    const effects = async (world: ArchiveWorld) =>
      JSON.parse(
        JSON.stringify(await world.rows(), (key, value: unknown) =>
          ['archivedAutomatically', '_creationTime'].includes(key) ? undefined : value,
        ),
      ) as unknown;
    expect(await effects(w)).toEqual(await effects(byHand));
  });

  test('is archived by a run long after it finished, and a second run changes nothing', async () => {
    const w = await archiveWorld();
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, w.programs.published[type])).toBe('archived');
    const before = await w.rows();
    await runOn(w, '2031-01-01');
    await runOn(w, '2031-01-02');
    expect(await w.rows()).toEqual(before);
  });

  test('is left alone as a draft', async () => {
    const w = await archiveWorld();
    await w.t.run(async (ctx) => {
      for (const each of ['camp', 'training'] as const) {
        await ctx.db.patch('programs', w.programs.draft[each], { endDate: '2030-06-02' });
      }
    });
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, w.programs.draft[type])).toBe('draft');
  });

  test('is not archived again once restored, until it finishes on a later day', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await runOn(w, runDay);
    expect(await w.restore(programId)).toEqual({ status: 'published' });
    const restored = (await w.programOf(programId))!;
    expect(restored.keptFinishDay).toBe(lastDay);
    expect(restored).not.toHaveProperty('archivedAutomatically');
    await runOn(w, addCalendarDays(runDay, 1));
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, programId)).toBe('published');

    await finishLater(w, type, '2031-02-10');
    await runOn(w, '2031-02-17');
    expect(await statusOf(w, programId)).toBe('published');
    await runOn(w, '2031-02-18');
    expect(await statusOf(w, programId)).toBe('archived');
  });

  test('restored before it finishes is still archived a week after it does', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await w.archive(programId);
    expect(await w.programOf(programId)).not.toHaveProperty('archivedAutomatically');
    await w.restore(programId);
    expect(await w.programOf(programId)).not.toHaveProperty('keptFinishDay');
    await runOn(w, runDay);
    expect(await statusOf(w, programId)).toBe('archived');
  });

  test('archived by hand and restored after it finished is not archived by itself', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    vi.setSystemTime(Date.parse(addCalendarDays(lastDay, 1) + RUN_TIME));
    await w.archive(programId);
    await w.restore(programId);
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, programId)).toBe('published');
  });
});

/** Moves the program's last day, as a new session or class, or an edit of its dates does. */
async function finishLater(w: ArchiveWorld, type: AutoArchivedType, endDate: string) {
  await patchProgram(w, type, { endDate });
  await w.t.run(async (ctx) => {
    if (type === 'tournament') await ctx.db.patch('tournaments', w.gulf, { endDate });
  });
}

describe('a league', () => {
  test('stays published however long ago its seasons ended, is no part of the run, and its page gives no days', async () => {
    const w = await archiveWorld();
    const { league } = w.programs.published;
    await runOn(w, '2032-01-01');
    expect(await statusOf(w, league)).toBe('published');
    const types = await w.t.run(async (ctx) =>
      (await ctx.db.system.query('_scheduled_functions').collect()).flatMap(({ name, args }) =>
        name.endsWith('findDue') ? [(args[0] as { type: string }).type] : [],
      ),
    );
    expect(types.sort()).toEqual(['camp', 'tournament', 'training']);
    const page = await w
      .as(w.admin)
      .query(api.leagues.getOrganizerContext, { orgSlug: 'org-a', leagueSlug: 'coed-4s' });
    expect(page).toMatchObject({ status: 'published' });
    expect(page).not.toHaveProperty('autoArchive');
  });

  test('archived by hand and restored once its seasons ended keeps no finish day', async () => {
    const w = await archiveWorld();
    const { league } = w.programs.published;
    vi.setSystemTime(Date.parse(AFTER_THE_LAST_DAY + RUN_TIME));
    await w.archive(league);
    expect(await w.programOf(league)).toMatchObject({ status: 'archived' });
    expect(await w.restore(league)).toEqual({ status: 'published' });
    expect(await w.programOf(league)).not.toHaveProperty('keptFinishDay');
  });
});

describe('the finish day of a tournament', () => {
  type Game = Pick<Doc<'tournamentGames'>, 'stage' | 'round'> & { wonAt?: string };

  async function withGames(games: Game[]) {
    const w = await archiveWorld();
    const ids = await w.t.run(async (ctx) => {
      const team = (name: string) =>
        ctx.db.insert('teams', {
          organizationId: w.a,
          tournamentId: w.gulf,
          name,
          sortName: name,
          captainUserId: w.captain.userId,
          rosterCount: 2,
          pendingInviteCount: 0,
          createdAt: 1,
        });
      const teamIds = [await team('a'), await team('b')];
      const inserted = [];
      for (const [slot, { stage, round, wonAt }] of games.entries()) {
        inserted.push(
          await ctx.db.insert('tournamentGames', {
            tournamentId: w.gulf,
            stage,
            round,
            slot: slot + 1,
            teamIds,
            ...(wonAt !== undefined && won(teamIds[0], wonAt)),
          }),
        );
      }
      return inserted;
    });
    return { w, ids, programId: w.programs.published.tournament };
  }

  const won = (winnerTeamId: Id<'teams'>, at: string) => ({
    winnerTeamId,
    resultEnteredAt: Date.parse(at),
  });

  test('is the day its latest result was entered, whichever game it is', async () => {
    const { w, programId } = await withGames([
      { stage: 'pool', round: 1, wonAt: '2030-06-05T11:59:59Z' },
      { stage: 'bracket', round: 1, wonAt: '2030-06-02T18:00:00Z' },
    ]);
    await runOn(w, '2030-06-11');
    expect(await statusOf(w, programId)).toBe('published');
    await runOn(w, '2030-06-12');
    expect(await statusOf(w, programId)).toBe('archived');
  });

  test('is the next day for a result entered a second later', async () => {
    const { w, programId } = await withGames([
      { stage: 'pool', round: 1, wonAt: '2030-06-05T12:00:00Z' },
      { stage: 'bracket', round: 1, wonAt: '2030-06-02T18:00:00Z' },
    ]);
    await runOn(w, '2030-06-12');
    expect(await statusOf(w, programId)).toBe('published');
    await runOn(w, '2030-06-13');
    expect(await statusOf(w, programId)).toBe('archived');
  });

  test('moving back after a restore, by a cleared result, archives nothing', async () => {
    const { w, ids, programId } = await withGames([
      { stage: 'pool', round: 1, wonAt: '2030-06-05T13:00:00Z' },
      { stage: 'bracket', round: 1, wonAt: '2030-06-02T18:00:00Z' },
    ]);
    await runOn(w, '2030-06-13');
    await w.restore(programId);
    expect((await w.programOf(programId))!.keptFinishDay).toBe('2030-06-05');
    await w.t.run((ctx) => ctx.db.patch('tournamentGames', ids[0], { resultEnteredAt: undefined }));
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, programId)).toBe('published');
  });

  const EARLY = '2030-06-01T18:00:00Z';
  test.each<[string, Game[]]>([
    ['pool games and no bracket', [{ stage: 'pool', round: 1, wonAt: EARLY }]],
    [
      'a final with no result',
      [
        { stage: 'bracket', round: 1, wonAt: EARLY },
        { stage: 'bracket', round: 2 },
      ],
    ],
    [
      'a grand final with no result',
      [
        { stage: 'bracket', round: 1, wonAt: EARLY },
        { stage: 'losers', round: 1, wonAt: EARLY },
        { stage: 'grandFinal', round: 1 },
      ],
    ],
  ])('waits while it has %s, and a restore remembers its days so far', async (_case, games) => {
    const { w, ids, programId } = await withGames(games);
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, programId)).toBe('published');

    await w.archive(programId);
    await w.restore(programId);
    expect((await w.programOf(programId))!.keptFinishDay).toBe('2030-06-02');
    await w.t.run(async (ctx) => {
      const last = (await ctx.db.get('tournamentGames', ids.at(-1)!))!;
      const champion = won(last.teamIds[0]!, '2031-01-03T18:00:00Z');
      if (last.stage === 'pool') {
        const { tournamentId, round, slot, teamIds } = last;
        const final = { tournamentId, stage: 'bracket' as const, round, slot, teamIds };
        await ctx.db.insert('tournamentGames', { ...final, ...champion });
      } else await ctx.db.patch('tournamentGames', last._id, champion);
    });
    await runOn(w, '2031-01-10');
    expect(await statusOf(w, programId)).toBe('published');
    await runOn(w, '2031-01-11');
    expect(await statusOf(w, programId)).toBe('archived');
  });
});

describe('a program the run leaves alone', () => {
  test.each(['camp', 'training'] as const)('is a published %s with no dates', async (type) => {
    const w = await archiveWorld();
    await patchProgram(w, type, { endDate: undefined });
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, w.programs.published[type])).toBe('published');
  });

  test('is one that Archive by hand would refuse', async () => {
    const w = await archiveWorld();
    await w.t.run((ctx) =>
      ctx.db.patch('campSessions', w.sessionId, { endDate: '2031-02-01', registeredCount: 1 }),
    );
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, w.programs.published.camp)).toBe('published');
  });

  test('is one that got a later date after its page was read', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published.training;
    await patchProgram(w, 'training', { endDate: '2031-01-01' });
    vi.setSystemTime(Date.parse(`2031-01-01${RUN_TIME}`));
    await w.t.mutation(internal.programAutoArchive.archiveIfDue, { programId });
    expect(await statusOf(w, programId)).toBe('published');
  });
});

describe('the daily run', () => {
  async function insertTournaments(ctx: MutationCtx, w: ArchiveWorld, count: number) {
    const ids: Id<'programs'>[] = [];
    for (let index = 0; index < count; index++) {
      const id = await insertDraftTournament(ctx, w.a, {
        ...NEW_TOURNAMENT,
        name: `Open ${index}`,
        slug: `open-${index}`,
        locationIds: [],
      });
      const tournament = (await ctx.db.get('tournaments', id))!;
      await publishTournament(ctx, tournament, {
        feePercentBps: 500,
        feeFloorCents: 200,
        feeShownToPayer: false,
      });
      ids.push(tournament.programId);
    }
    return ids;
  }

  test('reads its programs in batches, past a full batch that stays published', async () => {
    const w = await archiveWorld();
    const ids = await w.t.run((ctx) => insertTournaments(ctx, w, AUTO_ARCHIVE_BATCH * 2 + 5));
    const kept = ids.slice(0, AUTO_ARCHIVE_BATCH + 1);
    await w.t.run(async (ctx) => {
      for (const id of kept) await ctx.db.patch('programs', id, { keptFinishDay: '2030-06-02' });
    });
    await runOn(w, '2030-06-10');
    const { programs } = await w.rows();
    const published = programs.filter(
      ({ _id, status }) => ids.includes(_id) && status !== 'archived',
    );
    expect(published.map(({ _id }) => _id).sort()).toEqual([...kept].sort());
    const pages = await w.t.run(async (ctx) =>
      (await ctx.db.system.query('_scheduled_functions').collect()).filter(
        ({ name, args }) =>
          name.endsWith('findDue') && (args[0] as { type: string }).type === 'tournament',
      ),
    );
    expect(pages).toHaveLength(3);
  });

  test('archives the others when one cannot be read and one cannot be archived, which stays whole', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const w = await archiveWorld();
    const { tournament, camp, training } = w.programs.published;
    const [other, unread, spare] = await w.t.run((ctx) => insertTournaments(ctx, w, 3));
    // Two tournaments of one program make its lookup throw.
    await w.t.run(async (ctx) => {
      const tournament = await ctx.db
        .query('tournaments')
        .withIndex('by_programId', (q) => q.eq('programId', spare))
        .unique();
      await ctx.db.patch('tournaments', tournament!._id, { programId: unread });
    });
    await w.t.run((ctx) => ctx.db.delete('camps', w.campId));
    const campProgram = await w.programOf(camp);
    await runOn(w, '2031-01-01');
    expect(await statusOf(w, unread)).toBe('published');
    expect(await w.programOf(camp)).toEqual(campProgram);
    for (const id of [tournament, training, other]) expect(await statusOf(w, id)).toBe('archived');
    expect(logged).toHaveBeenCalledWith(
      `Program ${unread} was not checked for archiving`,
      expect.any(Error),
    );
  });

  test('is started by a daily cron after the UTC−12 day turns, and by no public function', () => {
    const [name, cron] = Object.entries(crons.crons).find(
      ([, { name: called }]) => called === 'programAutoArchive:start',
    )!;
    expect(name).toBe('archive programs that finished more than a week ago');
    expect(cron.schedule).toEqual({ type: 'daily', hourUTC: 12, minuteUTC: 11 });
    expect(Object.keys(runFunctions).sort()).toEqual(['archiveIfDue', 'findDue', 'start']);
    for (const [name, exported] of Object.entries(runFunctions)) {
      const { isInternal, isPublic } = exported as { isInternal?: boolean; isPublic?: boolean };
      expect({ name, isInternal, isPublic }).toEqual({
        name,
        isInternal: true,
        isPublic: undefined,
      });
    }
  });
});

describe('the archive day a page gives', () => {
  test.each([
    ['the day after 7 full days', '2027-01-07T00:00:00Z', '2027-01-14'],
    ['the same day until its run', '2027-01-14T12:10:59Z', '2027-01-14'],
    ['the next run’s day once its own has passed', '2027-01-14T12:11:00Z', '2027-01-15'],
    ['the run later today when it is long past', '2027-03-01T09:00:00Z', '2027-03-01'],
  ])('is %s', (_case, now, day) => {
    expect(comingAutoArchiveDay('2027-01-06', Date.parse(now))).toBe(day);
  });
});

describe.each(AUTO_ARCHIVED_TYPES)('the management page of a %s', (type) => {
  const lastDay = LAST_DAY[type];
  const days = { autoArchive: { lastDay, finishDay: lastDay } };

  function pageOf(w: ArchiveWorld, who: Pick<Person, 'authUserId' | 'name'>) {
    const caller = w.as(who);
    const orgSlug = 'org-a';
    return {
      tournament: () =>
        caller.query(api.tournaments.getForManagement, {
          orgSlug,
          tournamentSlug: 'gulf-coast-beach-open',
        }),
      camp: () =>
        caller.query(api.camps.getForManagement, { orgSlug, campSlug: 'gulf-skills-camp' }),
      training: () =>
        caller.query(api.trainings.getForManagement, { orgSlug, trainingSlug: 'serving-clinic' }),
    }[type]();
  }

  /** Someone on the staff with no role over the organization, who runs the program or coaches it. */
  const assigned = (w: ArchiveWorld, coaches: boolean) =>
    w.t.run(async (ctx) => {
      const program = (await ctx.db.get('programs', w.programs.published[type]))!;
      const name = coaches ? 'coach' : 'manager';
      const who = { name, authUserId: `auth-${name}` };
      const userId = await ctx.db.insert('users', { ...who, adultConfirmedAt: 1 });
      await ctx.db.insert('memberships', {
        userId,
        organizationId: w.a,
        role: 'assigned',
        leagueIds: [],
        programIds: coaches ? [] : [program._id],
      });
      if (coaches) {
        const coach = { organizationId: w.a, programId: program._id, name, position: 9, userId };
        await ctx.db.insert('programCoaches', coach);
      }
      return who;
    });

  test('gives an owner, an admin, and a manager its last and finish days, and a coach neither', async () => {
    const w = await archiveWorld();
    for (const who of [w.owner, w.admin, await assigned(w, false)]) {
      expect(await pageOf(w, who), who.name).toMatchObject(days);
    }
    if (type === 'tournament') return;
    const seen = await pageOf(w, await assigned(w, true));
    expect(seen).toMatchObject({ role: 'coach' });
    expect(seen).not.toHaveProperty('autoArchive');
  });

  test('gives no days once a restore kept it, and says the run archived it, not a person', async () => {
    const w = await archiveWorld();
    const programId = w.programs.published[type];
    await runOn(w, AFTER_THE_LAST_DAY);
    const archived = await pageOf(w, w.admin);
    expect(archived).toMatchObject({ status: 'archived', archivedAutomatically: true });
    expect(archived).not.toHaveProperty('autoArchive');

    await w.restore(programId);
    const restored = await pageOf(w, w.admin);
    expect(restored).toMatchObject({ status: 'published' });
    expect(restored).not.toHaveProperty('autoArchive');
    expect(restored).not.toHaveProperty('archivedAutomatically');

    await w.archive(programId);
    expect(await pageOf(w, w.admin)).not.toHaveProperty('archivedAutomatically');
  });
});

test('the page of an undecided tournament and of a draft gives no days', async () => {
  const w = await archiveWorld();
  await w.t.run((ctx) =>
    ctx.db.insert('tournamentGames', {
      tournamentId: w.gulf,
      stage: 'bracket',
      round: 1,
      slot: 1,
      teamIds: [null, null],
    }),
  );
  for (const tournamentSlug of ['gulf-coast-beach-open', 'draft-open']) {
    const page = await w
      .as(w.admin)
      .query(api.tournaments.getForManagement, { orgSlug: 'org-a', tournamentSlug });
    expect(page, tournamentSlug).toMatchObject({ role: 'admin' });
    expect(page, tournamentSlug).not.toHaveProperty('autoArchive');
  }
});
