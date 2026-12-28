/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { removeRosterEntry } from './lib/rosterWrites';
import { insertSeason } from './lib/tenantWrites';
import {
  accept,
  addMinor,
  addPlatformBill,
  checkoutEvent,
  deliver,
  freeAgentOf,
  paidFreeAgent,
  inviteTo,
  NOW,
  OTHER_ACCOUNT,
  PARENTS,
  paymentWorld,
  place,
  promoteTeam,
  refusal,
  registerTeam,
  sendBillEvent,
  setMaxTeams,
  stubPaymentEnv,
  waitingWithRoom,
  written,
  type PaymentWorld,
} from './paymentWorld.setup';
import { TOURNAMENT_SLUGS, type Person } from './tournamentWorld.setup';

type Parent = PaymentWorld['parent'];

/** `toEqual` on it also proves that the refusal holds nothing else. */
const PAUSED = { code: 'platform_bill_past_due' };

const FREE = { teamPriceCents: null, minimumRosterSize: 2 } as const;
/** Its team payment pays for the captain and one place. */
const TEAM_ONLY = { teamPriceCents: 40_000, minimumRosterSize: 2 } as const;
const SPLIT = { ...TEAM_ONLY, playerPriceCents: 3_000 } as const;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Way {
  way: string;
  /** Answers the press itself, which a test can send more than once. */
  prepare: (world: PaymentWorld) => Promise<() => Promise<unknown>>;
}

const ACCEPT: Way = {
  way: 'a player accepts an invite',
  prepare: async (world) => {
    const token = await inviteTo(world, world.player);
    return () => accept(world, world.player, token);
  },
};

const ADD_MINOR: Way = {
  way: 'a guardian adds a minor',
  prepare: (world) => Promise.resolve(() => addMinor(world, world.captain)),
};

const PLACE: Way = {
  way: 'an organizer places a free agent',
  prepare: async (world) => {
    const freeAgentId = await freeAgentOf(world, world.traveller);
    return () => place(world, freeAgentId);
  },
};

/** Every way an entry joins a team that is there already. */
const waysToJoin = (parent: Parent): Way[] => [
  ACCEPT,
  {
    way: 'a guardian and their minor accept an invite',
    prepare: async (world) => {
      const token = await inviteTo(world, world.guardian);
      return () => accept(world, world.guardian, token, { minorName: 'Leo Ray' });
    },
  },
  {
    way: 'a guardian accepts an invite for their minor only',
    prepare: async (world) => {
      const token = await inviteTo(world, world.guardian);
      return () => accept(world, world.guardian, token, { joinSelf: false, minorName: 'Leo Ray' });
    },
  },
  ADD_MINOR,
  ...(parent === 'season' ? [PLACE] : []),
];

/** Every way a team takes a place. */
const waysToTakeAPlace = (parent: Parent): Way[] => [
  {
    way: 'a captain registers a team',
    prepare: (world) => Promise.resolve(() => registerTeam(world, world.stranger)),
  },
  ...(parent === 'tournament'
    ? [
        {
          way: 'a captain registers a team on a page from before the waitlist',
          prepare: (world: PaymentWorld) =>
            Promise.resolve(() =>
              world
                .as(world.stranger)
                .mutation(api.teams.registerForTournament, { ...TOURNAMENT_SLUGS, name: 'Aces' }),
            ),
        },
      ]
    : []),
  {
    way: 'an organizer promotes a waiting team',
    prepare: async (world) => {
      const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
      return () => promoteTeam(world, waitlistEntryId);
    },
  },
];

const billOf = ({ t }: PaymentWorld, platformBillId: Id<'platformBills'>) =>
  t.run(async (ctx) => (await ctx.db.get('platformBills', platformBillId))!);

const clear = ({ t }: PaymentWorld, platformBillId: Id<'platformBills'>) =>
  t.mutation(internal.billing.clearRestriction, { platformBillId });

const newest = async (world: PaymentWorld) => (await world.payments()).at(-1)!;

async function payForTeam(world: PaymentWorld): Promise<void> {
  await world.start();
  await deliver(world, checkoutEvent(await newest(world), 'completed'));
}

const isConfirmed = ({ t, teamId }: PaymentWorld) =>
  t.run(async (ctx) => (await ctx.db.get('teams', teamId))!.confirmedAt !== undefined);

