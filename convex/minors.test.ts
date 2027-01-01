/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { MAX_SAVED_MINORS, minorNameKey } from './lib/minorName';
import { deleteUserRecord } from './lib/users';
import schema from './schema';
import { modules } from './test.setup';

/** Deletes in more than one batch of 100. */
const MANY = 230;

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
  const users = await t.run(async (ctx) => ({
    ana: await ctx.db.insert('users', {
      authUserId: 'ana',
      name: 'Ana Rivera',
      adultConfirmedAt: 1,
    }),
    marcus: await ctx.db.insert('users', {
      authUserId: 'marcus',
      name: 'Marcus Bell',
      adultConfirmedAt: 1,
    }),
  }));
  return {
    t,
    users,
    ana: t.withIdentity(identity('ana')),
    marcus: t.withIdentity(identity('marcus')),
    rows: () => t.run((ctx) => ctx.db.query('minors').collect()),
  };
}

type World = Awaited<ReturnType<typeof setup>>;
type Caller = World['ana'];

const add = (caller: Pick<Caller, 'mutation'>, name: string) =>
  caller.mutation(api.minors.add, { name });
const rename = (caller: Pick<Caller, 'mutation'>, minorId: Id<'minors'>, name: string) =>
  caller.mutation(api.minors.rename, { minorId, name });
const remove = (caller: Pick<Caller, 'mutation'>, minorId: Id<'minors'>) =>
  caller.mutation(api.minors.remove, { minorId });
const namesOf = async (caller: Pick<Caller, 'query'>) =>
  (await caller.query(api.minors.listMine, {})).map(({ name }) => name);

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(ConvexError);
  return (failure as ConvexError<Record<string, string>>).data;
}

async function addMany(w: World, guardianUserId: Id<'users'>, count: number) {
  await w.t.run(async (ctx) => {
    for (let i = 0; i < count; i += 1) {
      const name = `Minor ${i}`;
      await ctx.db.insert('minors', {
        guardianUserId,
        name,
        nameKey: minorNameKey(name),
        createdAt: 1,
      });
    }
  });
}

describe('minors.add', () => {
  test('saves the trimmed name for the caller, and stores nothing else about the minor', async () => {
    const w = await setup();
    const added = await add(w.ana, '  Maya   Rivera ');
    expect(added).toEqual({ minorId: expect.any(String) as string, name: 'Maya Rivera' });
    expect(await w.ana.query(api.minors.listMine, {})).toEqual([added]);
    expect(await w.rows()).toEqual([
      {
        _id: added.minorId,
        _creationTime: expect.any(Number) as number,
        guardianUserId: w.users.ana,
        name: 'Maya Rivera',
        nameKey: 'maya rivera',
        createdAt: expect.any(Number) as number,
      },
    ]);
  });

  test.each([
    ['empty', '   ', 'minorNameEmpty'],
    ['61 characters long', 'M'.repeat(61), 'minorNameTooLong'],
    ['with a hidden character', 'Maya\u200BRivera', 'minorNameInvisible'],
  ])('refuses a name that is %s', async (_, name, code) => {
    const w = await setup();
    expect(await refusal(add(w.ana, name))).toMatchObject({ field: 'minorName', code });
    expect(await w.rows()).toEqual([]);
  });

  test('refuses a name that differs only in case or spacing from one the guardian has saved', async () => {
    const w = await setup();
    await add(w.ana, 'Maya Rivera');
    expect(await refusal(add(w.ana, ' maya  RIVERA'))).toEqual({
      field: 'minorName',
      code: 'minorSaved',
      message: 'You’ve already saved Maya Rivera.',
    });
    expect(await namesOf(w.ana)).toEqual(['Maya Rivera']);
  });

  test('lets two guardians each save the same name', async () => {
    const w = await setup();
    await add(w.ana, 'Maya Rivera');
    await add(w.marcus, 'Maya Rivera');
    expect(await namesOf(w.ana)).toEqual(['Maya Rivera']);
    expect(await namesOf(w.marcus)).toEqual(['Maya Rivera']);
  });

  test('takes the twentieth minor and refuses the next, until one is removed', async () => {
    const w = await setup();
    await addMany(w, w.users.ana, MAX_SAVED_MINORS - 1);
    const { minorId } = await add(w.ana, 'Maya Rivera');
    expect(await refusal(add(w.ana, 'Leo Rivera'))).toEqual({
      field: 'minorName',
      code: 'savedMinorLimit',
      message:
        'You’ve saved 20 minors, which is the most one account can have. Remove one to add another.',
    });
    expect(await w.rows()).toHaveLength(20);

    await add(w.marcus, 'Leo Rivera');
    await remove(w.ana, minorId);
    await add(w.ana, 'Leo Rivera');
    expect(await namesOf(w.ana)).toContain('Leo Rivera');
  });
});

