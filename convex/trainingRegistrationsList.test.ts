/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { ParticipantName } from './lib/individualRegistration';
import { setTrainingClassStatus } from './lib/tenantWrites';
import {
  insertTrainingClassRegistration,
  insertTrainingSeriesRegistration,
} from './lib/trainingRegistrationWrites';
import {
  NOW,
  setupWithPeople as setup,
  type Setup as BaseSetup,
  type SetupWithPeople as Setup,
} from './trainingRegistrations.setup';
import { participantNamed } from './lib/minors';
import { asked } from './savedMinors.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

const SELF = { kind: 'self' } as const;
const MINOR = (minorName: string): ParticipantName => ({ kind: 'minor', minorName });

const classOf = (s: BaseSetup, key: string, index: number) => s.trainings[key].classIds[index];

const listFor = (caller: Setup['admin'], trainingClassId: Id<'trainingClasses'>) =>
  caller.query(api.trainingRegistrations.listForClass, { trainingClassId });

async function registerSeries(
  s: Setup,
  key: string,
  userId: Id<'users'>,
  participant: ParticipantName,
  at = NOW,
) {
  await s.t.run(async (ctx) => {
    const training = (await ctx.db.get('trainings', s.trainings[key].trainingId))!;
    const classes = await Promise.all(
      s.trainings[key].classIds.map((id) => ctx.db.get('trainingClasses', id)),
    );
    const id = await insertTrainingSeriesRegistration(
      ctx,
      training,
      classes.map((row) => row!),
      { userId, participant: await participantNamed(ctx, userId, participant) },
    );
    await ctx.db.patch('trainingRegistrations', id, { createdAt: at });
  });
}

async function registerClass(
  s: Setup,
  key: string,
  index: number,
  userId: Id<'users'>,
  participant: ParticipantName,
  at = NOW,
) {
  await s.t.run(async (ctx) => {
    const training = (await ctx.db.get('trainings', s.trainings[key].trainingId))!;
    const trainingClass = (await ctx.db.get('trainingClasses', classOf(s, key, index)))!;
    const id = await insertTrainingClassRegistration(ctx, training, trainingClass, {
      userId,
      participant: await participantNamed(ctx, userId, participant),
    });
    await ctx.db.patch('trainingRegistrations', id, { createdAt: at });
  });
}