async function expectPaused(world: PaymentWorld, press: () => Promise<unknown>): Promise<void> {
  const before = await written(world);
  expect(await refusal(press())).toEqual(PAUSED);
  expect(await written(world)).toEqual(before);
}

describe.each(PARENTS)('with a past-due bill, in a free %s', (parent) => {
  const WAYS = [...waysToJoin(parent), ...waysToTakeAPlace(parent)];

  test.each(WAYS)(
    '$way: refused with nothing written, and let through once the bill is paid',
    async ({ prepare }) => {
      const world = await paymentWorld({ ...FREE, parent });
      const press = await prepare(world);
      const billed = (await world.billed()).fees.length;
      const platformBillId = await addPlatformBill(world);

      await expectPaused(world, press);

      expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
      await press();
      expect((await world.billed()).fees.length).toBeGreaterThan(billed);
    },
  );

  test('a new team joins the waitlist when there is no place', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    await setMaxTeams(world, 1);
    await addPlatformBill(world);
    expect(await registerTeam(world, world.rival)).toEqual({ status: 'waitlisted', position: 1 });
  });

  test('a player takes a place that has been billed before, and the next is refused', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const leaving = await world.join(world.player);
    await world.t.run(async (ctx) => {
      const entry = (await ctx.db.get('rosterEntries', leaving))!;
      await removeRosterEntry(ctx, entry, world.captain.userId);
    });
    const billed = await world.billed();
    const token = await inviteTo(world, world.guardian);
    await addPlatformBill(world);

    await expectPaused(world, () => accept(world, world.guardian, token, { minorName: 'Leo Ray' }));
    await accept(world, world.guardian, token);
    expect(await world.billed()).toEqual(billed);
    await expectPaused(world, () => addMinor(world, world.guardian));
  });

  test('a player still leaves, and a guardian still renames their minor', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const minor = await world.join(world.guardian, 'Leo Ray');
    const billed = await world.billed();
    await addPlatformBill(world);
    const guardian = world.as(world.guardian);
    await guardian.mutation(api.rosterEntries.renameMinor, {
      rosterEntryId: minor,
      minorName: 'Leo Raye',
    });
    await guardian.mutation(api.rosterEntries.remove, { rosterEntryId: minor });
    expect(await world.billed()).toEqual(billed);
  });

  test('an organization with no fee copied at publish owes nothing for a join, so it goes through', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    await world.patchParent({
      ...{ feePercentBps: undefined, feeFloorCents: undefined, feeShownToPayer: undefined },
    });
    await addPlatformBill(world);
    await registerTeam(world, world.stranger);
    await addMinor(world, world.captain);
    expect((await world.billed()).fees).toHaveLength(1);
  });
});

describe.each(PARENTS)('with a past-due bill, in a %s with only a team price', (parent) => {
  test.each(waysToJoin(parent))('$way: refused past the paid places', async ({ prepare }) => {
    const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 2 });
    const press = await prepare(world);
    await payForTeam(world);
    await addPlatformBill(world);
    await expectPaused(world, press);
  });

  test.each([ACCEPT, ADD_MINOR, ...(parent === 'season' ? [PLACE] : [])])(
    '$way: takes a place that is paid for',
    async ({ prepare }) => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent });
      const press = await prepare(world);
      await payForTeam(world);
      await addPlatformBill(world);
      await press();
      expect((await world.billed()).fees).toEqual([]);
      expect(await isConfirmed(world)).toBe(true);
    },
  );

  test('players join while the team payment is pending, and it still settles and confirms the team', async () => {
    const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 2 });
    await world.start();
    const payment = await newest(world);
    await addPlatformBill(world);

    await accept(world, world.player, await inviteTo(world, world.player));
    await addMinor(world, world.captain);
    expect(await deliver(world, checkoutEvent(payment, 'completed'))).toMatchObject({
      text: 'applied',
    });

    expect(await isConfirmed(world)).toBe(true);
    expect((await world.billed()).fees.map(({ reason }) => reason)).toEqual([
      'team_only_late_addition',
      'team_only_late_addition',
    ]);
  });
});

