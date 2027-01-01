/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertTournamentTeamWithCaptain } from './lib/rosterWrites';
import { deleteUserRecord } from './lib/users';
import {
  PARENTS,
  inviteTo,
  paymentWorld,
  refusal,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { REGISTRATIONS, registrationWorld } from './registrationWorld.setup';
import { addMinorNamed, asked, savedMinorId } from './savedMinors.setup';
import { OPEN_NOW, type Person } from './tournamentWorld.setup';

const LEO = 'Leo Ray';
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

const freeWorld = (parent: PaymentWorld['parent']) =>
  paymentWorld({ parent, teamPriceCents: null });

const mine = (world: PaymentWorld) => world.as(world.guardian);
const savedLeo = (world: PaymentWorld) => savedMinorId(mine(world), LEO);

const everyRow = ({ t }: PaymentWorld) =>
  t.run(async (ctx) => ({
    entries: await ctx.db.query('rosterEntries').collect(),
    teams: await ctx.db.query('teams').collect(),
    invites: await ctx.db.query('teamInvites').collect(),
    minors: await ctx.db.query('minors').collect(),
  }));

const addToTeam = (world: PaymentWorld, minorId: Id<'minors'>, teamId = world.teamId) =>
  mine(world).mutation(api.rosterEntries.addMinor, { teamId, minorId });

const renameOnTeam = (
  world: PaymentWorld,
  who: Person,
  rosterEntryId: Id<'rosterEntries'>,
  minorName: string,
) => world.as(who).mutation(api.rosterEntries.renameMinor, { rosterEntryId, minorName });

const renameOnAccount = (world: PaymentWorld, minorId: Id<'minors'>, name: string) =>
  mine(world).mutation(api.minors.rename, { minorId, name });

const takeOffTeam = (world: PaymentWorld, rosterEntryId: Id<'rosterEntries'>) =>
  mine(world).mutation(api.rosterEntries.remove, { rosterEntryId });

const takeOffAccount = (world: PaymentWorld, minorId: Id<'minors'>) =>
  mine(world).mutation(api.minors.remove, { minorId });

const minorNames = async (world: PaymentWorld) =>
  (await everyRow(world)).entries.flatMap(({ minorName }) => minorName ?? []);

const savedNames = async (world: PaymentWorld) =>
  (await mine(world).query(api.minors.listMine, {})).map(({ name }) => name);

describe.each(PARENTS)('a saved minor on a %s team', (parent) => {
  test.each(['the team page', 'an invite'] as const)(
    '%s refuses another guardian’s minor, a removed one, and an unknown one, and takes no place',
    async (way) => {
      const world = await freeWorld(parent);
      await world.join(world.guardian);
      const others = await savedMinorId(world.as(world.player), 'Ana Park');
      const removed = await savedLeo(world);
      await takeOffTeam(world, (await addToTeam(world, removed)).rosterEntryId);
      await takeOffAccount(world, removed);
      const unknown = await savedMinorId(mine(world), 'Mia Ray');
      await takeOffAccount(world, unknown);
      const token = await inviteTo(world, world.guardian);
      const before = await everyRow(world);

      for (const minorId of [others, removed, unknown]) {
        const added =
          way === 'the team page'
            ? addToTeam(world, minorId)
            : mine(world).mutation(api.teamInvites.accept, { token, joinSelf: false, minorId });
        expect(await refusal(added)).toEqual(GONE);
      }
      expect(await everyRow(world)).toEqual(before);
    },
  );

  test('a minor already on a team is refused with that team’s name, also after a rename and after they come back to the account', async () => {
    const world = await freeWorld(parent);
    const rosterEntryId = await world.join(world.guardian, LEO);
    const otherTeam = await world.addTeam(world.rival, 'Block Party');
    await world.t.run(async (ctx) =>
      addMinorNamed(ctx, (await ctx.db.get('teams', otherTeam))!, {
        guardianUserId: world.guardian.userId,
        minorName: 'Mia Ray',
        source: 'guardian',
        addedByUserId: world.guardian.userId,
      }),
    );
    const leo = await savedLeo(world);
    const sentence = (name: string) => `${name} is already on Sand Sharks in this ${parent}.`;
    const refused = (name: string) => ({
      field: 'minorName',
      code: 'minorInSeason',
      minorName: name,
      teamName: 'Sand Sharks',
      message: sentence(name),
    });

    await renameOnAccount(world, leo, 'Leo Raye');
    for (const teamId of [world.teamId, otherTeam]) {
      expect(await refusal(addToTeam(world, leo, teamId))).toMatchObject(refused('Leo Raye'));
    }
    await renameOnTeam(world, world.admin, rosterEntryId, 'L. R.');
    expect(await refusal(addToTeam(world, leo, otherTeam))).toMatchObject(refused('Leo Raye'));
    await takeOffAccount(world, leo);
    expect(await mine(world).mutation(api.minors.add, { name: 'leo raye' })).toMatchObject({
      minorId: leo,
    });
    expect(await refusal(addToTeam(world, leo, otherTeam))).toMatchObject(refused('leo raye'));
  });

  test.each(['the team page', 'Account settings'])(
    'a guardian’s rename from %s reaches the saved minor and every roster entry, removed ones included',
    async (from) => {
      const world = await freeWorld(parent);
      await takeOffTeam(world, await world.join(world.guardian, LEO));
      const again = await world.join(world.guardian, LEO);
      await world.join(world.guardian, 'Mia Ray');
      if (from === 'the team page') {
        expect(await renameOnTeam(world, world.guardian, again, ' Leo  Raye ')).toEqual({
          minorName: 'Leo Raye',
        });
      } else await renameOnAccount(world, await savedLeo(world), 'Leo Raye');

      expect(await minorNames(world)).toEqual(['Leo Raye', 'Leo Raye', 'Mia Ray']);
      expect(await savedNames(world)).toEqual(['Leo Raye', 'Mia Ray']);
    },
  );

  test('a guardian cannot give a minor a hidden or empty name, or that of a minor they removed', async () => {
    const world = await freeWorld(parent);
    const entry = await world.join(world.guardian, LEO);
    await world.join(world.guardian, 'Mia Ray');
    await takeOffAccount(world, await savedMinorId(mine(world), 'Mia Ray'));
    for (const [name, code] of [
      ['  ', 'minorNameEmpty'],
      ['Leo\u200BRay', 'minorNameInvisible'],
      ['mia ray', 'minorRemoved'],
    ]) {
      expect(await refusal(renameOnTeam(world, world.guardian, entry, name))).toMatchObject({
        field: 'minorName',
        code,
      });
    }
    expect(await minorNames(world)).toEqual([LEO, 'Mia Ray']);
  });

  test('an organizer’s rename changes that roster entry alone, with no duplicate check, until the guardian saves a name', async () => {
    const world = await freeWorld(parent);
    await takeOffTeam(world, await world.join(world.guardian, LEO));
    const entry = await world.join(world.guardian, LEO);
    await world.join(world.guardian, 'Mia Ray');

    await renameOnTeam(world, world.organizer, entry, 'Mia Ray');
    expect(await minorNames(world)).toEqual([LEO, 'Mia Ray', 'Mia Ray']);
    expect(await savedNames(world)).toEqual([LEO, 'Mia Ray']);

    const leo = await savedLeo(world);
    await renameOnAccount(world, leo, LEO);
    expect(await minorNames(world)).toEqual([LEO, LEO, 'Mia Ray']);

    await renameOnTeam(world, world.organizer, entry, 'L. R.');
    await renameOnTeam(world, world.guardian, entry, 'Leo Raye');
    expect(await minorNames(world)).toEqual(['Leo Raye', 'Leo Raye', 'Mia Ray']);
  });

  test.each(['rostered', 'removed'] as const)(
    'a minor taken off the account keeps a %s entry, and the same name brings the same minor back',
    async (status) => {
      const world = await freeWorld(parent);
      const entry = await world.join(world.guardian, LEO);
      if (status === 'removed') await takeOffTeam(world, entry);
      const leo = await savedLeo(world);
      const before = await everyRow(world);
      await takeOffAccount(world, leo);

      const { minors, ...rest } = await everyRow(world);
      expect({ ...rest, minors: before.minors }).toEqual(before);
      expect(minors).toMatchObject([{ _id: leo, removedAt: expect.any(Number) as number }]);
      expect(await savedNames(world)).toEqual([]);
      expect(await mine(world).mutation(api.minors.add, { name: LEO })).toEqual({
        minorId: leo,
        name: LEO,
      });
    },
  );

  test('a minor taken off the account can still be renamed on the team, and stays off the account', async () => {
    const world = await freeWorld(parent);
    const entry = await world.join(world.guardian, LEO);
    await takeOffAccount(world, await savedLeo(world));
    await renameOnTeam(world, world.guardian, entry, 'Leo Raye');

    expect(await minorNames(world)).toEqual(['Leo Raye']);
    expect(await savedNames(world)).toEqual([]);
  });
});

test.each(REGISTRATIONS)(
  'a rename on the team page reaches the minor’s %s registration and waitlist entry',
  async (kind) => {
    const world = await registrationWorld({ kind, priced: false });
    const sam = { kind: 'minor', minorName: 'Sam R.' } as const;
    await world.setPlaces(1);
    await world.register(world.player, { kind: 'self' });
    const waiting = await world.wait(world.guardian, sam);
    await world.register(world.guardian, sam, kind === 'camp' ? 'series' : 'camp');
    const entry = await world.t.run(async (ctx) => {
      const tournament = (await ctx.db.get('tournaments', world.gulf))!;
      const teamId = await insertTournamentTeamWithCaptain(ctx, tournament, {
        name: 'Sand Crabs',
        captainUserId: world.captain.userId,
      });
      return addMinorNamed(ctx, (await ctx.db.get('teams', teamId))!, {
        guardianUserId: world.guardian.userId,
        minorName: sam.minorName,
        source: 'guardian',
        addedByUserId: world.guardian.userId,
      });
    });

    await world.as(world.guardian).mutation(api.rosterEntries.renameMinor, {
      rosterEntryId: entry,
      minorName: 'Sam Rivera',
    });

    const renamed = {
      ...(await asked(world.as(world.guardian), { ...sam, minorName: 'Sam Rivera' })),
      minorName: 'Sam Rivera',
    };
    const registrations = await world.registrations();
    expect(registrations.map(({ participant }) => participant)).toContainEqual(renamed);
    const [waitingRow] = await world.t.run(async (ctx) => [
      ...(await ctx.db.query('campWaitlistEntries').collect()),
      ...(await ctx.db.query('trainingWaitlistEntries').collect()),
    ]);
    expect(Object.values(waiting)).toEqual([waitingRow._id]);
    expect(waitingRow.participant).toEqual(renamed);
  },
);

test('a rename changes every roster entry, however many, and no other minor’s', async () => {
  const world = await freeWorld('season');
  const leo = await savedLeo(world);
  const entry = await world.join(world.guardian, LEO);
  await world.join(world.guardian, 'Mia Ray');
  await world.t.run(async (ctx) => {
    const {
      organizationId,
      userId,
      teamId,
      seasonId,
      minorId,
      minorName,
      source,
      addedAt,
      addedByUserId,
    } = (await ctx.db.get('rosterEntries', entry))!;
    const fields = {
      organizationId,
      userId,
      teamId,
      seasonId,
      minorId,
      minorName,
      source,
      addedAt,
      addedByUserId,
    };
    for (let index = 0; index < MORE_THAN_TWO_PAGES; index++) {
      await ctx.db.insert('rosterEntries', { ...fields, status: 'removed' });
    }
  });
  await renameOnAccount(world, leo, 'Leo Raye');

  const names = await minorNames(world);
  expect(names.filter((name) => name === 'Leo Raye')).toHaveLength(MORE_THAN_TWO_PAGES + 1);
  expect(names.filter((name) => name !== 'Leo Raye')).toEqual(['Mia Ray']);
});

test('deleting the account deletes its minors, removed ones too, with their roster entries', async () => {
  const world = await freeWorld('season');
  await world.join(world.guardian, LEO);
  await world.join(world.guardian, 'Mia Ray');
  await takeOffAccount(world, await savedLeo(world));
  await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));

  const { entries, minors } = await everyRow(world);
  expect(minors).toEqual([]);
  expect(entries.map(({ userId }) => userId)).toEqual([world.captain.userId]);
});