describe('minors.rename', () => {
  test('changes the name, its case and spacing too', async () => {
    const w = await setup();
    const { minorId } = await add(w.ana, 'maya rivera');
    expect(await rename(w.ana, minorId, ' Maya  Rivera ')).toEqual({
      minorId,
      name: 'Maya Rivera',
    });
    await rename(w.ana, minorId, 'Maya Okafor');
    expect(await w.ana.query(api.minors.listMine, {})).toEqual([{ minorId, name: 'Maya Okafor' }]);
    await add(w.ana, 'Maya Rivera');
    expect(await refusal(add(w.ana, 'maya okafor'))).toMatchObject({ code: 'minorSaved' });
  });

  test('refuses a name the rules refuse, and one another minor of the guardian has', async () => {
    const w = await setup();
    await add(w.ana, 'Leo Rivera');
    const { minorId } = await add(w.ana, 'Maya Rivera');
    expect(await refusal(rename(w.ana, minorId, ''))).toMatchObject({
      field: 'minorName',
      code: 'minorNameEmpty',
    });
    expect(await refusal(rename(w.ana, minorId, 'LEO  rivera'))).toEqual({
      field: 'minorName',
      code: 'minorSaved',
      message: 'You’ve already saved Leo Rivera.',
    });
    expect(await namesOf(w.ana)).toEqual(['Leo Rivera', 'Maya Rivera']);
  });
});

describe('minors.remove', () => {
  test('takes only that minor off the account', async () => {
    const w = await setup();
    await add(w.ana, 'Leo Rivera');
    const { minorId } = await add(w.ana, 'Maya Rivera');
    await remove(w.ana, minorId);
    expect(await namesOf(w.ana)).toEqual(['Leo Rivera']);
    expect(await w.rows()).toHaveLength(1);
  });
});

describe('who may use a saved minor', () => {
  test('a signed-out caller reads nothing and changes nothing', async () => {
    const w = await setup();
    const { minorId } = await add(w.ana, 'Maya Rivera');
    const before = await w.rows();
    expect(await w.t.query(api.minors.listMine, {})).toEqual([]);
    await expect(add(w.t, 'Leo Rivera')).rejects.toThrow('Sign in required');
    await expect(rename(w.t, minorId, 'Leo Rivera')).rejects.toThrow('Sign in required');
    await expect(remove(w.t, minorId)).rejects.toThrow('Sign in required');
    expect(await w.rows()).toEqual(before);
  });

  test('another guardian’s minor is refused like one that is gone, and stays as it was', async () => {
    const w = await setup();
    const { minorId } = await add(w.ana, 'Maya Rivera');
    const { minorId: goneId } = await add(w.ana, 'Leo Rivera');
    await remove(w.ana, goneId);
    const before = await w.rows();

    expect(await namesOf(w.marcus)).toEqual([]);
    const gone = {
      field: 'minorName',
      code: 'minorGone',
      message: 'This minor is no longer on your account.',
    };
    for (const id of [minorId, goneId]) {
      expect(await refusal(rename(w.marcus, id, 'Sam Bell'))).toEqual(gone);
      expect(await refusal(remove(w.marcus, id))).toEqual(gone);
    }
    expect(await w.rows()).toEqual(before);
  });
});

describe('deleting an account', () => {
  test('deletes every minor it saved and keeps another guardian’s', async () => {
    const w = await setup();
    await addMany(w, w.users.ana, MANY);
    await add(w.marcus, 'Maya Bell');
    await w.t.run((ctx) => deleteUserRecord(ctx, 'ana'));
    expect((await w.rows()).map(({ name }) => name)).toEqual(['Maya Bell']);
  });
});