test.each(PARENTS)(
  'with a past-due bill, a %s with a team price and a player price goes on as before',
  async (parent) => {
    const world = await paymentWorld({ ...SPLIT, parent });
    await world.start();
    const openedBefore = await newest(world);
    const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
    await addPlatformBill(world);

    await deliver(world, checkoutEvent(openedBefore, 'completed'));
    await accept(world, world.player, await inviteTo(world, world.player));
    await accept(world, world.guardian, await inviteTo(world, world.guardian));
    await addMinor(world, world.captain);
    if (parent === 'season') {
      await place(world, (await paidFreeAgent(world, world.traveller)).freeAgentId);
    }
    await promoteTeam(world, waitlistEntryId);

    const entries = await world.t.run((ctx) => ctx.db.query('rosterEntries').collect());
    const unpaid = entries.filter(
      ({ teamId, source }) => teamId === world.teamId && source !== 'placement',
    );
    for (const entry of unpaid) {
      const people = [world.captain, world.player, world.guardian];
      const who = people.find(({ userId }) => userId === entry.userId)!;
      expect(await world.startPlayer(who, entry._id)).toMatchObject({
        url: expect.stringContaining('https://') as string,
      });
      await deliver(world, checkoutEvent(await newest(world), 'completed'));
    }
    expect(await isConfirmed(world)).toBe(true);
    expect((await world.billed()).fees).toEqual([]);
  },
);

test.each(PARENTS)(
  'with a past-due bill, a captain registers a team in a %s with a price and pays',
  async (parent) => {
    const world = await paymentWorld({ ...SPLIT, parent });
    await addPlatformBill(world);
    const registered = await registerTeam(world, world.stranger);
    if (!('teamId' in registered)) throw new Error('The team has no place');
    const { teamId } = registered;
    const started = await world
      .as(world.stranger)
      .action(api.payments.start, { kind: 'team', teamId });
    expect(started.url).toContain('https://');
  },
);

/** The draft and the published one of each kind an organizer publishes. */
const PUBLISHING = {
  season: async (world: PaymentWorld) => {
    const { t, season } = world;
    const draftId = await t.run(async (ctx) => {
      const { leagueId } = (await ctx.db.get('seasons', season))!;
      const league = (await ctx.db.get('leagues', leagueId))!;
      const fields = {
        ...{ name: 'Fall 2030', slug: 'fall-2030', playersPerSide: 4, minimumRosterSize: 4 },
        ...{ startDate: '2030-09-01', endDate: '2030-11-30', registrationDeadline: '2030-08-20' },
      };
      return insertSeason(ctx, league, fields, 'draft');
    });
    const publish = (seasonId: Id<'seasons'>) => (who: Person) =>
      world.as(who).mutation(api.seasons.publish, { seasonId });
    return {
      publishDraft: publish(draftId),
      publishPublished: publish(season),
      status: () => t.run(async (ctx) => (await ctx.db.get('seasons', draftId))!.status),
    };
  },
  tournament: (world: PaymentWorld) => {
    const { t, gulf, draft } = world;
    const publish = (tournamentId: Id<'tournaments'>) => (who: Person) =>
      world.as(who).mutation(api.tournaments.publish, { tournamentId });
    return Promise.resolve({
      publishDraft: publish(draft),
      publishPublished: publish(gulf),
      status: () =>
        t.run(async (ctx) => {
          const { programId } = (await ctx.db.get('tournaments', draft))!;
          return (await ctx.db.get('programs', programId))!.status;
        }),
    });
  },
};

describe.each(PARENTS)('publishing a %s', (parent) => {
  test('is refused with a past-due bill, and goes through once Stripe voids it', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const { publishDraft, publishPublished, status } = await PUBLISHING[parent](world);
    const platformBillId = await addPlatformBill(world);

    await expectPaused(world, () => publishDraft(world.admin));
    expect(await status()).toBe('draft');
    expect(await publishPublished(world.admin)).toBeNull();

    expect(await sendBillEvent(world, platformBillId, 'voided')).toBe('applied');
    await publishDraft(world.admin);
    expect(await status()).toBe('published');
  });

  test('says nothing of a bill to someone who may not publish', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const { publishDraft } = await PUBLISHING[parent](world);
    await addPlatformBill(world);
    for (const who of [world.captain, world.stranger, world.foreignAdmin]) {
      const failure = await refusal(publishDraft(who));
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(ConvexError);
    }
  });
});