describe('trainingRegistrations.listForClass', () => {
  test('lists series and single-class registrants of the class, each marked, a minor with the guardian’s name and email', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Maya R.'));
    const rows = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(rows.map(({ name, kind, guardian }) => ({ name, kind, guardian }))).toEqual([
      {
        name: 'Maya R.',
        kind: 'class',
        guardian: { name: 'Gail Guardian', email: 'guardian@example.test' },
      },
      { name: 'Pat Player', kind: 'series', guardian: undefined },
    ]);
    expect(Object.keys(rows[1]).sort()).toEqual(['kind', 'name', 'registeredAt', 'registrationId']);
  });

  test('lists a series registrant in every class, and a single-class registrant in its own class only', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    await registerClass(s, 'dropIn', 1, s.zed.userId, SELF);
    const names = async (index: number) =>
      (await listFor(s.admin, classOf(s, 'dropIn', index))).map((row) => row.name);
    expect(await names(0)).toEqual(['Pat Player']);
    expect(await names(1)).toEqual(['Pat Player', 'Zed Zimmer']);
    expect(await names(2)).toEqual(['Pat Player']);
  });

  test('leaves out the registrants of another training program', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    await registerSeries(s, 'open', s.zed.userId, SELF);
    const rows = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(rows.map((row) => row.name)).toEqual(['Pat Player']);
  });

  test('sorts by name regardless of case, kind, and of when each registered', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.zed.userId, SELF, NOW - 3000);
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('maya R.'), NOW - 2000);
    await registerSeries(s, 'dropIn', s.adult.userId, SELF, NOW - 1000);
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Leo R.'), NOW - 500);
    const rows = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(rows.map((row) => row.name)).toEqual(['Leo R.', 'maya R.', 'Pat Player', 'Zed Zimmer']);
  });

  test('gives the time each registration was made', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.adult.userId, SELF, NOW - 86_400_000);
    const [row] = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(row?.registeredAt).toBe(NOW - 86_400_000);
  });

  test('is empty for a class no one registered for', async () => {
    const s = await setup();
    await expect(listFor(s.admin, classOf(s, 'dropIn', 0))).resolves.toEqual([]);
  });

  test('is empty for a cancelled class, whose registrants hold no place in it', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const row = (await ctx.db.get('trainingClasses', classOf(s, 'dropIn', 0)))!;
      await setTrainingClassStatus(ctx, row, 'cancelled');
    });
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    await expect(listFor(s.admin, classOf(s, 'dropIn', 0))).resolves.toEqual([]);
    expect(await listFor(s.admin, classOf(s, 'dropIn', 1))).toHaveLength(1);
  });

  test('lists an organizer assigned to the training program, and an admin', async () => {
    const s = await setup();
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Maya R.'));
    for (const caller of [s.asAssigned, s.admin]) {
      const rows = await listFor(caller, classOf(s, 'dropIn', 0));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ name: 'Maya R.', guardian: { name: 'Gail Guardian' } });
    }
  });

  test.each([
    ['an unauthenticated caller', (s: Setup) => s.signedOut],
    ['an admin of another organization', (s: Setup) => s.asOtherAdmin],
    ['a manager assigned to another training program', (s: Setup) => s.asUnassigned],
    ['a manager assigned to no program', (s: Setup) => s.asLeagueOnly],
    ['a player', (s: Setup) => s.asPlayer],
  ])('refuses %s and returns no name', async (_, caller) => {
    const s = await setup();
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Maya R.'));
    await expect(listFor(caller(s), classOf(s, 'dropIn', 0))).rejects.toThrow(
      /Sign in required|Not allowed/,
    );
  });

  test('refuses a class that was deleted, as it does another organization’s', async () => {
    const s = await setup();
    const gone = classOf(s, 'dropIn', 0);
    await s.t.run((ctx) => ctx.db.delete('trainingClasses', gone));
    await expect(listFor(s.admin, gone)).rejects.toThrow(/Not allowed/);
  });

  test('sends neither a user id nor the participant key', async () => {
    const s = await setup();
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Maya R.'));
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    const text = JSON.stringify(await listFor(s.admin, classOf(s, 'dropIn', 0)));
    for (const secret of [s.guardian.userId, s.guardian.authUserId, s.adult.userId, 'class:']) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain('participantKey');
  });

  test('lists every registrant of a restored class that holds more than its places, so the list matches the count', async () => {
    const s = await setup();
    const trainingId = s.trainings['dropIn'].trainingId;
    const trainingClass = classOf(s, 'dropIn', 0);
    await s.admin.mutation(api.trainingClasses.updatePlaces, {
      trainingClassId: trainingClass,
      places: 5,
    });
    await s.admin.mutation(api.trainingClasses.cancel, { trainingClassId: trainingClass });
    for (let index = 1; index <= 12; index++) {
      await s.alice.mutation(api.trainingRegistrations.register, {
        trainingId,
        participant: await asked(s.alice, MINOR(`Child ${String(index).padStart(2, '0')}`)),
        ageConfirmed: true,
      });
    }
    await s.admin.mutation(api.trainingClasses.restore, { trainingClassId: trainingClass });
    await registerClass(s, 'dropIn', 0, s.zed.userId, SELF);
    const held = await s.t.run((ctx) => ctx.db.get('trainingClasses', trainingClass));
    expect(held).toMatchObject({ places: 5, registeredCount: 13 });
    const rows = await listFor(s.admin, trainingClass);
    expect(rows).toHaveLength(13);
    expect(rows.filter((row) => row.kind === 'series')).toHaveLength(12);
    expect(rows.filter((row) => row.kind === 'class').map((row) => row.name)).toEqual([
      'Zed Zimmer',
    ]);
  });

  test('lists all 12 registrants of a restored class that has 5 places, whatever mix of series and single-class they are', async () => {
    const s = await setup();
    const trainingClass = classOf(s, 'dropIn', 0);
    await s.admin.mutation(api.trainingClasses.updatePlaces, {
      trainingClassId: trainingClass,
      places: 5,
    });
    await s.admin.mutation(api.trainingClasses.cancel, { trainingClassId: trainingClass });
    for (let index = 1; index <= 7; index++) {
      await registerSeries(s, 'dropIn', s.guardian.userId, MINOR(`Series ${index}`));
    }
    for (let index = 1; index <= 5; index++) {
      await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR(`Single ${index}`));
    }
    await s.admin.mutation(api.trainingClasses.restore, { trainingClassId: trainingClass });
    const held = await s.t.run((ctx) => ctx.db.get('trainingClasses', trainingClass));
    expect(held).toMatchObject({ places: 5, status: 'scheduled' });
    const rows = await listFor(s.admin, trainingClass);
    expect(rows).toHaveLength(12);
    expect(rows.filter((row) => row.kind === 'series')).toHaveLength(7);
    expect(rows.filter((row) => row.kind === 'class')).toHaveLength(5);
  });

  test('shows the guardian’s name alone when the sign-in account holding the email is gone', async () => {
    const s = await setup();
    await registerClass(s, 'dropIn', 0, s.guardian.userId, MINOR('Maya R.'));
    await s.t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
        input: { model: 'user', where: [{ field: '_id', value: s.guardian.authUserId }] },
      } as never);
    });
    const rows = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(rows.map(({ name, guardian }) => ({ name, guardian }))).toEqual([
      { name: 'Maya R.', guardian: { name: 'Gail Guardian', email: '' } },
    ]);
  });

  test('names a registrant whose account is gone, with no guardian line', async () => {
    const s = await setup();
    await registerSeries(s, 'dropIn', s.adult.userId, SELF);
    await s.t.run((ctx) => ctx.db.delete('users', s.adult.userId));
    const rows = await listFor(s.admin, classOf(s, 'dropIn', 0));
    expect(rows.map(({ name, guardian }) => ({ name, guardian }))).toEqual([
      { name: 'Removed account', guardian: undefined },
    ]);
  });
});
