/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  defaultDivision,
  insertCampSession,
  insertDraftCamp,
  insertDraftLeague,
  insertDraftTournament,
  insertDraftTraining,
  insertSeason,
  insertTenant,
  insertTrainingClasses,
  setTrainingClassStatus,
} from './lib/tenantWrites';
import schema from './schema';
import { modules } from './test.setup';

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
  const ids = await t.run(async (ctx) => {
    const organizationId = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [
        { name: 'Alpha Field', address: '1 Alpha St' },
        { name: 'Bravo Beach', address: '2 Bravo St' },
      ],
      leagues: [],
    });
    const locations = await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
      .collect();
    const otherOrganizationId = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [],
      leagues: [],
    });
    const member = async (
      authUserId: string,
      organization: Id<'organizations'> | null,
      role: 'admin' | 'assigned' = 'admin',
    ) => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (organization) {
        await ctx.db.insert('memberships', {
          userId,
          organizationId: organization,
          role,
          leagueIds: [],
        });
      }
    };
    await member('admin-a', organizationId);
    await member('organizer-a', organizationId, 'assigned');
    await member('admin-b', otherOrganizationId);
    await member('stranger', null);
    return { organizationId, alpha: locations[0]._id, bravo: locations[1]._id };
  });
  const admin = t.withIdentity(identity('admin-a'));
  return { t, admin, ...ids };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const ALPHA = (s: Setup) => ({ locationId: s.alpha, name: 'Alpha Field' });
const BRAVO = (s: Setup) => ({ locationId: s.bravo, name: 'Bravo Beach' });

const season = (slug: string, startDate: string, endDate: string) => ({
  name: slug,
  slug,
  startDate,
  endDate,
  registrationDeadline: startDate,
  playersPerSide: 7,
  minimumRosterSize: 7,
});

describe('admin program lists: what a status, sport, and location filter reads', () => {
  test('a league carries its sport, locations, and published seasons, never a draft one', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const leagueId = await insertDraftLeague(ctx, s.organizationId, {
        name: 'Coed 7v7',
        slug: 'coed-7v7',
        sport: 'soccer',
        locationIds: [s.bravo, s.alpha],
        division: defaultDivision('soccer'),
      });
      const league = (await ctx.db.get('leagues', leagueId))!;
      await insertSeason(ctx, league, season('spring', '2026-03-01', '2026-05-01'), 'published');
      await insertSeason(ctx, league, season('fall', '2026-09-01', '2026-11-01'), 'published');
      await insertSeason(ctx, league, season('winter', '2027-01-01', '2027-02-01'));
    });
    const [row] = await s.admin.query(api.leagues.listForAdmin, {
      organizationId: s.organizationId,
    });
    expect(row).toMatchObject({
      sport: 'soccer',
      locations: [BRAVO(s), ALPHA(s)],
      seasonDates: [
        { startDate: '2026-09-01', endDate: '2026-11-01' },
        { startDate: '2026-03-01', endDate: '2026-05-01' },
      ],
    });
  });

  test('a tournament carries its sport and locations', async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      insertDraftTournament(ctx, s.organizationId, {
        name: 'Open',
        slug: 'open',
        sport: 'beachVolleyball',
        locationIds: [s.bravo],
        division: defaultDivision('beachVolleyball'),
        startDate: '2027-04-10',
        endDate: '2027-04-11',
        registrationDeadline: '2027-04-01',
        maximumTeams: 8,
      }),
    );
    const [row] = await s.admin.query(api.tournaments.listForOrganization, {
      organizationId: s.organizationId,
    });
    expect(row).toMatchObject({
      sport: 'beachVolleyball',
      locations: [BRAVO(s)],
      startDate: '2027-04-10',
      endDate: '2027-04-11',
    });
  });

  test('a camp runs from its first session’s start to its last session’s end, and has no dates without a session', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const camp = async (name: string) =>
        (await ctx.db.get(
          'camps',
          await insertDraftCamp(ctx, s.organizationId, {
            name,
            slug: name.toLowerCase(),
            sport: 'softball',
            locationIds: [s.alpha],
            minimumAge: 8,
            maximumAge: 12,
          }),
        ))!;
      await camp('Empty');
      const dated = await camp('Dated');
      for (const [name, startDate, endDate] of [
        ['Week 2', '2027-06-14', '2027-06-18'],
        ['Week 1', '2027-06-07', '2027-06-25'],
      ] as const) {
        await insertCampSession(ctx, dated, {
          name,
          startDate,
          endDate,
          places: 10,
          registrationDeadline: startDate,
        });
      }
    });
    const rows = await s.admin.query(api.camps.listForOrganization, {
      organizationId: s.organizationId,
    });
    expect(rows.map((row) => [row.name, row.startDate, row.endDate])).toEqual([
      ['Dated', '2027-06-07', '2027-06-25'],
      ['Empty', undefined, undefined],
    ]);
    expect(rows[0]).toMatchObject({ sport: 'softball', locations: [ALPHA(s)] });
  });

  test('a training program runs from its first to its last scheduled class; cancelled classes do not count', async () => {
    const s = await setup();
    const trainingId = await s.t.run((ctx) =>
      insertDraftTraining(ctx, s.organizationId, {
        name: 'Serving',
        slug: 'serving',
        sport: 'beachVolleyball',
        locationIds: [s.bravo],
        coachName: 'Dana Ruiz',
      }),
    );
    const row = async () =>
      (
        await s.admin.query(api.trainings.listForOrganization, {
          organizationId: s.organizationId,
        })
      )[0];
    expect(await row()).toMatchObject({ sport: 'beachVolleyball', locations: [BRAVO(s)] });
    expect(await row()).not.toHaveProperty('startDate');
    expect(await row()).not.toHaveProperty('endDate');

    await s.t.run(async (ctx) => {
      await insertTrainingClasses(ctx, (await ctx.db.get('trainings', trainingId))!, {
        weekday: 2,
        startTime: '18:00',
        endTime: '19:00',
        firstDate: '2027-03-02',
        weeks: 4,
        placesPerClass: 8,
        registrationDeadline: '2027-03-01',
        allowSingleRegistration: false,
      });
    });
    expect(await row()).toMatchObject({ startDate: '2027-03-02', endDate: '2027-03-23' });

    const cancel = (dates: string[]) =>
      s.t.run(async (ctx) => {
        for (const trainingClass of await ctx.db.query('trainingClasses').collect()) {
          if (dates.includes(trainingClass.date)) {
            await setTrainingClassStatus(ctx, trainingClass, 'cancelled');
          }
        }
      });
    await cancel(['2027-03-02', '2027-03-23']);
    expect(await row()).toMatchObject({ startDate: '2027-03-09', endDate: '2027-03-16' });

    await cancel(['2027-03-09', '2027-03-16']);
    expect(await row()).not.toHaveProperty('startDate');
    expect(await row()).not.toHaveProperty('endDate');
  });

  test('every list refuses a caller who may not manage the organization', async () => {
    const s = await setup();
    const args = { organizationId: s.organizationId };
    const callers = [
      ['signed out', s.t],
      ['not a member', s.t.withIdentity(identity('stranger'))],
      ['organizer', s.t.withIdentity(identity('organizer-a'))],
      ['admin of another organization', s.t.withIdentity(identity('admin-b'))],
    ] as const;
    for (const [label, caller] of callers) {
      for (const list of [
        api.leagues.listForAdmin,
        api.tournaments.listForOrganization,
        api.camps.listForOrganization,
        api.trainings.listForOrganization,
      ]) {
        await expect(caller.query(list, args), label).rejects.toThrow();
      }
    }
  });
});
