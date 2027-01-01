/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { AskedParticipant } from './lib/individualRegistration';
import { MAX_SAVED_MINORS } from './lib/minorName';
import { deleteUserRecord } from './lib/users';
import { refusal, stubPaymentEnv } from './paymentWorld.setup';
import {
  REGISTRATIONS,
  SAM,
  registrationWorld,
  type RegistrationKind,
  type RegistrationWorld,
} from './registrationWorld.setup';
import { asked, participantFields } from './savedMinors.setup';
import { OPEN_NOW } from './tournamentWorld.setup';

/** A rename reads pages of 100. */
const MORE_THAN_TWO_PAGES = 230;

const GONE = {
  field: 'minorName',
  code: 'minorGone',
  message: 'This minor is no longer on your account.',
};

beforeEach(() => {
  vi.useFakeTimers({ now: OPEN_NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const freeWorld = (kind: RegistrationKind) => registrationWorld({ kind, priced: false });

const savedSam = async (world: RegistrationWorld): Promise<Id<'minors'>> => {
  const sam = await asked(world.as(world.guardian), SAM);
  if (sam.kind === 'self') throw new Error('Sam R. is a minor');
  return sam.minorId;
};

const mine = (world: RegistrationWorld) => world.as(world.guardian);

const rename = (world: RegistrationWorld, minorId: Id<'minors'>, name: string) =>
  mine(world).mutation(api.minors.rename, { minorId, name });
const remove = (world: RegistrationWorld, minorId: Id<'minors'>) =>
  mine(world).mutation(api.minors.remove, { minorId });
const add = (world: RegistrationWorld, name: string) =>
  mine(world).mutation(api.minors.add, { name });

const everyRow = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) => ({
    registrations: [
      ...(await ctx.db.query('campRegistrations').collect()),
      ...(await ctx.db.query('trainingRegistrations').collect()),
    ],
    entries: [
      ...(await ctx.db.query('campWaitlistEntries').collect()),
      ...(await ctx.db.query('trainingWaitlistEntries').collect()),
    ],
    sessions: await ctx.db.query('campSessions').collect(),
    classes: await ctx.db.query('trainingClasses').collect(),
  }));

const participantsIn = async (world: RegistrationWorld) => {
  const { registrations, entries } = await everyRow(world);
  return [...registrations, ...entries].map(({ participant }) => participant);
};

/** As the page sends it. */
const send = (
  world: RegistrationWorld,
  how: 'register' | 'join',
  participant: AskedParticipant,
) => {
  const caller = mine(world);
  const request = { participant, ageConfirmed: true };
  if (world.kind === 'camp') {
    const args = { sessionId: world.sessionId, ...request };
    return how === 'register'
      ? caller.mutation(api.campRegistrations.register, args)
      : caller.mutation(api.campWaitlist.join, args);
  }
  const args = {
    trainingId: world.trainingId,
    ...(world.kind === 'class' && { classId: world.classIds[0] }),
    ...request,
  };
  return how === 'register'
    ? caller.mutation(api.trainingRegistrations.register, args)
    : caller.mutation(api.trainingWaitlist.join, args);
};

/** The names an organizer reads on the lists of registered and waiting people. */
async function namesListed(world: RegistrationWorld): Promise<string[]> {
  const admin = world.as(world.admin);
  const rows =
    world.kind === 'camp'
      ? [
          ...(await admin.query(api.campRegistrations.listForSession, {
            sessionId: world.sessionId,
          })),
          ...(await admin.query(api.campWaitlist.listForSession, { sessionId: world.sessionId })),
        ]
      : [
          ...(await admin.query(api.trainingRegistrations.listForClass, {
            trainingClassId: world.classIds[0],
          })),
          ...(await admin.query(api.trainingWaitlist.listForTraining, {
            trainingId: world.trainingId,
          })),
        ];
  return rows.map(({ name }) => name);
}

const homeNames = async (world: RegistrationWorld) =>
  (await world.homeRows()).map(({ participant }) =>
    participant.kind === 'minor' ? participant.minorName : null,
  );

describe.each(REGISTRATIONS)('a saved minor in a %s', (kind) => {
  test.each(['register', 'join'] as const)(
    '%s refuses another guardian’s minor, a removed one, and an unknown one, and takes no place',
    async (how) => {
      const world = await freeWorld(kind);
      const other = await asked(world.as(world.player), { kind: 'minor', minorName: 'Ana P.' });
      const removed = await savedSam(world);
      await world.register(world.guardian, SAM, kind === 'camp' ? 'series' : 'camp');
      await remove(world, removed);
      const { minorId: unknown } = await add(world, 'Leo R.');
      await remove(world, unknown);
      const before = await everyRow(world);

      for (const participant of [
        other,
        { kind: 'minor', minorId: removed } as const,
        { kind: 'minor', minorId: unknown } as const,
      ]) {
        expect(await refusal(send(world, how, participant))).toEqual(GONE);
      }
      expect(await everyRow(world)).toEqual(before);
    },
  );

  test('a rename shows to the organizer and the guardian, and the minor still has one place', async () => {
    const world = await freeWorld(kind);
    const minorId = await savedSam(world);
    await world.register();
    await rename(world, minorId, 'Sam Rivera');

    expect(await namesListed(world)).toEqual(['Sam Rivera']);
    expect(await homeNames(world)).toEqual(['Sam Rivera']);
    const again = await refusal(send(world, 'register', { kind: 'minor', minorId }));
    expect(again).toMatchObject({ code: 'alreadyRegistered', field: 'minorName' });
    expect(again).toHaveProperty(
      'message',
      expect.stringMatching(/^Sam Rivera is already registered for /),
    );
    expect((await everyRow(world)).registrations).toHaveLength(1);
  });

  test('a rename reaches a waiting entry, which is promoted under the new name', async () => {
    const world = await freeWorld(kind);
    await world.setPlaces(1);
    await world.register(world.player, { kind: 'self' });
    const minorId = await savedSam(world);
    const entry = await world.wait(world.guardian, SAM);
    await rename(world, minorId, 'Sam Rivera');

    expect(await namesListed(world)).toContain('Sam Rivera');
    expect(await refusal(send(world, 'join', { kind: 'minor', minorId }))).toHaveProperty(
      'message',
      expect.stringMatching(/^Sam Rivera is already on the waitlist /),
    );
    await world.setPlaces(2);
    await world.promote(entry);
    expect(await homeNames(world)).toEqual(['Sam Rivera']);

    // The promoted entry keeps a copy too.
    await rename(world, minorId, 'Sam R. Rivera');
    const copies = (await participantsIn(world)).filter((copy) => copy.kind === 'minor');
    expect(copies).toEqual(Array(2).fill({ kind: 'minor', minorId, minorName: 'Sam R. Rivera' }));
  });

  test.each(['registered', 'waiting'])(
    'a removed minor who is %s keeps the place, and comes back as the same minor under the name as now typed',
    async (state) => {
      const world = await freeWorld(kind);
      const minorId = await savedSam(world);
      if (state === 'registered') {
        await world.register();
      } else {
        await world.setPlaces(1);
        await world.register(world.player, { kind: 'self' });
        await world.wait(world.guardian, SAM);
      }
      const before = await everyRow(world);
      await remove(world, minorId);

      expect(await mine(world).query(api.minors.listMine, {})).toEqual([]);
      expect(await everyRow(world)).toEqual(before);
      expect(await namesListed(world)).toContain('Sam R.');

      expect(await add(world, ' SAM  r. ')).toEqual({ minorId, name: 'SAM r.' });
      expect(await mine(world).query(api.minors.listMine, {})).toEqual([
        { minorId, name: 'SAM r.' },
      ]);
      expect(await namesListed(world)).toContain('SAM r.');
      expect(await refusal(send(world, 'register', { kind: 'minor', minorId }))).toMatchObject({
        code:
          state === 'registered'
            ? 'alreadyRegistered'
            : (expect.stringMatching(/^alreadyWaiting/) as string),
      });
    },
  );
});

describe('a removed minor who has a registration', () => {
  test('holds their name: another minor cannot take it, and is told to add it again', async () => {
    const world = await freeWorld('camp');
    const sam = await savedSam(world);
    await world.register();
    await remove(world, sam);
    const { minorId } = await add(world, 'Leo R.');

    expect(await refusal(rename(world, minorId, 'sam r.'))).toEqual({
      field: 'minorName',
      code: 'minorRemoved',
      message:
        'You’ve removed Sam R. from your account. To bring them back, add that name again instead.',
    });
    expect(await mine(world).query(api.minors.listMine, {})).toEqual([{ minorId, name: 'Leo R.' }]);
    expect(await homeNames(world)).toEqual(['Sam R.']);
  });

  test('cannot be renamed or removed again', async () => {
    const world = await freeWorld('camp');
    const sam = await savedSam(world);
    await world.register();
    await remove(world, sam);

    expect(await refusal(rename(world, sam, 'Sam Rivera'))).toEqual(GONE);
    expect(await refusal(remove(world, sam))).toEqual(GONE);
    expect(await homeNames(world)).toEqual(['Sam R.']);
  });

  test('is not one of the 20, and cannot come back while the account has 20', async () => {
    const world = await freeWorld('camp');
    const sam = await savedSam(world);
    await world.register();
    await remove(world, sam);
    const saved = [];
    for (let index = 0; index < MAX_SAVED_MINORS; index++) {
      saved.push(await add(world, `Aaron ${index}`));
    }

    expect(await refusal(add(world, 'Sam R.'))).toMatchObject({ code: 'savedMinorLimit' });
    await remove(world, saved[0].minorId);
    expect(await add(world, 'Sam R.')).toEqual({ minorId: sam, name: 'Sam R.' });
  });
});

test('a rename changes every copy, however many, and no other minor’s', async () => {
  const world = await freeWorld('camp');
  const { t, a, campId, sessionId, trainingId, guardian } = world;
  const sam = await savedSam(world);
  await t.run(async (ctx) => {
    const samFields = await participantFields(ctx, guardian.userId, SAM);
    const leoFields = await participantFields(ctx, guardian.userId, {
      kind: 'minor',
      minorName: 'Leo R.',
    });
    const base = { organizationId: a, userId: guardian.userId };
    for (let index = 0; index < MORE_THAN_TWO_PAGES; index++) {
      await ctx.db.insert('campRegistrations', {
        ...{ ...base, ...samFields, campId, sessionId, createdAt: index },
      });
      await ctx.db.insert('trainingWaitlistEntries', {
        ...{ ...base, ...samFields, trainingId, requestedAt: index },
        status: index % 2 === 0 ? 'waiting' : 'promoted',
      });
    }
    await ctx.db.insert('campRegistrations', {
      ...{ ...base, ...leoFields, campId, sessionId, createdAt: 1 },
    });
  });

  await rename(world, sam, 'Sam Rivera');

  const names = (await participantsIn(world)).map((copy) =>
    copy.kind === 'minor' ? copy.minorName : null,
  );
  expect(names.filter((name) => name === 'Sam Rivera')).toHaveLength(2 * MORE_THAN_TWO_PAGES);
  expect(names.filter((name) => name !== 'Sam Rivera')).toEqual(['Leo R.']);
});

test('deleting the account deletes its registered and removed minors with their places', async () => {
  const world = await freeWorld('camp');
  const sam = await savedSam(world);
  await world.register();
  await world.register(world.guardian, { kind: 'minor', minorName: 'Leo R.' });
  await remove(world, sam);
  await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));

  expect(await world.t.run((ctx) => ctx.db.query('minors').collect())).toEqual([]);
  expect((await everyRow(world)).registrations).toEqual([]);
});