describe.each(PARENTS)('who learns that a %s is paused', (parent) => {
  test('nobody who could not act before', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const token = await inviteTo(world, world.player);
    const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
    const freeAgentId = parent === 'season' ? await freeAgentOf(world, world.traveller) : null;
    await addPlatformBill(world);

    expect(await refusal(accept(world, world.stranger, token))).toEqual({ code: 'emailMismatch' });
    expect(await refusal(accept(world, world.player, 'not-a-token'))).toEqual({ code: 'invalid' });
    const others = [
      () => addMinor(world, world.stranger),
      () => promoteTeam(world, waitlistEntryId, world.foreignAdmin),
      () => promoteTeam(world, waitlistEntryId, world.captain),
      ...(freeAgentId === null
        ? []
        : [
            () => place(world, freeAgentId, world.foreignAdmin),
            () => place(world, freeAgentId, world.captain),
          ]),
    ];
    for (const press of others) {
      const failure = await refusal(press());
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(ConvexError);
    }
  });

  test('no player: the pages they read say nothing of it', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const token = await inviteTo(world, world.player);
    const read = async () => ({
      invite: await world.as(world.player).query(api.teamInvites.getByToken, { token }),
      team: await world.as(world.captain).query(api.teams.getForMember, { teamId: world.teamId }),
    });
    const before = await read();
    await addPlatformBill(world);
    expect(await read()).toEqual(before);
  });
});

describe('how long the pause holds', () => {
  const pausedWorld = async (fields: Partial<Doc<'platformBills'>> = {}) => {
    const world = await paymentWorld(FREE);
    const platformBillId = await addPlatformBill(world, fields);
    return { world, platformBillId, press: () => addMinor(world, world.captain) };
  };

  test.each(['draft', 'open', 'paid', 'void'] as const)(
    'a bill that is %s pauses nothing',
    async (status) => {
      const { press } = await pausedWorld({ status });
      await press();
    },
  );

  test('a bill paid leaves the pause while another is past due', async () => {
    const { world, platformBillId, press } = await pausedWorld();
    const second = { period: '2030-03', stripeInvoiceId: 'in_2' };
    const secondId = await addPlatformBill(world, second);
    await sendBillEvent(world, platformBillId, 'paid');
    await expectPaused(world, press);
    await sendBillEvent(world, secondId, 'paid');
    await press();
  });

  test('another organization’s bill pauses nothing here', async () => {
    const world = await paymentWorld(FREE);
    const foreign = { organizationId: world.b, stripeAccountId: OTHER_ACCOUNT };
    await addPlatformBill(world, foreign);
    await addMinor(world, world.captain);
  });

  test('an uncollectible bill pauses until the owner clears it, and is still paid or voided after', async () => {
    for (const [type, status] of [
      ['paid', 'paid'],
      ['voided', 'void'],
    ] as const) {
      const { world, platformBillId, press } = await pausedWorld();
      expect(await sendBillEvent(world, platformBillId, 'marked_uncollectible')).toBe('applied');
      await expectPaused(world, press);

      expect(await clear(world, platformBillId)).toBeNull();
      expect(await billOf(world, platformBillId)).toMatchObject({
        status: 'uncollectible',
        restrictionClearedAt: expect.closeTo(NOW, -2) as number,
      });
      await press();
      const context = await world
        .as(world.admin)
        .query(api.organizations.getAdminContext, { slug: 'org-a' });
      expect(context).not.toHaveProperty('overdueBills');

      expect(await sendBillEvent(world, platformBillId, type)).toBe('applied');
      expect((await billOf(world, platformBillId)).status).toBe(status);
    }
  });

  test('clearing one uncollectible bill leaves the pause of another', async () => {
    const { world, platformBillId, press } = await pausedWorld({ status: 'uncollectible' });
    await addPlatformBill(world, { period: '2030-03', stripeInvoiceId: 'in_2' });
    await clear(world, platformBillId);
    await expectPaused(world, press);
  });

  test.each(['draft', 'open', 'past_due', 'paid', 'void'] as const)(
    'a bill that is %s can’t be cleared',
    async (status) => {
      const { world, platformBillId } = await pausedWorld({ status });
      const before = await billOf(world, platformBillId);
      await expect(clear(world, platformBillId)).rejects.toThrow(/only an uncollectible bill/i);
      expect(await billOf(world, platformBillId)).toEqual(before);
    },
  );
});
