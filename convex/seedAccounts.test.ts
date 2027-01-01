/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { api, components, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';
import { isForbidden } from './lib/forbidden';
import { authUserIdByEmail } from './lib/authUsers';
import { hashInviteToken } from './lib/inviteToken';
import { deleteMembership } from './lib/memberships';
import { BILLED_FEE_CAP_CENTS, firstBillLimitField } from './lib/billedFeeCap';
import { periodBefore } from './lib/platformBills';
import { SEASON_GAMES_LIMIT } from './lib/leagueGameInput';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import { addCalendarDays, dateAtUtcMinus12, registrationIsOpen } from './lib/registration';
import { planRoundRobin, startingRoundRobin } from './lib/roundRobin';
import { removeRosterEntry } from './lib/rosterWrites';
import { asked, MINOR_KEY, storedMinor } from './savedMinors.setup';
import schema from './schema';
import seedSource from './seed.ts?raw';
import { DEMO_TOURNAMENT } from './seed';
import { DEMO_LOGO_SLUGS, DEMO_LOGO_TYPE, demoLogoBytes } from './seedAssets';
import { modules } from './test.setup';

const SITE_URL = 'http://localhost:4000';
const DOMAIN = 'demo.omni-league.test';
const EMAILS = {
  owner: `owner@${DOMAIN}`,
  admin: `admin@${DOMAIN}`,
  organizer: `organizer@${DOMAIN}`,
  coach: `coach@${DOMAIN}`,
  player: `player@${DOMAIN}`,
  captain: `captain@${DOMAIN}`,
  guardian: `guardian@${DOMAIN}`,
} as const;
const FICTIONAL_CAPTAINS = [
  `maya.chen@${DOMAIN}`,
  `jordan.reyes@${DOMAIN}`,
  `priya.patel@${DOMAIN}`,
] as const;
const FICTIONAL_FREE_AGENTS = [
  `sam.okoye@${DOMAIN}`,
  `lena.ortiz@${DOMAIN}`,
  `theo.grant@${DOMAIN}`,
] as const;
const PAID_FREE_AGENT = `elle.marsh@${DOMAIN}`;
const OWED_FREE_AGENT = `owen.blake@${DOMAIN}`;
const PLACED_FREE_AGENT = `nia.brooks@${DOMAIN}`;
const REMOVED_PLAYER = `rio.santos@${DOMAIN}`;
const PAID_TEAM_CAPTAIN = `rosa.delgado@${DOMAIN}`;
async function trainingWithSlug(
  ctx: Pick<QueryCtx, 'db'>,
  slug: string,
): Promise<Doc<'trainings'>> {
  const program = (await ctx.db.query('programs').collect()).find((row) => row.slug === slug);
  return (await ctx.db
    .query('trainings')
    .withIndex('by_programId', (q) => q.eq('programId', program!._id))
    .unique())!;
}

/** The seven demo accounts, the three fictional captains, the captain of the paid team, the six fictional free agents, the removed player, the four partners of the Labor Day Sand Slam teams, the four more partners of the Fall Pool Play Open teams, the partner of Pair of Aces, and the second player of Sunburnt. */
const USERS = 28;
const INVITED = `invited@${DOMAIN}`;
const INVITED_COACH = `invited-coach@${DOMAIN}`;
const PASSWORD = 'throwaway demo passphrase 2026';
const OTHER_PASSWORD = 'a different throwaway phrase 2026';
const GULF_COAST = 'gulf-coast-sport-social';
const PORT_ARANSAS = 'port-aransas-beach-volleyball-club';
const SAGUARO = 'saguaro-valley-softball';
const ROCKPORT = 'rockport-sand-volleyball';
const TIMEOUT = 15_000;

const scryptCalls = vi.hoisted(() => ({ count: 0 }));

const CHEAP_SCRYPT_N = 2 ** 4;

// Pure-JavaScript scrypt at the app's cost takes about a quarter of a second a hash, and a test that
// times out cannot cancel the hashing it started, so the cost is cut here; password.test.ts keeps the real one.
vi.mock('@noble/hashes/scrypt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noble/hashes/scrypt.js')>();
  return {
    ...actual,
    scryptAsync: (...[password, salt, options]: Parameters<typeof actual.scryptAsync>) => {
      scryptCalls.count += 1;
      return actual.scryptAsync(password, salt, { ...options, N: CHEAP_SCRYPT_N });
    },
  };
});

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  return t;
}
type T = ReturnType<typeof setup>;

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function pwnedRangeResponse(breachedSuffix?: string): Response {
  const lines = ['0018A45C4D1DEF81644B54AB7F969B88D65:0', '00D4F6E8FA6EECAD2A3AA415EEC418D38EC:2'];
  if (breachedSuffix) lines.push(`${breachedSuffix}:3730471`);
  return new Response(lines.join('\r\n'), { status: 200 });
}

let pwned: ReturnType<typeof vi.fn<(input: RequestInfo | URL) => Promise<Response>>>;

beforeEach(() => {
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
  vi.stubEnv('DEMO_ACCOUNT_PASSWORD', PASSWORD);
  pwned = vi.fn(() => Promise.resolve(pwnedRangeResponse()));
  vi.stubGlobal('fetch', pwned);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = (t: T) => t.action(internal.seed.demo, {});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

async function as(t: T, email: string) {
  const authUserId = await t.run((ctx) => authUserIdByEmail(ctx, email));
  if (!authUserId) throw new Error(`no account for ${email}`);
  return t.withIdentity(identity(authUserId));
}

let addresses = 0;

// IS_TEST is unset, so the per-IP limit is on; each request comes from its own address.
function freshAddress(): string {
  addresses += 1;
  return `10.${(addresses >> 16) & 255}.${(addresses >> 8) & 255}.${addresses & 255}`;
}

async function post(t: T, path: string, body: unknown) {
  const response = await t.fetch(`/api/auth/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: SITE_URL,
      'cf-connecting-ip': freshAddress(),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: text ? (JSON.parse(text) as unknown) : {} };
}

const signIn = (t: T, email: string, password = PASSWORD) =>
  post(t, 'sign-in/email', { email, password });

async function signUp(t: T, email: string, password: string) {
  const answer = await post(t, 'sign-up/email', {
    name: 'Someone Else',
    email,
    password,
    adultConfirmed: true,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

type AuthModel = 'user' | 'account' | 'session';

async function authRows(t: T, model: AuthModel): Promise<Record<string, unknown>[]> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model,
      paginationOpts: { numItems: 200, cursor: null },
    })) as { page: Record<string, unknown>[] };
    return page;
  });
}

async function appRows(t: T) {
  return t.run(async (ctx) => ({
    users: await ctx.db.query('users').collect(),
    memberships: await ctx.db.query('memberships').collect(),
    invites: await ctx.db.query('invites').collect(),
    organizations: await ctx.db.query('organizations').collect(),
    leagues: await ctx.db.query('leagues').collect(),
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    freeAgents: await ctx.db.query('freeAgents').collect(),
    campRegistrations: await ctx.db.query('campRegistrations').collect(),
  }));
}

/** Each demo team of the season by name, with its captain's address and its roster entries' addresses. */
async function demoTeams(t: T) {
  return t.run(async (ctx) => {
    const season = (await ctx.db.query('seasons').collect()).find(
      (row) => row.slug === 'upcoming-season' && row.minimumRosterSize === 4,
    );
    if (!season) throw new Error('demo season missing');
    const users = await ctx.db.query('users').collect();
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'user',
      paginationOpts: { numItems: 200, cursor: null },
    })) as { page: { _id: string; email: string }[] };
    const emailOf = (userId: string) => {
      const authUserId = users.find((user) => user._id === userId)?.authUserId;
      return page.find((authUser) => authUser._id === authUserId)?.email;
    };
    const entries = await ctx.db.query('rosterEntries').collect();
    const teams = (await ctx.db.query('teams').collect()).filter((t) => t.seasonId === season._id);
    return {
      teamCount: (await ctx.db.get('seasons', season._id))?.teamCount,
      teams: Object.fromEntries(
        teams.map((team) => [
          team.name,
          {
            captain: emailOf(team.captainUserId),
            rosterCount: team.rosterCount,
            roster: entries
              .filter((entry) => entry.teamId === team._id)
              .map((entry) => [emailOf(entry.userId), entry.status, entry.source]),
          },
        ]),
      ),
    };
  });
}

async function membershipsOf(t: T, email: string) {
  return t.run(async (ctx) => {
    const authUserId = await authUserIdByEmail(ctx, email);
    if (!authUserId) return [];
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return [];
    const rows = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', user._id))
      .collect();
    const result = [];
    for (const row of rows) {
      const organization = await ctx.db.get('organizations', row.organizationId);
      const leagues = [];
      for (const id of row.leagueIds) leagues.push((await ctx.db.get('leagues', id))?.slug);
      const programs = [];
      for (const id of row.programIds ?? [])
        programs.push((await ctx.db.get('programs', id))?.slug);
      result.push({
        organization: organization?.slug,
        role: row.role,
        leagues,
        ...(programs.length > 0 && { programs }),
      });
    }
    return result.sort((a, b) => String(a.organization).localeCompare(String(b.organization)));
  });
}

async function refused(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (failure) {
    return isForbidden(failure) || String(failure).includes('Not allowed');
  }
  return false;
}

const ALL = (code: string) => ({
  owner: code,
  admin: code,
  organizer: code,
  coach: code,
  player: code,
  captain: code,
  guardian: code,
});

// An action's storage write can land in another function's transaction in convex-test: https://github.com/convex/convex-test/pull/151
async function seedDataWithLogos(t: T) {
  await t.mutation(internal.seed.insertDemoData, {});
  return t.run(async (ctx) => {
    const ids: Id<'_storage'>[] = [];
    for (const slug of DEMO_LOGO_SLUGS) {
      const id = await ctx.storage.store(
        new Blob([demoLogoBytes(slug).slice()], { type: DEMO_LOGO_TYPE }),
      );
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', slug))
        .unique();
      await ctx.db.patch('organizations', organization!._id, { logoStorageId: id });
      ids.push(id);
    }
    return ids.sort();
  });
}

async function logoFiles(t: T) {
  return t.run(async (ctx) => {
    const organizations = await ctx.db.query('organizations').collect();
    const files = await ctx.db.system.query('_storage').collect();
    return {
      files: files.map((file) => file._id).sort(),
      logos: organizations.map((organization) => organization.logoStorageId).sort(),
    };
  });
}

const DATA = {
  organizations: 7,
  locations: 25,
  customLevels: 1,
  leagues: 47,
  seasons: 10,
  tournaments: 9,
  camps: 5,
  campSessions: 7,
  trainings: 4,
  trainingClasses: 20,
  connectedAccounts: 3,
  platformBills: 2,
};

describe('seed:demo accounts: a new deployment', () => {
  test(
    'creates the seven accounts, which sign in with the password, and the demo teams',
    async () => {
      const t = setup();
      const result = await run(t);
      expect(result).toEqual({
        ...DATA,
        logos: 7,
        memberships: 10,
        invites: 2,
        teams: 50,
        teamInvites: 4,
        freeAgents: 8,
        campRegistrations: 3,
        campWaitlistEntries: 1,
        trainingRegistrations: 3,
        trainingWaitlistEntries: 2,
        accounts: ALL('created'),
      });
      for (const email of Object.values(EMAILS)) {
        const answer = await signIn(t, email);
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        expect(answer.json).toHaveProperty('token');
      }
      expect((await signIn(t, EMAILS.admin, OTHER_PASSWORD)).status).toBe(401);
      const { users } = await appRows(t);
      expect(users).toHaveLength(USERS);
      for (const user of users) expect(user.adultConfirmedAt).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  test(
    'with sending on, creates every account and fictional user verified and sends no email',
    async () => {
      vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
      const t = setup();
      await run(t);
      const authUsers = await authRows(t, 'user');
      expect(authUsers.length).toBeGreaterThan(Object.keys(EMAILS).length);
      for (const user of authUsers) expect(user['emailVerified'], String(user['email'])).toBe(true);
      expect(await t.run((ctx) => ctx.db.query('authEmailSends').collect())).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'marks a demo account that exists unverified with the demo password verified',
    async () => {
      vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
      const t = setup();
      await signUp(t, EMAILS.player, PASSWORD);
      expect((await signIn(t, EMAILS.player)).status).toBe(403);
      const result = await run(t);
      expect(result.accounts.player).toBe('exists');
      expect((await signIn(t, EMAILS.player)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'gives each account its memberships and the two pending invites',
    async () => {
      const t = setup();
      await run(t);
      expect(await membershipsOf(t, EMAILS.owner)).toEqual([
        { organization: GULF_COAST, role: 'owner', leagues: [] },
        { organization: PORT_ARANSAS, role: 'owner', leagues: [] },
        { organization: ROCKPORT, role: 'owner', leagues: [] },
        { organization: SAGUARO, role: 'owner', leagues: [] },
      ]);
      expect(await membershipsOf(t, EMAILS.admin)).toEqual([
        { organization: GULF_COAST, role: 'admin', leagues: [] },
        { organization: PORT_ARANSAS, role: 'admin', leagues: [] },
        { organization: ROCKPORT, role: 'admin', leagues: [] },
        { organization: SAGUARO, role: 'admin', leagues: [] },
      ]);
      expect(await membershipsOf(t, EMAILS.organizer)).toEqual([
        {
          organization: GULF_COAST,
          role: 'assigned',
          leagues: ['sunday-reverse-coed-4s'],
          programs: ['gulf-coast-beach-open'],
        },
      ]);
      expect(await membershipsOf(t, EMAILS.coach)).toEqual([
        { organization: GULF_COAST, role: 'assigned', leagues: [] },
      ]);
      expect(await membershipsOf(t, EMAILS.player)).toEqual([]);
      expect(await membershipsOf(t, EMAILS.captain)).toEqual([]);
      const { memberships, invites, leagues, organizations } = await appRows(t);
      expect(memberships).toHaveLength(10);
      for (const organization of organizations) {
        const recount = memberships.filter((m) => m.organizationId === organization._id).length;
        expect(organization.staffCount, organization.slug).toBe(recount);
      }
      expect(invites).toHaveLength(2);
      for (const organization of organizations) {
        const recount = invites.filter(
          (invite) => invite.organizationId === organization._id && invite.status === 'pending',
        ).length;
        expect(organization.pendingInviteCount, organization.slug).toBe(recount);
      }
      const gulfCoast = organizations.find((o) => o.slug === GULF_COAST);
      expect(gulfCoast?.pendingInviteCount).toBe(2);
      const league = leagues.find(
        (l) => l.slug === 'coed-7v7-rec' && l.organizationId === gulfCoast?._id,
      );
      expect(invites[0]).toMatchObject({
        organizationId: gulfCoast?._id,
        email: INVITED,
        role: 'assigned',
        leagueIds: [league?._id],
        status: 'pending',
      });
      expect(invites[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(invites[0]?.expiresAt).toBeGreaterThan(Date.now());
    },
    TIMEOUT,
  );

  test(
    'the admin account sees the demo custom level D in its softball levels and in its league’s label',
    async () => {
      const t = setup();
      await run(t);
      const { organizations } = await appRows(t);
      const saguaro = organizations.find((o) => o.slug === SAGUARO);
      if (!saguaro) throw new Error('demo organization missing');
      const admin = await as(t, EMAILS.admin);
      expect(
        (
          await admin.query(api.customLevels.listForSport, {
            organizationId: saguaro._id,
            sport: 'softball',
          })
        ).map(({ name, standardLevel }) => [name, standardLevel]),
      ).toEqual([['D', 'rec']]);
      const labels = (
        await admin.query(api.leagues.listForAdmin, { organizationId: saguaro._id })
      ).map((league) => league.divisionLabel);
      expect(labels).toContain('Men · 10v10 · D (Rec)');
    },
    TIMEOUT,
  );

  test(
    'coach@ reads what it coaches, a draft camp included, and manages nothing',
    async () => {
      const t = setup();
      await run(t);
      const coach = await as(t, EMAILS.coach);
      const camp = (campSlug: string) =>
        coach.query(api.camps.getForManagement, { orgSlug: GULF_COAST, campSlug });
      const training = (trainingSlug: string) =>
        coach.query(api.trainings.getForManagement, { orgSlug: GULF_COAST, trainingSlug });
      expect((await camp('junior-beach-volleyball-camp'))?.role).toBe('coach');
      expect(await camp('fall-break-camp')).toMatchObject({ role: 'coach', status: 'draft' });
      const clinic = (await training('thursday-drop-in-clinic'))!;
      expect(clinic.role).toBe('coach');
      expect(await refused(() => camp('adult-beach-skills-camp'))).toBe(true);
      expect(await refused(() => training('tuesday-serving-clinic'))).toBe(true);
      const waiting = await coach.query(api.trainingWaitlist.listForTraining, {
        trainingId: clinic.trainingId,
      });
      expect(waiting.length).toBeGreaterThan(0);
      const { organizationId } = clinic;
      const admin = await as(t, EMAILS.admin);
      const staff = await admin.query(api.memberships.listForOrganization, { organizationId });
      const coachRow = staff.find(({ email }) => email === EMAILS.coach);
      expect(coachRow).not.toHaveProperty('campNames');
      expect(coachRow).toMatchObject({
        coaches: [
          { name: 'Fall Break Camp' },
          { name: 'Junior Beach Volleyball Camp' },
          { name: 'Thursday Drop-in Clinic' },
        ],
      });
    },
    TIMEOUT,
  );

  test(
    'Junior Beach Volleyball Camp shows a coach with a name only, one invited, and one with access, once',
    async () => {
      const t = setup();
      await run(t);
      expect((await run(t)).invites).toBe(0);
      const admin = await as(t, EMAILS.admin);
      const slugs = { orgSlug: GULF_COAST, campSlug: 'junior-beach-volleyball-camp' };
      const { programId } = (await admin.query(api.camps.getForManagement, slugs))!;
      const coaches = await admin.query(api.programCoaches.listForManagement, { programId });
      const programCoachId = expect.any(String) as string;
      expect(coaches).toEqual([
        { programCoachId, name: 'Dana Ruiz' },
        {
          ...{ programCoachId, name: 'Priya Nair' },
          invite: {
            email: INVITED_COACH,
            expiresAt: expect.any(Number) as number,
            keeps: 'nothing',
          },
        },
        { programCoachId, name: 'Demo Coach', access: { email: EMAILS.coach, keeps: 'other' } },
      ]);
    },
    TIMEOUT,
  );

  test(
    'each account sees what its role should: admin, assigned organizer, plain player',
    async () => {
      const t = setup();
      await run(t);
      const { organizations, leagues } = await appRows(t);
      const gulfCoast = organizations.find((o) => o.slug === GULF_COAST);
      const portAransas = organizations.find((o) => o.slug === PORT_ARANSAS);
      if (!gulfCoast || !portAransas) throw new Error('demo organizations missing');
      const gulfCoastLeagues = leagues.filter((l) => l.organizationId === gulfCoast._id);
      expect(gulfCoastLeagues).toHaveLength(6);

      const admin = await as(t, EMAILS.admin);
      expect((await admin.query(api.organizations.listMine, {})).map((o) => o.slug)).toEqual([
        GULF_COAST,
        PORT_ARANSAS,
        ROCKPORT,
        SAGUARO,
      ]);
      expect(
        (await admin.query(api.leagues.listForAdmin, { organizationId: gulfCoast._id })).map(
          (l) => l.slug,
        ),
      ).toHaveLength(6);
      const staff = await admin.query(api.memberships.listForOrganization, {
        organizationId: gulfCoast._id,
      });
      expect(staff.map((s) => [s.email, s.role]).sort()).toEqual([
        [EMAILS.admin, 'admin'],
        [EMAILS.coach, 'assigned'],
        [EMAILS.organizer, 'assigned'],
        [EMAILS.owner, 'owner'],
      ]);
      expect(staff.find((s) => s.email === EMAILS.organizer)?.tournamentNames).toEqual([
        'Gulf Coast Beach Open',
      ]);
      expect(
        (await admin.query(api.camps.listForOrganization, { organizationId: gulfCoast._id }))
          .map(({ name, status, minimumAge, maximumAge }) => [name, status, minimumAge, maximumAge])
          .sort(),
      ).toEqual([
        ['Adult Beach Skills Camp', 'published', 18, 99],
        ['Beach Defense Camp', 'published', 18, 99],
        ['Fall Break Camp', 'draft', 10, 16],
        ['Junior Beach Volleyball Camp', 'published', 9, 14],
        ['Softball Fundamentals Camp', 'published', 8, 12],
      ]);
      expect(
        await admin.query(api.trainings.listForOrganization, { organizationId: gulfCoast._id }),
      ).toMatchObject([
        { name: 'Footwork Clinic', coachNames: ['Priya Nair'], status: 'published' },
        { name: 'Saturday Hitting Clinic', coachNames: ['Marcus Webb'], status: 'draft' },
        {
          name: 'Thursday Drop-in Clinic',
          coachNames: ['Marcus Webb', 'Priya Nair', 'Demo Coach'],
          status: 'published',
        },
        { name: 'Tuesday Serving Clinic', coachNames: ['Dana Ruiz'], status: 'published' },
      ]);
      const pending = await admin.query(api.invites.listPending, {
        organizationId: gulfCoast._id,
      });
      expect(pending).toMatchObject([
        { email: INVITED, role: 'assigned', leagueNames: ['Coed 7v7 Rec'] },
        {
          email: INVITED_COACH,
          leagueNames: [],
          coaches: [{ type: 'camp', name: 'Junior Beach Volleyball Camp' }],
        },
      ]);

      const organizer = await as(t, EMAILS.organizer);
      expect(
        await refused(() =>
          organizer.query(api.camps.listForOrganization, { organizationId: gulfCoast._id }),
        ),
      ).toBe(true);
      expect(
        await refused(() =>
          organizer.query(api.trainings.listForOrganization, { organizationId: gulfCoast._id }),
        ),
      ).toBe(true);
      expect(await organizer.query(api.organizations.listMine, {})).toEqual([
        {
          name: 'Gulf Coast Sport & Social',
          slug: GULF_COAST,
          role: 'assigned',
          leagues: [{ name: 'Sunday Reverse Coed 4s', slug: 'sunday-reverse-coed-4s' }],
          tournaments: [{ name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' }],
        },
      ]);
      expect(
        await organizer.query(api.tournaments.getForManagement, {
          orgSlug: GULF_COAST,
          tournamentSlug: 'gulf-coast-beach-open',
        }),
      ).toMatchObject({ slug: 'gulf-coast-beach-open', role: 'assigned' });
      expect(
        await refused(() =>
          organizer.query(api.tournaments.getForManagement, {
            orgSlug: GULF_COAST,
            tournamentSlug: 'winter-doubles-classic',
          }),
        ),
      ).toBe(true);
      expect(
        await organizer.query(api.leagues.getOrganizerContext, {
          orgSlug: GULF_COAST,
          leagueSlug: 'sunday-reverse-coed-4s',
        }),
      ).toMatchObject({ slug: 'sunday-reverse-coed-4s', role: 'assigned' });
      expect(
        await refused(() =>
          organizer.query(api.leagues.getOrganizerContext, {
            orgSlug: GULF_COAST,
            leagueSlug: 'coed-7v7-rec',
          }),
        ),
      ).toBe(true);
      expect(
        await refused(() =>
          organizer.query(api.leagues.listForAdmin, { organizationId: gulfCoast._id }),
        ),
      ).toBe(true);
      expect(
        await refused(() =>
          organizer.query(api.memberships.listForOrganization, { organizationId: gulfCoast._id }),
        ),
      ).toBe(true);
      expect(
        await refused(() =>
          organizer.query(api.invites.listPending, { organizationId: gulfCoast._id }),
        ),
      ).toBe(true);

      const player = await as(t, EMAILS.player);
      expect(await player.query(api.organizations.listMine, {})).toEqual([]);
      for (const query of [
        () => player.query(api.leagues.listForAdmin, { organizationId: gulfCoast._id }),
        () => player.query(api.memberships.listForOrganization, { organizationId: gulfCoast._id }),
        () => player.query(api.invites.listPending, { organizationId: gulfCoast._id }),
        () =>
          player.query(api.leagues.getOrganizerContext, {
            orgSlug: GULF_COAST,
            leagueSlug: 'sunday-reverse-coed-4s',
          }),
      ]) {
        expect(await refused(query)).toBe(true);
      }
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the demo teams', () => {
  /** The entry of the player who joined Sand Sharks by invite. */
  async function invitedShark(ctx: Pick<QueryCtx, 'db'>): Promise<Doc<'rosterEntries'>> {
    const sharks = (await ctx.db.query('teams').collect()).find(
      ({ name }) => name === 'Sand Sharks',
    );
    return (await ctx.db.query('rosterEntries').collect()).find(
      (row) => row.source === 'invite' && row.status === 'rostered' && row.teamId === sharks?._id,
    )!;
  }

  test(
    'shows organizer@ locked prices on the season with teams, and open ones on the later draft',
    async () => {
      const t = setup();
      await run(t);
      const organizer = await as(t, EMAILS.organizer);
      const prices = async (seasonSlug: string) => {
        const season = await organizer.query(api.seasons.getOrganizerView, {
          orgSlug: GULF_COAST,
          leagueSlug: 'sunday-reverse-coed-4s',
          seasonSlug,
        });
        return { teamPriceCents: season?.teamPriceCents, pricesLocked: season?.pricesLocked };
      };
      expect(await prices('upcoming-season')).toEqual({
        teamPriceCents: 40000,
        pricesLocked: true,
      });
      expect(await prices('later-season')).toEqual({ teamPriceCents: 40000, pricesLocked: false });
    },
    TIMEOUT,
  );

  test(
    'shows organizer@ and admin@ the locked prices of the Gulf Coast Beach Open and the Tuesday Serving Clinic',
    async () => {
      const t = setup();
      await run(t);
      const organizer = await as(t, EMAILS.organizer);
      await expect(
        organizer.query(api.tournaments.getForManagement, {
          orgSlug: GULF_COAST,
          tournamentSlug: 'gulf-coast-beach-open',
        }),
      ).resolves.toMatchObject({
        teamPriceCents: 8000,
        pricesLocked: true,
        pricesAvailable: true,
        priceLimits: { floorCents: 200 },
      });
      const admin = await as(t, EMAILS.admin);
      await expect(
        admin.query(api.trainings.getForManagement, {
          orgSlug: GULF_COAST,
          trainingSlug: 'tuesday-serving-clinic',
        }),
      ).resolves.toMatchObject({
        seriesPriceCents: 12000,
        classPriceCents: 2000,
        pricesLocked: true,
      });
    },
    TIMEOUT,
  );

  test(
    'puts five teams in sunday-reverse-coed-4s / upcoming-season, Sand Sharks captained by captain@ with player@ joined by invite',
    async () => {
      const t = setup();
      await run(t);
      expect(await demoTeams(t)).toEqual({
        teamCount: 5,
        teams: {
          'Dune Patrol': {
            captain: PAID_TEAM_CAPTAIN,
            rosterCount: 5,
            roster: [
              [PAID_TEAM_CAPTAIN, 'rostered', 'captain'],
              [`kai.mendoza@${DOMAIN}`, 'rostered', 'invite'],
              [`zoe.hartley@${DOMAIN}`, 'rostered', 'invite'],
              [`omar.haddad@${DOMAIN}`, 'rostered', 'invite'],
              [`ines.costa@${DOMAIN}`, 'rostered', 'invite'],
            ],
          },
          'Net Results': {
            captain: FICTIONAL_CAPTAINS[0],
            rosterCount: 1,
            roster: [
              [FICTIONAL_CAPTAINS[0], 'rostered', 'captain'],
              [REMOVED_PLAYER, 'removed', 'invite'],
            ],
          },
          'Block Party': {
            captain: FICTIONAL_CAPTAINS[1],
            rosterCount: 2,
            roster: [
              [FICTIONAL_CAPTAINS[1], 'rostered', 'captain'],
              [EMAILS.guardian, 'rostered', 'invite'],
            ],
          },
          'Dig Dynasty': {
            captain: FICTIONAL_CAPTAINS[2],
            rosterCount: 2,
            roster: [
              [FICTIONAL_CAPTAINS[2], 'rostered', 'captain'],
              [PLACED_FREE_AGENT, 'rostered', 'placement'],
            ],
          },
          'Sand Sharks': {
            captain: EMAILS.captain,
            rosterCount: 2,
            roster: [
              [EMAILS.captain, 'rostered', 'captain'],
              [EMAILS.player, 'rostered', 'invite'],
            ],
          },
        },
      });
      const captain = await as(t, EMAILS.captain);
      const slugs = {
        orgSlug: GULF_COAST,
        leagueSlug: 'sunday-reverse-coed-4s',
        seasonSlug: 'upcoming-season',
      };
      const registration = await captain.query(api.seasons.getForRegistration, slugs);
      expect(registration?.team).toMatchObject({
        name: 'Sand Sharks',
        isCaptain: true,
        rosterCount: 2,
      });
      const teamId = registration?.team?.teamId ?? '';
      expect(await captain.query(api.teams.getForMember, { teamId })).toMatchObject({
        name: 'Sand Sharks',
        rosterCount: 2,
        roster: [
          { name: 'Demo Captain', isCaptain: true, isViewer: true },
          { name: 'Demo Player', isCaptain: false, isViewer: false },
        ],
      });
      const player = await as(t, EMAILS.player);
      expect((await player.query(api.seasons.getForRegistration, slugs))?.team).toMatchObject({
        name: 'Sand Sharks',
        isCaptain: false,
      });
      const { entry, sharks } = await t.run(async (ctx) => ({
        entry: await invitedShark(ctx),
        sharks: (await ctx.db.query('teams').collect()).find((row) => row.name === 'Sand Sharks'),
      }));
      expect(entry.addedByUserId).toBe(sharks?.captainUserId);
      // Each fictional captain's password was random and discarded.
      for (const email of FICTIONAL_CAPTAINS) {
        expect((await signIn(t, email)).status).toBe(401);
      }
    },
    TIMEOUT,
  );

  test(
    'puts four teams in gulf-coast-beach-open, Sand Crabs captained by player@, once',
    async () => {
      const t = setup();
      await run(t);
      const tournamentTeams = () =>
        t.run(async (ctx) => {
          const tournaments = await ctx.db.query('tournaments').collect();
          const programs = await ctx.db.query('programs').collect();
          const only = tournaments.find(
            (row) =>
              programs.find((program) => program._id === row.programId)?.slug ===
              'gulf-coast-beach-open',
          );
          const teams = (await ctx.db.query('teams').collect()).filter(
            (row) => row.tournamentId === only?._id,
          );
          const users = await ctx.db.query('users').collect();
          const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
            model: 'user',
            paginationOpts: { numItems: 200, cursor: null },
          })) as { page: { _id: string; email: string }[] };
          const emailOf = (userId: string) =>
            page.find(
              (authUser) => authUser._id === users.find((user) => user._id === userId)?.authUserId,
            )?.email;
          return {
            tournament: programs.find((program) => program._id === only?.programId)?.slug,
            teamCount: only?.teamCount,
            captains: Object.fromEntries(
              teams.map((team) => [team.name, [emailOf(team.captainUserId), team.rosterCount]]),
            ),
          };
        });
      expect(await tournamentTeams()).toEqual({
        tournament: 'gulf-coast-beach-open',
        teamCount: 4,
        captains: {
          'Sand Crabs': [EMAILS.player, 2],
          'Beach Bombers': [FICTIONAL_CAPTAINS[0], 2],
          'Set Point': [FICTIONAL_CAPTAINS[1], 1],
          'Spike Squad': [FICTIONAL_CAPTAINS[2], 1],
        },
      });
      await run(t);
      expect((await tournamentTeams()).teamCount).toBe(4);
    },
    TIMEOUT,
  );

  test(
    'shows admin@ the full gulf-coast-king-of-the-beach with its four teams and one waiting team',
    async () => {
      const t = setup();
      await run(t);
      const slugs = { orgSlug: GULF_COAST, tournamentSlug: 'gulf-coast-king-of-the-beach' };
      const admin = await as(t, EMAILS.admin);
      expect(await admin.query(api.tournaments.getForManagement, slugs)).toMatchObject({
        status: 'published',
        maximumTeams: 4,
        teamCount: 4,
      });
      expect(await admin.query(api.waitlist.listForTournament, slugs)).toMatchObject({
        rows: [{ teamName: 'Sunrise Setters', captainName: 'Lena Ortiz' }],
        waitlistCount: 1,
      });
      const organizer = await as(t, EMAILS.organizer);
      await expect(organizer.query(api.waitlist.listForTournament, slugs)).rejects.toThrow();
    },
    TIMEOUT,
  );

  test(
    'adds Sand Sharks on a later run once the captain@ account exists, and nothing after that',
    async () => {
      const t = setup();
      await t.mutation(internal.seed.insertDemoData, {});
      expect(await t.mutation(internal.seed.insertDemoTeams, { captains: [] })).toBe(0);
      const first = await run(t);
      expect(first.teams).toBe(50);
      vi.stubEnv('DEMO_ACCOUNT_PASSWORD', undefined);
      expect((await run(t)).teams).toBe(0);
      vi.stubEnv('DEMO_ACCOUNT_PASSWORD', PASSWORD);
      expect((await run(t)).teams).toBe(0);
      expect(Object.keys((await demoTeams(t)).teams)).toHaveLength(5);
    },
    TIMEOUT,
  );

  test(
    'a second run leaves player@ on Sand Sharks once, with one accepted invite',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      expect((await demoTeams(t)).teams['Sand Sharks']).toEqual({
        captain: EMAILS.captain,
        rosterCount: 2,
        roster: [
          [EMAILS.captain, 'rostered', 'captain'],
          [EMAILS.player, 'rostered', 'invite'],
        ],
      });
      const invites = await t.run((ctx) => ctx.db.query('teamInvites').collect());
      expect(invites.filter((row) => row.tokenHash === 'demo-invite-player')).toMatchObject([
        { status: 'accepted' },
      ]);
    },
    TIMEOUT,
  );

  test(
    'does not put player@ back on Sand Sharks after the entry is removed',
    async () => {
      const t = setup();
      await run(t);
      await t.run(async (ctx) => {
        const entry = await invitedShark(ctx);
        await removeRosterEntry(ctx, entry, entry.addedByUserId);
      });
      await run(t);
      expect((await demoTeams(t)).teams['Sand Sharks']).toEqual({
        captain: EMAILS.captain,
        rosterCount: 1,
        roster: [
          [EMAILS.captain, 'rostered', 'captain'],
          [EMAILS.player, 'removed', 'invite'],
        ],
      });
    },
    TIMEOUT,
  );

  test(
    'keeps one removed entry on Net Results, removed by its captain, once, which no one signs in as',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      expect((await demoTeams(t)).teams['Net Results']).toEqual({
        captain: FICTIONAL_CAPTAINS[0],
        rosterCount: 1,
        roster: [
          [FICTIONAL_CAPTAINS[0], 'rostered', 'captain'],
          [REMOVED_PLAYER, 'removed', 'invite'],
        ],
      });
      const { removed, netResults } = await t.run(async (ctx) => ({
        removed: (await ctx.db.query('rosterEntries').collect()).find(
          (row) => row.status === 'removed',
        ),
        netResults: (await ctx.db.query('teams').collect()).find(
          (row) => row.name === 'Net Results',
        ),
      }));
      expect(removed?.removedByUserId).toBe(netResults?.captainUserId);
      expect(removed?.removedAt).toEqual(expect.any(Number));
      expect((await signIn(t, REMOVED_PLAYER)).status).toBe(401);
    },
    TIMEOUT,
  );

  test(
    'puts two pending invites with marker hashes on Sand Sharks, once, which no token opens',
    async () => {
      const t = setup();
      const first = await run(t);
      expect(first.teamInvites).toBe(4);
      const captain = await as(t, EMAILS.captain);
      const registration = await captain.query(api.seasons.getForRegistration, {
        orgSlug: GULF_COAST,
        leagueSlug: 'sunday-reverse-coed-4s',
        seasonSlug: 'upcoming-season',
      });
      const teamId = registration?.team?.teamId;
      if (!teamId) throw new Error('Sand Sharks missing');
      const pending = await captain.query(api.teamInvites.listPending, { teamId });
      expect(pending.rows.map((row) => row.email)).toEqual([
        'devon.park@demo.omni-league.test',
        'kai.nakamura@demo.omni-league.test',
      ]);
      expect(pending.total).toBe(2);
      const rows = await t.run((ctx) => ctx.db.query('teamInvites').collect());
      const markers = rows.map((row) => row.tokenHash);
      expect(rows.map((row) => [row.tokenHash, row.status])).toEqual([
        ['demo-invite-1', 'pending'],
        ['demo-invite-2', 'pending'],
        ['demo-invite-player', 'accepted'],
        ['demo-invite-tournament-1', 'pending'],
        ['demo-invite-tournament-player', 'accepted'],
      ]);
      for (const marker of markers) expect(marker).not.toMatch(/^[0-9a-f]{64}$/);
      expect(await hashInviteToken('demo-invite-1')).toMatch(/^[0-9a-f]{64}$/);

      await captain.mutation(api.teamInvites.revoke, { inviteId: pending.rows[0].inviteId });
      expect((await run(t)).teamInvites).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('teamInvites').collect())).toHaveLength(5);
    },
    TIMEOUT,
  );

  test(
    'puts one pending invite and one accepted player on Sand Crabs, once, which player@ sees',
    async () => {
      const t = setup();
      await run(t);
      expect((await run(t)).teamInvites).toBe(0);
      const player = await as(t, EMAILS.player);
      const teams = await player.query(api.teams.listMine, {});
      const crabs = teams.find((team) => team.teamName === 'Sand Crabs');
      if (!crabs) throw new Error('Sand Crabs missing');
      expect(crabs).toMatchObject({ tournamentName: 'Gulf Coast Beach Open', rosterCount: 2 });
      const team = await player.query(api.teams.getForMember, { teamId: crabs.teamId });
      expect(team?.roster.map((row) => row.name)).toEqual([expect.any(String), 'Theo Grant']);
      const pending = await player.query(api.teamInvites.listPending, { teamId: crabs.teamId });
      expect(pending.rows.map((row) => row.email)).toEqual([`ari.silva@${DOMAIN}`]);
      expect(pending.total).toBe(1);
      const rows = await t.run(async (ctx) =>
        (await ctx.db.query('teamInvites').collect()).filter((row) =>
          row.tokenHash.startsWith('demo-invite-tournament'),
        ),
      );
      expect(rows.map((row) => [row.tokenHash, row.status])).toEqual([
        ['demo-invite-tournament-1', 'pending'],
        ['demo-invite-tournament-player', 'accepted'],
      ]);
      for (const row of rows) expect(row).not.toHaveProperty('seasonId');
      const entries = await t.run((ctx) => ctx.db.query('rosterEntries').collect());
      const theo = entries.filter(
        (entry) => entry.source === 'invite' && entry.teamId === crabs.teamId,
      );
      expect(theo).toHaveLength(1);
      expect(theo[0]).not.toHaveProperty('seasonId');
    },
    TIMEOUT,
  );

  test(
    'gives an address someone else holds no team, and seeds the others',
    async () => {
      const t = setup();
      await signUp(t, EMAILS.captain, OTHER_PASSWORD);
      const result = await run(t);
      expect(result.accounts.captain).toBe('conflict');
      expect(result.teams).toBe(47);
      expect(Object.keys((await demoTeams(t)).teams).sort()).toEqual([
        'Block Party',
        'Dig Dynasty',
        'Dune Patrol',
        'Net Results',
      ]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the demo guardian', () => {
  test(
    'guardian@ has saved every minor the demo data places, and nobody else has saved one, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const { placed, participants, saved } = await t.run(async (ctx) => {
        const rosterMinors = (await ctx.db.query('rosterEntries').collect()).flatMap(
          ({ userId, minorName }) => (minorName === undefined ? [] : [{ userId, minorName }]),
        );
        const participants = [
          ...(await ctx.db.query('campRegistrations').collect()),
          ...(await ctx.db.query('campWaitlistEntries').collect()),
          ...(await ctx.db.query('trainingRegistrations').collect()),
          ...(await ctx.db.query('trainingWaitlistEntries').collect()),
        ].flatMap(({ userId, participant }) =>
          participant.kind === 'minor'
            ? [{ userId, minorId: participant.minorId, minorName: participant.minorName }]
            : [],
        );
        return {
          placed: [...rosterMinors, ...participants],
          participants,
          saved: await ctx.db.query('minors').collect(),
        };
      });
      const names = saved.map(({ name }) => name).sort();
      expect(names).toEqual(['Ava Lane', 'Leo R.', 'Maya R.', 'Sam R.']);
      expect([...new Set(placed.map(({ minorName }) => minorName))].sort()).toEqual(names);
      expect(participants).toHaveLength(6);
      for (const { minorId, minorName } of participants) {
        expect(saved.find(({ _id }) => _id === minorId)?.name).toBe(minorName);
      }
      const guardianIds = [...placed.map(({ userId }) => userId)].concat(
        saved.map(({ guardianUserId }) => guardianUserId),
      );
      expect(new Set(guardianIds).size).toBe(1);

      const guardian = await as(t, EMAILS.guardian);
      expect((await guardian.query(api.minors.listMine, {})).map(({ name }) => name)).toEqual(
        names,
      );
    },
    TIMEOUT,
  );

  test(
    'puts guardian@’s minor on Block Party once, with counters that match a recount, shortened for other teams',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const minors = await t.run(async (ctx) =>
        (await ctx.db.query('rosterEntries').collect()).filter(
          (entry) => entry.minorName !== undefined,
        ),
      );
      expect(minors).toMatchObject([
        { minorName: 'Ava Lane', status: 'rostered' },
        { minorName: 'Leo R.', status: 'rostered' },
      ]);
      const teams = await t.run((ctx) => ctx.db.query('teams').collect());
      const entries = await t.run((ctx) => ctx.db.query('rosterEntries').collect());
      for (const team of teams) {
        const rostered = entries.filter(
          (entry) => entry.teamId === team._id && entry.status === 'rostered',
        );
        expect({ team: team.name, count: team.rosterCount }).toEqual({
          team: team.name,
          count: rostered.length,
        });
      }

      const guardian = await as(t, EMAILS.guardian);
      const mine = await guardian.query(api.teams.listMine, {});
      expect(mine.map((row) => [row.teamName, row.role]).sort()).toEqual([
        ['Block Party', 'guardian'],
        ['Net Six', 'guardian'],
      ]);
      const blockParty = mine.find((row) => row.teamName === 'Block Party')!.teamId;
      const own = await guardian.query(api.teams.getForMember, { teamId: blockParty });
      expect(own?.roster.find((row) => row.minor !== null)).toMatchObject({
        name: 'Ava Lane',
        minor: { guardianName: 'Demo Guardian' },
      });
      const captain = await as(t, EMAILS.captain);
      const opponent = await captain.query(api.teams.getForMember, { teamId: blockParty });
      expect(opponent?.roster.map((row) => row.name)).toContain('Ava L.');
      expect(JSON.stringify(opponent)).not.toContain('Lane');
      expect(JSON.stringify(opponent)).not.toContain('Demo Guardian');
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the demo team payments', () => {
  test(
    'pays for Block Party, Dune Patrol and the tournament team Beach Bombers once, and leaves Sand Sharks and Sand Crabs due',
    async () => {
      const t = setup();
      await run(t);
      await run(t);

      const rows = await t.run(async (ctx) => ({
        payments: await ctx.db.query('payments').collect(),
        assessments: await ctx.db.query('feeAssessments').collect(),
        teams: await ctx.db.query('teams').collect(),
      }));
      const paidFor = (teamName: string) => {
        const { _id } = rows.teams.find(({ name }) => name === teamName)!;
        return {
          payments: rows.payments.filter(({ teamId }) => teamId === _id),
          places: rows.assessments
            .filter(({ teamId }) => teamId === _id)
            .map((row) => `${row.rosterEntryId ? 'entry' : 'slot'} ${row.status}`)
            .sort(),
        };
      };

      expect(rows.payments.filter(({ kind }) => kind === 'team')).toHaveLength(3);
      const paid = {
        status: 'paid',
        stripeAccountId: 'acct_demo_gulf_coast',
        base: 40_000,
        amount: 40_000,
        count: 4,
        percentPart: 2_000,
        floorPart: 800,
        owed: 2_000,
        carried: 2_000,
        shortfall: 0,
      };
      const blockParty = paidFor('Block Party');
      expect(blockParty.payments).toMatchObject([
        {
          ...paid,
          checkoutSessionId: 'cs_demo_block_party',
          paymentIntentId: 'pi_demo_block_party',
        },
      ]);
      expect(blockParty.payments[0].checkoutCustomerEmail).toBeUndefined();
      expect(blockParty.places).toEqual([
        'entry carried',
        'entry carried',
        'slot prepaid_slot',
        'slot prepaid_slot',
      ]);
      const dunePatrol = paidFor('Dune Patrol');
      expect(dunePatrol.payments).toMatchObject([
        {
          ...paid,
          checkoutSessionId: 'cs_demo_dune_patrol',
          paymentIntentId: 'pi_demo_dune_patrol',
          disputeId: 'du_demo_dune_patrol',
          disputeAmount: 40_000,
          disputeStatus: 'open',
          disputeNeedsResponse: true,
        },
      ]);
      const { disputeEventCreated, disputeEvidenceDueBy } = dunePatrol.payments[0];
      expect(disputeEvidenceDueBy! - disputeEventCreated!).toBe(14 * 24 * 60 * 60 * 1000);
      expect(dunePatrol.places).toEqual([
        'entry billed',
        'entry carried',
        'entry prepaid_slot',
        'entry prepaid_slot',
        'entry prepaid_slot',
      ]);

      const beachBombers = paidFor('Beach Bombers');
      expect(beachBombers.payments).toMatchObject([
        {
          ...{ status: 'paid', stripeAccountId: 'acct_demo_gulf_coast', base: 8_000, count: 2 },
          ...{ amount: 8_000, owed: 400, carried: 400, shortfall: 0 },
          checkoutSessionId: 'cs_demo_beach_bombers',
          paymentIntentId: 'pi_demo_beach_bombers',
        },
      ]);
      expect(beachBombers.payments[0].tournamentId).toBeDefined();
      expect(beachBombers.places).toEqual(['entry carried', 'entry prepaid_slot']);
      const listed = await (
        await as(t, EMAILS.organizer)
      ).query(api.teams.listForTournamentOrganizer, DEMO_TOURNAMENT);
      expect(
        listed!.rows.map(({ name, teamPrice, confirmed, reasons }) => [
          name,
          teamPrice,
          confirmed,
          reasons.map(({ text }) => text),
        ]),
      ).toEqual([
        ['Beach Bombers', 'paid', true, []],
        ['Sand Crabs', 'due', false, ['Team price due']],
        ['Set Point', 'due', false, ['Needs 1 more player', 'Team price due']],
        ['Spike Squad', 'due', false, ['Needs 1 more player', 'Team price due']],
      ]);
      const organizer = await as(t, EMAILS.organizer);
      const sandCrabs = listed!.rows.find(({ name }) => name === 'Sand Crabs')!;
      expect(
        await organizer.query(api.payments.offlineQuote, { teamId: sandCrabs.teamId }),
      ).toMatchObject({ priceCents: 8_000, feeCents: 400, refusal: null });
      const seeds = await organizer.query(api.tournamentGames.getSetup, DEMO_TOURNAMENT);
      expect(seeds!.seeds.map(({ name }) => name)).toEqual(['Beach Bombers']);
      expect(seeds!.unconfirmedCount).toBe(3);
      const free = await (
        await as(t, EMAILS.admin)
      ).query(api.teams.listForTournamentOrganizer, {
        ...DEMO_TOURNAMENT,
        tournamentSlug: 'labor-day-sand-slam',
      });
      expect(free!.rows.map(({ confirmed }) => confirmed)).toEqual(free!.rows.map(() => true));

      const captain = await as(t, EMAILS.captain);
      const sandSharks = (await captain.query(api.teams.listMine, {})).find(
        ({ teamName }) => teamName === 'Sand Sharks',
      )!;
      expect(
        await captain.query(api.payments.teamPayment, { teamId: sandSharks.teamId }),
      ).toMatchObject({ state: 'due', priceCents: 40_000, availability: 'not_configured' });
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the team marked paid offline', () => {
  test(
    'is Dig Dynasty, marked by organizer@ once, for its two players and two free places',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const { marks, places, markedBy } = await t.run(async (ctx) => {
        const digDynasty = (await ctx.db.query('teams').collect()).find(
          ({ name }) => name === 'Dig Dynasty',
        )!;
        const rows = (await ctx.db.query('offlinePayments').collect()).filter(
          ({ teamId }) => teamId === digDynasty._id,
        );
        return {
          marks: rows,
          places: (await ctx.db.query('feeAssessments').collect()).filter(
            ({ offlinePaymentId }) => offlinePaymentId === rows[0]._id,
          ),
          markedBy: await ctx.db.get('users', rows[0].markedByUserId),
        };
      });
      expect(marks).toHaveLength(1);
      expect(marks[0]).toMatchObject({
        ...{ kind: 'team', base: 40_000, count: 4, owed: 2_000 },
        ...{ entriesBilled: 2, slotsBilled: 2 },
      });
      expect(markedBy?.name).toBe('Demo Organizer');
      expect(places.map((row) => `${row.rosterEntryId ? 'entry' : 'slot'} ${row.status}`)).toEqual([
        'entry billed',
        'entry billed',
        'slot billed',
        'slot billed',
      ]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the billed fee cap', () => {
  test(
    'admin@ can’t mark Foul Play paid offline, because the two teams marked before it take Saguaro to the cap, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const admin = await as(t, EMAILS.admin);
      const { organizationId, foulPlay } = await t.run(async (ctx) => {
        const organizations = await ctx.db.query('organizations').collect();
        const teams = await ctx.db.query('teams').collect();
        return {
          organizationId: organizations.find(({ slug }) => slug === SAGUARO)!._id,
          foulPlay: teams.find(({ name }) => name === 'Foul Play')!._id,
        };
      });
      expect(await admin.query(api.billing.nextBill, { organizationId })).toMatchObject({
        groups: [{ reason: 'offline', count: 2, amountCents: BILLED_FEE_CAP_CENTS }],
        firstBillLimit: { capCents: BILLED_FEE_CAP_CENTS, owedCents: BILLED_FEE_CAP_CENTS },
      });
      const quote = await admin.query(api.payments.offlineQuote, { teamId: foulPlay });
      expect(quote.refusal).toMatchObject({
        code: 'billed_fee_cap',
        feeLimit: { lift: { by: 'next_bill' } },
      });
    },
    TIMEOUT,
  );

  test(
    'no other organization without a paid bill owes more than the cap',
    async () => {
      const t = setup();
      await run(t);
      const owed = await t.run(async (ctx) => {
        const organizations = await ctx.db.query('organizations').collect();
        const rows = await Promise.all(
          organizations.map(async ({ _id, slug }) => ({
            slug,
            cents: (await firstBillLimitField(ctx, _id)).firstBillLimit?.owedCents,
          })),
        );
        return rows.filter(({ cents }) => cents !== undefined);
      });
      expect(owed).not.toContainEqual(expect.objectContaining({ slug: GULF_COAST }));
      expect(owed).toHaveLength(DATA.organizations - 1);
      for (const { slug, cents } of owed) {
        expect(cents, slug).toBeLessThanOrEqual(BILLED_FEE_CAP_CENTS);
      }
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the player-priced team', () => {
  test(
    'captain@ has paid on Net Six, guardian@ sees Pay for Leo R. only, and admin@ sees every state, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const { team, payments, places } = await t.run(async (ctx) => {
        const netSix = (await ctx.db.query('teams').collect()).filter(
          ({ name }) => name === 'Net Six',
        );
        const ofTeam = ({ teamId }: { teamId?: string }) => teamId === netSix[0]._id;
        expect(netSix).toHaveLength(1);
        return {
          team: netSix[0],
          payments: (await ctx.db.query('payments').collect()).filter(ofTeam),
          places: (await ctx.db.query('feeAssessments').collect()).filter(ofTeam),
        };
      });
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({
        kind: 'player',
        status: 'paid',
        stripeAccountId: 'acct_demo_gulf_coast',
        checkoutSessionId: 'cs_demo_net_six_captain',
        paymentIntentId: 'pi_demo_net_six_captain',
        base: 6_000,
        count: 1,
        percentPart: 300,
        floorPart: 200,
        owed: 300,
        carried: 300,
        shortfall: 0,
        refundedAmount: 2_000,
        refundedAt: expect.any(Number) as number,
      });
      expect(payments[0].checkoutCustomerEmail).toBeUndefined();
      expect(places.map(({ status, rosterEntryId }) => [status, rosterEntryId])).toEqual([
        ['carried', payments[0].rosterEntryId],
      ]);

      // The rest of what makes a deployment staging, where payments are simulated.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const seenBy = async (email: string) =>
        (await as(t, email)).query(api.payments.playerPayments, { teamId: team._id });
      const captain = await seenBy(EMAILS.captain);
      const refunded = { adjustments: ['Partly refunded ($20.00)'] };
      expect(captain).toMatchObject({
        own: [{ state: 'paid', ...refunded }],
        availability: 'available',
      });
      expect(captain!.rows!.map(({ state }) => state)).toEqual(['paid', 'due', 'due']);
      const guardian = await seenBy(EMAILS.guardian);
      expect(guardian).toMatchObject({
        own: [{ state: 'due', minorName: 'Leo R.', amountCents: 6_000 }],
        availability: 'available',
      });
      expect(guardian).not.toHaveProperty('rows');
      const admin = await seenBy(EMAILS.admin);
      expect(admin!.own).toEqual([]);
      expect(admin!.rows).toEqual([
        { ...captain!.rows![0], ...refunded },
        ...captain!.rows!.slice(1),
      ]);
      expect(await refused(() => seenBy(EMAILS.player))).toBe(true);

      const inactiveFor = async (email: string) => {
        const page = await (await as(t, email)).query(api.teams.getForMember, { teamId: team._id });
        return page!.roster
          .filter(({ rosterEntryId }) => page!.inactiveEntryIds.includes(rosterEntryId))
          .map(({ name }) => name);
      };
      expect(await inactiveFor(EMAILS.captain)).toEqual(['Abby Lund', 'Leo R.']);
      expect(await inactiveFor(EMAILS.guardian)).toEqual(['Leo R.']);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: confirmed teams', () => {
  test(
    'shows organizer@ five teams with only Dune Patrol confirmed, and captain@ why Sand Sharks is not',
    async () => {
      const t = setup();
      await run(t);
      const organizer = await as(t, EMAILS.organizer);
      const season = await organizer.query(api.seasons.getOrganizerView, {
        orgSlug: GULF_COAST,
        leagueSlug: 'sunday-reverse-coed-4s',
        seasonSlug: 'upcoming-season',
      });
      expect(
        season?.teams.map(({ name, confirmed, reasons }) => [
          name,
          confirmed,
          reasons.map(({ text }) => text),
        ]),
      ).toEqual([
        ['Block Party', false, ['Needs 2 more players']],
        ['Dig Dynasty', false, ['Needs 2 more players']],
        ['Dune Patrol', true, []],
        ['Net Results', false, ['Needs 3 more players', 'Team price due']],
        ['Sand Sharks', false, ['Needs 2 more players', 'Team price due']],
      ]);
      expect(
        season?.teams.flatMap(({ name, teamPriceAdjustment: words }) =>
          words ? [[name, words]] : [],
        ),
      ).toEqual([['Dune Patrol', 'Team price: Disputed']]);
      expect(season?.teams.map(({ name, teamPrice }) => [name, teamPrice])).toEqual([
        ['Block Party', 'paid'],
        ['Dig Dynasty', 'paid_offline'],
        ['Dune Patrol', 'paid'],
        ['Net Results', 'due'],
        ['Sand Sharks', 'due'],
      ]);

      const admin = await as(t, EMAILS.admin);
      const gulfCoast = await admin.query(api.organizations.getAdminContext, {
        slug: GULF_COAST,
      });
      const inGulfCoast = { organizationId: gulfCoast!.organizationId };
      expect(await admin.query(api.payments.openDisputes, inGulfCoast)).toMatchObject({
        disputes: [
          {
            name: 'Dune Patrol',
            details: ['Sunday Reverse Coed 4s', 'Upcoming season', 'Team price'],
            amountCents: 40_000,
            needsResponse: true,
          },
        ],
        capped: false,
      });
      const { disputedPayments } = await admin.query(api.organizations.getAttention, inGulfCoast);
      expect(disputedPayments).toEqual({ total: 1, capped: false });

      const dunePatrol = await organizer.query(api.teams.getForMember, {
        teamId: season!.teams.find(({ name }) => name === 'Dune Patrol')!.teamId,
      });
      expect(dunePatrol).toMatchObject({ rosterCount: 5, inactiveEntryIds: [] });

      const captain = await as(t, EMAILS.captain);
      const { teamId } = season!.teams.find(({ name }) => name === 'Sand Sharks')!;
      const sandSharks = await captain.query(api.teams.getForMember, { teamId });
      expect(sandSharks?.confirmation?.reasons.map(({ text }) => text)).toEqual([
        'Needs 2 more players',
        'Team price due',
      ]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the schedule of a season under way', () => {
  test(
    'organizer@ can generate the three games the unconfirmed team has not played, on three game days',
    async () => {
      const t = setup();
      await run(t);
      const slugs = {
        orgSlug: GULF_COAST,
        leagueSlug: 'sunday-reverse-coed-4s',
        seasonSlug: 'current-season',
      };
      const organizer = await as(t, EMAILS.organizer);
      const view = (await organizer.query(api.seasons.getOrganizerView, slugs))!;
      const { orgSlug, leagueSlug } = slugs;
      const league = (await organizer.query(api.leagues.getOrganizerContext, {
        orgSlug,
        leagueSlug,
      }))!;
      const seasonId = view.seasonId;
      const games = await organizer.query(api.leagueGames.listForOrganizer, { seasonId });
      const scheduled = games.map(({ teamA, teamB, date, startTime, locationId, status }) => ({
        teamAId: teamA.teamId,
        teamBId: teamB.teamId,
        date,
        startTime,
        locationId,
        status,
      }));
      const today = dateAtUtcMinus12(Date.now());
      const start = startingRoundRobin({
        today,
        startDate: view.startDate,
        endDate: view.endDate,
        locationIds: league.locations.map(({ locationId }) => locationId),
        games: scheduled,
      });
      const settings = {
        ...start,
        locationIds: start.locationIds as Id<'locations'>[],
        teamIds: view.teams.map(({ teamId }) => teamId),
      };
      const plan = planRoundRobin(settings, {
        today,
        games: scheduled,
        room: SEASON_GAMES_LIMIT - games.length,
      });
      if (plan.kind !== 'games') throw new Error(plan.kind);

      const { made } = await organizer.mutation(api.leagueGames.generate, {
        seasonId,
        settings,
        expected: plan.games,
      });

      const name = (id: string) => view.teams.find(({ teamId }) => teamId === id)!.name;
      expect(
        made
          .map(({ teamAId, teamBId }) => [name(teamAId), name(teamBId)].sort().join(' v '))
          .sort(),
      ).toEqual(['Driftline v Sunburnt', 'Sandstorm v Sunburnt', 'Sunburnt v Tide Pool']);
      expect(new Set(made.map(({ date }) => date)).size).toBe(3);
    },
    TIMEOUT,
  );

  test(
    'six games of four confirmed teams are published around the run and one with Sunburnt is a draft, with the first round’s results and one report waiting, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const slugs = {
        orgSlug: GULF_COAST,
        leagueSlug: 'sunday-reverse-coed-4s',
        seasonSlug: 'current-season',
      };
      const organizer = await as(t, EMAILS.organizer);
      const view = await organizer.query(api.seasons.getOrganizerView, slugs);
      expect(
        view?.teams.map(({ name, rosterCount, confirmed }) => [name, rosterCount, confirmed]),
      ).toEqual([
        ['Driftline', 4, true],
        ['Sandstorm', 4, true],
        ['Shore Thing', 4, true],
        ['Sunburnt', 2, false],
        ['Tide Pool', 4, true],
      ]);

      const today = dateAtUtcMinus12(Date.now());
      const [start, last, next, later] = [-14, -7, 7, 14].map((days) =>
        addCalendarDays(today, days),
      );
      const games = await organizer.query(api.leagueGames.listForOrganizer, {
        seasonId: view!.seasonId,
      });
      expect(
        games.map(({ date, startTime, teamA, teamB, status }) => [
          date,
          startTime,
          `${teamA.name} v ${teamB.name}`,
          status,
        ]),
      ).toEqual([
        [start, '18:00', 'Shore Thing v Sandstorm', 'published'],
        [start, '19:00', 'Tide Pool v Driftline', 'published'],
        [last, '18:00', 'Shore Thing v Tide Pool', 'published'],
        [last, '19:00', 'Sandstorm v Driftline', 'published'],
        [next, '18:00', 'Shore Thing v Driftline', 'published'],
        [next, '19:00', 'Sandstorm v Tide Pool', 'published'],
        [later, '18:00', 'Shore Thing v Sunburnt', 'draft'],
      ]);
      const sets = (a: number, b: number) => ({ kind: 'sets', sets: [{ a, b }] });
      expect(
        games.map(({ teamA, teamB, result, reports }) => ({
          reports: reports.map(({ teamId, score }) => [
            [teamA, teamB].find((team) => team.teamId === teamId)?.name,
            score,
          ]),
          won: [teamA, teamB].find((team) => team.teamId === result?.winnerTeamId)?.name,
          score: result?.score,
        })),
      ).toEqual([
        { reports: [['Shore Thing', sets(21, 17)]], won: 'Shore Thing', score: sets(21, 17) },
        { reports: [['Driftline', sets(19, 21)]], won: 'Driftline', score: sets(19, 21) },
        { reports: [] },
        { reports: [['Sandstorm', sets(21, 15)]] },
        { reports: [] },
        { reports: [] },
        { reports: [] },
      ]);
      const captain = await as(t, EMAILS.captain);
      const shore = games[2].teamA.teamId;
      const seen = await captain.query(api.leagueGames.forTeam, { teamId: shore });
      expect(seen.games.map((game) => game.captain?.canReport)).toEqual([true, true, false]);
      const shown = await t.query(api.leagueGames.listPublic, slugs);
      expect(shown.map(({ winner }) => winner)).toEqual([0, 1, ...Array<undefined>(4)]);
      const standings = await t.query(api.leagueStandings.forSeason, slugs);
      expect(standings?.rows.map(({ place, name }) => `${place} ${name}`)).toEqual([
        '1 Shore Thing',
        '2 Driftline',
        '3 Tide Pool',
        '4 Sandstorm',
      ]);
      const season = await t.run((ctx) => ctx.db.get('seasons', view!.seasonId));
      expect(season?.earliestPublishedGameDate).toBe(start);

      const lined = await t.run((ctx) => ctx.db.query('statLines').collect());
      expect(lined).toHaveLength(8);
      expect(new Set(lined.map(({ gameId }) => gameId))).toEqual(new Set([games[0].gameId]));
      expect(lined.map(({ values }) => Object.keys(values).sort().join())).toEqual(
        Array<string>(8).fill('aces,blocks,digs,kills'),
      );
      const statLines = { gameId: games[0].gameId };
      const editable = async (who: typeof captain) =>
        (await who.query(api.statLines.forGame, statLines)).teams.map(({ name, lines, editor }) => [
          name,
          lines.length,
          editor !== undefined,
        ]);
      expect(await editable(captain)).toEqual([
        ['Shore Thing', 4, true],
        ['Sandstorm', 4, false],
      ]);
      for (const email of [EMAILS.organizer, EMAILS.admin]) {
        expect(await editable(await as(t, email))).toEqual([
          ['Shore Thing', 4, true],
          ['Sandstorm', 4, true],
        ]);
      }
      const enteredBy = await t.run(async (ctx) => {
        const byTeam = new Map<string, string | undefined>();
        for (const { teamId, enteredByUserId } of lined) {
          const team = await ctx.db.get('teams', teamId);
          byTeam.set(team!.name, (await ctx.db.get('users', enteredByUserId))?.name);
        }
        return [...byTeam];
      });
      expect(enteredBy).toEqual([
        ['Shore Thing', 'Demo Captain'],
        ['Sandstorm', 'Maya Chen'],
      ]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: sets per game', () => {
  test(
    'organizer@ may choose it on the season with no score and not on the one under way, and admin@ has none in soccer',
    async () => {
      const t = setup();
      await run(t);
      const organizer = await as(t, EMAILS.organizer);
      const fours = { orgSlug: GULF_COAST, leagueSlug: 'sunday-reverse-coed-4s' };
      for (const [seasonSlug, setsPerGameLocked] of [
        ['upcoming-season', false],
        ['current-season', true],
      ] as const) {
        expect(
          await organizer.query(api.seasons.getOrganizerView, { ...fours, seasonSlug }),
          seasonSlug,
        ).toMatchObject({ setsPerGame: 1, setsPerGameLocked });
      }
      const admin = await as(t, EMAILS.admin);
      const soccer = await admin.query(api.seasons.getOrganizerView, {
        orgSlug: GULF_COAST,
        leagueSlug: 'coed-7v7-rec',
        seasonSlug: 'upcoming-season',
      });
      expect(soccer?.teams).toBeDefined();
      expect(soccer).not.toHaveProperty('setsPerGame');
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the next platform bill', () => {
  test(
    'admin@ sees a late addition, a team marked paid offline, the players of a free season and of free tournaments, and the registrants of free camps and a free training program on Gulf Coast’s bill and nothing on Rockport’s, with Pair of Aces confirmed, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const admin = await as(t, EMAILS.admin);
      const season = { leagueSlug: 'thursday-night-coed-2s', seasonSlug: 'upcoming-season' };
      const view = await admin.query(api.seasons.getOrganizerView, {
        orgSlug: GULF_COAST,
        ...season,
      });
      expect(
        view?.teams.map(({ name, confirmed, reasons }) => [
          name,
          confirmed,
          reasons.map(({ text }) => text),
        ]),
      ).toEqual([
        ['Pair of Aces', true, []],
        ['Two Tall', false, ['Needs 1 more player']],
      ]);

      const billOf = async (slug: string) => {
        const organization = await t.run((ctx) =>
          ctx.db
            .query('organizations')
            .withIndex('by_slug', (q) => q.eq('slug', slug))
            .unique(),
        );
        return admin.query(api.billing.nextBill, { organizationId: organization!._id });
      };
      const freeTournament = (name: string, count: number) => ({
        leagueName: 'Gulf Coast Sport & Social',
        seasonName: name,
        tournamentName: name,
        reason: 'free_season',
        count,
        amountCents: count * 200,
      });
      const freeProgram = (name: string, count: number) => ({
        leagueName: 'Gulf Coast Sport & Social',
        seasonName: name,
        programName: name,
        reason: 'free_season',
        count,
        amountCents: count * 200,
      });
      expect(await billOf(GULF_COAST)).toEqual({
        groups: [
          freeProgram('Beach Defense Camp', 1),
          freeTournament('Double Trouble Doubles', 12),
          freeTournament('Fall Pool Play Open', 16),
          freeTournament('Gulf Coast King of the Beach', 4),
          freeTournament('Harvest Pools Classic', 12),
          freeProgram('Junior Beach Volleyball Camp', 2),
          freeTournament('Labor Day Sand Slam', 12),
          {
            leagueName: 'Sunday Reverse Coed 4s',
            seasonName: 'Current season',
            reason: 'free_season',
            count: 18,
            amountCents: 3_600,
          },
          {
            leagueName: 'Sunday Reverse Coed 4s',
            seasonName: 'Upcoming season',
            reason: 'team_only_late_addition',
            count: 1,
            amountCents: 200,
          },
          {
            leagueName: 'Sunday Reverse Coed 4s',
            seasonName: 'Upcoming season',
            reason: 'offline',
            count: 1,
            amountCents: 2_000,
          },
          freeProgram('Thursday Drop-in Clinic', 1),
          {
            leagueName: 'Thursday Night Coed 2s',
            seasonName: 'Upcoming season',
            reason: 'free_season',
            count: 3,
            amountCents: 600,
          },
        ],
        totalCents: 18_400,
        more: false,
      });
      for (const slug of [ROCKPORT, PORT_ARANSAS]) {
        expect(await billOf(slug), slug).toEqual({
          ...{ groups: [], totalCents: 0, more: false },
          firstBillLimit: { capCents: 10_000, owedCents: slug === ROCKPORT ? 1_200 : 0 },
        });
      }
    },
    TIMEOUT,
  );

  test(
    'admin@ sees one platform bill of $12.00 for the month before, paid on Gulf Coast’s page and past due on Rockport’s, also when the seed runs again a month later',
    async () => {
      const t = setup();
      await run(t);
      const admin = await as(t, EMAILS.admin);
      const billsOf = async (slug: string) => {
        const organization = await t.run((ctx) =>
          ctx.db
            .query('organizations')
            .withIndex('by_slug', (q) => q.eq('slug', slug))
            .unique(),
        );
        return admin.query(api.billing.platformBills, { organizationId: organization!._id });
      };
      const paid = {
        platformBillId: expect.any(String) as string,
        period: periodBefore(Date.now()),
        amountCents: 1_200,
        status: 'paid',
        dueAt: null,
        hostedInvoiceUrl: null,
      };
      const gulfCoast = await billsOf(GULF_COAST);
      expect(gulfCoast).toEqual([paid]);
      const pastDue = {
        ...paid,
        status: 'open',
        pastDue: true,
        dueAt: expect.any(Number) as number,
      };
      const rockport = await billsOf(ROCKPORT);
      expect(rockport).toEqual([pastDue]);
      expect(Date.now() - rockport[0].dueAt!).toBeGreaterThan(0);
      const overdue = async (slug: string) =>
        (await admin.query(api.organizations.getAdminContext, { slug }))?.overdueBills;
      expect(await overdue(ROCKPORT)).toEqual({ count: 1, amountCents: 1_200 });
      expect(await overdue(GULF_COAST)).toBeUndefined();

      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 32 * 24 * 60 * 60 * 1000 });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      await t.mutation(internal.seed.insertDemoData, {});
      expect(await billsOf(GULF_COAST)).toEqual(gulfCoast);
      expect(await billsOf(ROCKPORT)).toEqual(rockport);
    },
    TIMEOUT,
  );

  test(
    'admin@ can’t publish Rockport’s draft season, which has all it needs, while the bill is past due',
    async () => {
      const t = setup();
      await run(t);
      const admin = await as(t, EMAILS.admin);
      const { seasonId, platformBillId } = await t.run(async (ctx) => {
        const organization = (await ctx.db
          .query('organizations')
          .withIndex('by_slug', (q) => q.eq('slug', ROCKPORT))
          .unique())!;
        const seasons = await ctx.db.query('seasons').collect();
        const bills = await ctx.db.query('platformBills').collect();
        const isRockports = (row: { organizationId: string }) =>
          row.organizationId === organization._id;
        return {
          seasonId: seasons.find(isRockports)!._id,
          platformBillId: bills.find(isRockports)!._id,
        };
      });
      const publish = () => admin.mutation(api.seasons.publish, { seasonId });

      await expect(publish()).rejects.toMatchObject({ data: { code: 'platform_bill_past_due' } });

      await t.run((ctx) => ctx.db.patch('platformBills', platformBillId, { status: 'paid' }));
      await publish();
      expect((await t.run((ctx) => ctx.db.get('seasons', seasonId)))!.status).toBe('published');
    },
    TIMEOUT,
  );

  test(
    'on staging, admin@ publishes for Gulf Coast, but not for Rockport, whose account is restricted, or Port Aransas, which has none',
    async () => {
      const t = setup();
      await run(t);
      // Staging has these set, so payments are simulated there.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      vi.stubEnv('STRIPE_SECRET_KEY', undefined);
      const admin = await as(t, EMAILS.admin);
      const { draftSeasonOf, portAransasId } = await t.run(async (ctx) => {
        // Rockport's bill would refuse it first.
        for (const { _id } of await ctx.db.query('platformBills').collect()) {
          await ctx.db.patch('platformBills', _id, { status: 'paid' });
        }
        const organizations = await ctx.db.query('organizations').collect();
        const idOf = (slug: string) => organizations.find((row) => row.slug === slug)!._id;
        const drafts = (await ctx.db.query('seasons').collect()).filter(
          ({ status }) => status === 'draft',
        );
        return {
          draftSeasonOf: {
            gulfCoast: drafts.find((row) => row.organizationId === idOf(GULF_COAST))!._id,
            rockport: drafts.find((row) => row.organizationId === idOf(ROCKPORT))!._id,
          },
          portAransasId: idOf(PORT_ARANSAS),
        };
      });
      const publish = (seasonId: Id<'seasons'>) =>
        admin.mutation(api.seasons.publish, { seasonId });
      const refused = (slug: string) => ({
        data: {
          code: 'stripe_not_active',
          paymentsPath: `/app/organizations/${slug}/payments`,
        },
      });

      expect(await publish(draftSeasonOf.gulfCoast)).toBeNull();
      await expect(publish(draftSeasonOf.rockport)).rejects.toMatchObject(refused(ROCKPORT));
      const { locationId } = await admin.mutation(api.locations.create, {
        ...{ organizationId: portAransasId, name: 'Island Courts', address: '1 Beach Rd' },
      });
      const { tournamentId } = await admin.mutation(api.tournaments.create, {
        ...{ organizationId: portAransasId, name: 'Island Open', slug: 'island-open' },
        ...{ sport: 'beachVolleyball', locationIds: [locationId] },
        ...{ gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
        ...{ startDate: '2099-07-04', endDate: '2099-07-05', registrationDeadline: '2099-07-01' },
        maximumTeams: 8,
      });
      await expect(admin.mutation(api.tournaments.publish, { tournamentId })).rejects.toMatchObject(
        refused(PORT_ARANSAS),
      );
    },
    TIMEOUT,
  );

  test(
    'owner@ and admin@ can’t create an organization, and owner@ can’t connect Port Aransas, over Rockport’s bill, and no demo account is at a limit',
    async () => {
      const t = setup();
      await run(t);
      // Staging has these set, so payments are simulated there.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      vi.stubEnv('STRIPE_SECRET_KEY', undefined);
      const admin = await as(t, EMAILS.admin);
      const owner = await as(t, EMAILS.owner);
      const [player, portAransasId] = [
        await as(t, EMAILS.player),
        await t.run(async (ctx) => {
          const organizations = await ctx.db.query('organizations').collect();
          expect(organizations.filter((row) => row.createdByUserId !== undefined)).toEqual([]);
          return organizations.find(({ slug }) => slug === PORT_ARANSAS)!._id;
        }),
      ];
      const owed = (mayPay: boolean) => ({
        data: {
          code: 'platform_bill_past_due',
          organization: { name: 'Rockport Sand Volleyball', slug: ROCKPORT, mayPay },
        },
      });
      const club = { name: 'New Club', slug: 'new-club' };
      await expect(admin.mutation(api.organizations.create, club)).rejects.toMatchObject(
        owed(false),
      );
      await expect(owner.mutation(api.organizations.create, club)).rejects.toMatchObject(
        owed(true),
      );
      await expect(
        owner.action(api.stripeConnect.startOnboarding, { organizationId: portAransasId }),
      ).rejects.toMatchObject(owed(true));
      expect(await player.mutation(api.organizations.create, club)).toEqual({ slug: club.slug });
    },
    TIMEOUT,
  );

  test(
    'a second run does not put back the partner a captain removed, or bill anyone again',
    async () => {
      const t = setup();
      await run(t);
      const billed = () => t.run((ctx) => ctx.db.query('billedFees').collect());
      const before = await billed();
      await t.run(async (ctx) => {
        const partner = (await ctx.db.query('users').collect()).find(
          ({ name }) => name === 'Ivy Lang',
        )!;
        const entry = (await ctx.db.query('rosterEntries').collect()).find(
          ({ userId }) => userId === partner._id,
        )!;
        await removeRosterEntry(ctx, entry, entry.addedByUserId);
      });

      await run(t);

      expect(await billed()).toEqual(before);
      const team = await t.run(async (ctx) =>
        (await ctx.db.query('teams').collect()).find(
          ({ name, seasonId }) => name === 'Pair of Aces' && seasonId !== undefined,
        ),
      );
      expect(team?.rosterCount).toBe(1);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the demo free agents', () => {
  async function demoFreeAgents(t: T) {
    return t.run(async (ctx) => {
      const users = await ctx.db.query('users').collect();
      const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
        model: 'user',
        paginationOpts: { numItems: 200, cursor: null },
      })) as { page: { _id: string; email: string }[] };
      const emailOf = (userId: string) => {
        const authUserId = users.find((user) => user._id === userId)?.authUserId;
        return page.find((authUser) => authUser._id === authUserId)?.email;
      };
      const rows = [];
      for (const row of await ctx.db.query('freeAgents').collect()) {
        const season = await ctx.db.get('seasons', row.seasonId);
        const league = season && (await ctx.db.get('leagues', season.leagueId));
        rows.push([emailOf(row.userId), `${league?.slug}/${season?.slug}`, row.status]);
      }
      return rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    });
  }

  test(
    'three fictional free agents wait in sunday-reverse-coed-4s / upcoming-season, one is placed there, and in coed-7v7-rec / upcoming-season player@ waits unpaid beside a fictional one who has paid, and another has paid in next-season, once',
    async () => {
      const t = setup();
      await run(t);
      const expected = [
        [PAID_FREE_AGENT, 'coed-7v7-rec/upcoming-season', 'waiting'],
        [`lena.ortiz@${DOMAIN}`, 'sunday-reverse-coed-4s/upcoming-season', 'waiting'],
        [PLACED_FREE_AGENT, 'sunday-reverse-coed-4s/upcoming-season', 'placed'],
        [OWED_FREE_AGENT, 'coed-7v7-rec/next-season', 'waiting'],
        [EMAILS.player, 'coed-7v7-rec/upcoming-season', 'waiting'],
        [EMAILS.player, 'coed-7v7-rec/past-season', 'waiting'],
        [`sam.okoye@${DOMAIN}`, 'sunday-reverse-coed-4s/upcoming-season', 'waiting'],
        [`theo.grant@${DOMAIN}`, 'sunday-reverse-coed-4s/upcoming-season', 'waiting'],
      ];
      expect(await demoFreeAgents(t)).toEqual(expected);
      const player = await as(t, EMAILS.player);
      const registration = await player.query(api.seasons.getForRegistration, {
        orgSlug: GULF_COAST,
        leagueSlug: 'coed-7v7-rec',
        seasonSlug: 'upcoming-season',
      });
      expect(registration).toMatchObject({ team: null, freeAgent: { status: 'waiting' } });
      const mine = await player.query(api.freeAgents.listMine, {});
      expect(mine.map((row) => row.seasonName).sort()).toEqual(['Past season', 'Upcoming season']);
      for (const email of [
        ...FICTIONAL_FREE_AGENTS,
        PLACED_FREE_AGENT,
        PAID_FREE_AGENT,
        OWED_FREE_AGENT,
      ]) {
        expect((await signIn(t, email)).status).toBe(401);
      }
      const { rosterEntries } = await appRows(t);
      expect(rosterEntries).toHaveLength(102);

      expect((await run(t)).freeAgents).toBe(0);
      expect(await demoFreeAgents(t)).toEqual(expected);
    },
    TIMEOUT,
  );

  test(
    'admin@ sees player@, who owes $60.00, and one who has paid it and can be placed, once',
    async () => {
      // Staging, where payments are simulated.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const t = setup();
      await run(t);
      const slugs = {
        orgSlug: GULF_COAST,
        leagueSlug: 'coed-7v7-rec',
        seasonSlug: 'upcoming-season',
      };
      const admin = await as(t, EMAILS.admin);
      const waiting = async () =>
        (await admin.query(api.freeAgents.listForOrganizer, slugs))!.rows.map(
          ({ email, payment }) => ({ email, payment }),
        );
      const expected = [
        { email: EMAILS.player, payment: { state: 'due' } },
        { email: PAID_FREE_AGENT, payment: { state: 'paid', refundableCents: 6_000 } },
      ];
      expect(await waiting()).toEqual(expected);
      const player = await as(t, EMAILS.player);
      const mine = await player.query(api.freeAgents.listMine, {});
      expect(
        mine.find(({ seasonName }) => seasonName === 'Upcoming season')?.payment,
      ).toMatchObject({
        state: 'due',
        amountCents: 6_000,
      });

      const paymentsOfFreeAgents = () =>
        t.run(async (ctx) =>
          (await ctx.db.query('payments').collect()).filter(
            ({ freeAgentId }) => freeAgentId !== undefined,
          ),
        );
      const payments = await paymentsOfFreeAgents();
      expect(payments).toMatchObject([
        { status: 'paid', amount: 6_000, checkoutSessionId: 'cs_demo_elle_marsh' },
        { status: 'paid', amount: 6_000, checkoutSessionId: 'cs_demo_owen_blake' },
      ]);

      await run(t);
      expect(await waiting()).toEqual(expected);
      expect(await paymentsOfFreeAgents()).toEqual(payments);

      const { freeAgentId } = (await admin.query(
        api.freeAgents.listForOrganizer,
        slugs,
      ))!.rows.find(({ email }) => email === PAID_FREE_AGENT)!;
      const teamId = await t.run(
        async (ctx) =>
          (await ctx.db.query('teams').collect()).find(({ name }) => name === 'Net Six')!._id,
      );
      await admin.mutation(api.freeAgents.place, { freeAgentId, teamId });
      expect(await waiting()).toEqual([expected[0]]);
    },
    TIMEOUT,
  );

  test(
    'admin@ sees one who is owed $60.00 in a season whose registration has closed, once',
    async () => {
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const t = setup();
      await run(t);
      await run(t);
      const slugs = { orgSlug: GULF_COAST, leagueSlug: 'coed-7v7-rec', seasonSlug: 'next-season' };
      const admin = await as(t, EMAILS.admin);
      expect(await admin.query(api.freeAgents.listForOrganizer, slugs)).toMatchObject({
        rows: [{ email: OWED_FREE_AGENT, payment: { state: 'paid', refundableCents: 6_000 } }],
        unplacedPayments: [],
      });
      const season = await admin.query(api.seasons.getOrganizerView, slugs);
      expect(registrationIsOpen(season!, Date.now())).toBe(false);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: registration payments', () => {
  test(
    'player@ has paid for Week 1 and sees Pay for the Tuesday Serving Clinic, once',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const payments = await t.run(async (ctx) =>
        (await ctx.db.query('payments').collect()).filter(
          ({ campRegistrationId }) => campRegistrationId !== undefined,
        ),
      );
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({
        ...{ status: 'paid', stripeAccountId: 'acct_demo_gulf_coast', base: 15_000, count: 1 },
        ...{ amount: 15_000, owed: 750, carried: 750, shortfall: 0 },
        checkoutSessionId: 'cs_demo_beach_skills',
        paymentIntentId: 'pi_demo_beach_skills',
      });
      expect(payments[0].checkoutCustomerEmail).toBeUndefined();

      // The rest of what makes a deployment staging, where payments are simulated.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const player = await as(t, EMAILS.player);
      const [camps, trainings] = await Promise.all([
        player.query(api.campRegistrations.listMine, {}),
        player.query(api.trainingRegistrations.listMine, {}),
      ]);
      expect(camps.map(({ payment }) => payment)).toMatchObject([
        { state: 'paid', amountCents: 15_000 },
      ]);
      const clinic = trainings.find(
        ({ trainingSlug }) => trainingSlug === 'tuesday-serving-clinic',
      );
      expect(clinic?.payment).toMatchObject({
        ...{ state: 'due', amountCents: 12_000, availability: 'available' },
      });
    },
    TIMEOUT,
  );

  test(
    'guardian@ has paid for Maya R. in the first class of the Tuesday Serving Clinic, once, and is offered the series for what is left',
    async () => {
      const t = setup();
      await run(t);
      await run(t);
      const payments = await t.run(async (ctx) =>
        (await ctx.db.query('payments').collect()).filter(
          ({ trainingRegistrationId }) => trainingRegistrationId !== undefined,
        ),
      );
      expect(payments).toHaveLength(1);
      expect(payments[0]).toMatchObject({
        ...{ status: 'paid', stripeAccountId: 'acct_demo_gulf_coast' },
        ...{ amount: 2_000, count: 1, owed: 200, shortfall: 0 },
        checkoutSessionId: 'cs_demo_serving_class',
        paymentIntentId: 'pi_demo_serving_class',
      });

      // The rest of what makes a deployment staging, where payments are simulated.
      vi.stubEnv('SITE_URL', STAGING_ORIGIN);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const guardian = await as(t, EMAILS.guardian);
      const maya = { kind: 'minor', minorName: 'Maya R.' } as const;
      const clinic = { orgSlug: GULF_COAST, trainingSlug: 'tuesday-serving-clinic' };
      const page = await guardian.query(api.trainingRegistrations.getForRegistration, clinic);
      expect(page).toMatchObject({
        credits: [{ participant: maya, creditCents: 2_000, payment: { amountCents: 10_000 } }],
      });

      await guardian.mutation(api.trainingRegistrations.register, {
        ...{
          trainingId: page!.trainingId,
          participant: await asked(guardian, maya),
          ageConfirmed: true,
        },
      });
      const homeRows = await guardian.query(api.trainingRegistrations.listMine, {});
      expect(
        homeRows.find(({ trainingSlug }) => trainingSlug === clinic.trainingSlug),
      ).toMatchObject({
        kind: 'series',
        payment: { state: 'due', creditCents: 2_000, amountCents: 10_000 },
      });
      expect((await run(t)).trainingRegistrations).toBe(0);
    },
    TIMEOUT,
  );

  test(
    'admin@ sees player@ as paid in Week 1 and as due in each class of the clinic, and player@ has nothing due in the camp',
    async () => {
      const t = setup();
      await run(t);
      const { sessionId, classIds } = await t.run(async (ctx) => {
        const registration = (await ctx.db.query('payments').collect()).find(
          ({ campRegistrationId }) => campRegistrationId !== undefined,
        )!;
        const camp = await ctx.db.get('campRegistrations', registration.campRegistrationId!);
        const clinic = await trainingWithSlug(ctx, 'tuesday-serving-clinic');
        const classes = await ctx.db
          .query('trainingClasses')
          .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', clinic._id))
          .collect();
        return { sessionId: camp!.sessionId, classIds: classes.map(({ _id }) => _id) };
      });
      const admin = await as(t, EMAILS.admin);
      expect(await admin.query(api.campRegistrations.listForSession, { sessionId })).toMatchObject([
        { name: 'Demo Player', payment: { state: 'paid' } },
      ]);
      expect(classIds).toHaveLength(8);
      const seriesRow = { name: 'Demo Player', kind: 'series', payment: { state: 'due' } };
      const classRow = { name: 'Maya R.', kind: 'class', payment: { state: 'paid' } };
      for (const [index, trainingClassId] of classIds.entries()) {
        expect(
          await admin.query(api.trainingRegistrations.listForClass, { trainingClassId }),
        ).toMatchObject(index === 0 ? [seriesRow, classRow] : [seriesRow]);
      }
      const player = await as(t, EMAILS.player);
      expect(
        await player.query(api.campRegistrations.listPaymentDueForCamp, {
          ...{ orgSlug: GULF_COAST, campSlug: 'adult-beach-skills-camp' },
        }),
      ).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: camp registration', () => {
  const ADULT_CAMP = { orgSlug: GULF_COAST, campSlug: 'adult-beach-skills-camp' };
  const JUNIOR_CAMP = { orgSlug: GULF_COAST, campSlug: 'junior-beach-volleyball-camp' };

  test(
    'player@ holds one place in Week 1 of the Adult Beach Skills Camp, guardian@ holds Maya R. in Week 1 of the Junior Beach Volleyball Camp, and maya.chen@ holds the one place of the Beach Defense Camp, each listed for that account only, and a rerun adds none',
    async () => {
      const t = setup();
      expect((await run(t)).campRegistrations).toBe(3);
      const { rows, sessions, users } = await t.run(async (ctx) => ({
        rows: await ctx.db.query('campRegistrations').collect(),
        sessions: await ctx.db.query('campSessions').collect(),
        users: await ctx.db.query('users').collect(),
      }));
      // Sam R., who holds the one place of Week 4, is the fourth.
      expect(rows).toHaveLength(4);

      const week = sessions.find((session) => session.places === 12)!;
      expect(week).toMatchObject({ name: 'Week 1', registeredCount: 1 });
      expect(rows.find((row) => row.sessionId === week._id)).toMatchObject({
        participant: { kind: 'self' },
        participantKey: 'self',
      });
      const player = await as(t, EMAILS.player);
      expect(await player.query(api.campRegistrations.listMineForCamp, ADULT_CAMP)).toEqual([
        week._id,
      ]);
      const captain = await as(t, EMAILS.captain);
      expect(await captain.query(api.campRegistrations.listMineForCamp, ADULT_CAMP)).toEqual([]);
      expect(
        (
          await player.query(api.campRegistrations.getForRegistration, {
            ...ADULT_CAMP,
            sessionId: week._id,
          })
        )?.registered,
      ).toBe(true);

      const junior = sessions.find(
        (session) => session.name === 'Week 1' && session.places === 20,
      )!;
      const guardianRow = rows.find((row) => row.sessionId === junior._id)!;
      expect(junior.registeredCount).toBe(1);
      expect(guardianRow).toMatchObject({
        participant: storedMinor('Maya R.'),
        participantKey: MINOR_KEY,
        userId: users.find((user) => user.name === 'Demo Guardian')!._id,
      });
      expect(typeof guardianRow.ageConfirmedAt).toBe('number');
      const guardian = await as(t, EMAILS.guardian);
      const week4 = sessions.find((session) => session.name === 'Week 4')!;
      expect(await guardian.query(api.campRegistrations.listMyMinorsForCamp, JUNIOR_CAMP)).toEqual([
        { sessionId: junior._id, minorName: 'Maya R.' },
        { sessionId: week4._id, minorName: 'Sam R.' },
      ]);
      expect(await guardian.query(api.campRegistrations.listMineForCamp, JUNIOR_CAMP)).toEqual([]);
      expect(await player.query(api.campRegistrations.listMyMinorsForCamp, JUNIOR_CAMP)).toEqual(
        [],
      );

      const defense = sessions.find(
        (session) => session.places === 1 && session.name === 'Week 1',
      )!;
      expect(defense).toMatchObject({ registeredCount: 1, waitlistCount: 0 });
      expect(rows.find((row) => row.sessionId === defense._id)).toMatchObject({
        participant: { kind: 'self' },
        participantKey: 'self',
        userId: users.find((user) => user.name === 'Maya Chen')!._id,
      });
      const full = (
        await t.query(api.camps.listOpenForOrganization, { organizationSlug: GULF_COAST })
      ).find((card) => card.slug === 'beach-defense-camp');
      expect(full?.placesLeft).toBe(0);

      expect((await run(t)).campRegistrations).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('campRegistrations').collect())).toHaveLength(4);
    },
    TIMEOUT,
  );

  test(
    'Week 4 of the Junior Beach Volleyball Camp has one place held by Sam R., so it reads Full and guardian@ waits there with Maya R. at position 1, and a rerun adds none',
    async () => {
      const t = setup();
      expect((await run(t)).campWaitlistEntries).toBe(1);
      const { week4, entries, users } = await t.run(async (ctx) => ({
        week4: (await ctx.db.query('campSessions').collect()).find(
          (session) => session.name === 'Week 4',
        )!,
        entries: await ctx.db.query('campWaitlistEntries').collect(),
        users: await ctx.db.query('users').collect(),
      }));
      expect(week4).toMatchObject({ places: 1, registeredCount: 1, waitlistCount: 1 });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        sessionId: week4._id,
        status: 'waiting',
        participant: storedMinor('Maya R.'),
        participantKey: MINOR_KEY,
        userId: users.find((user) => user.name === 'Demo Guardian')!._id,
      });
      expect(typeof entries[0]?.ageConfirmedAt).toBe('number');

      const guardian = await as(t, EMAILS.guardian);
      expect(await guardian.query(api.campWaitlist.listMineForCamp, JUNIOR_CAMP)).toEqual([
        { sessionId: week4._id, participant: storedMinor('Maya R.'), position: 1 },
      ]);
      const page = await guardian.query(api.camps.getPublicPage, JUNIOR_CAMP);
      expect(page?.sessions.find((row) => row.sessionId === week4._id)?.placesLeft).toBe(0);
      const player = await as(t, EMAILS.player);
      expect(await player.query(api.campWaitlist.listMineForCamp, JUNIOR_CAMP)).toEqual([]);
      const admin = await as(t, EMAILS.admin);
      expect(
        (await admin.query(api.campWaitlist.listForSession, { sessionId: week4._id })).map(
          ({ name, guardian: holder }) => [name, holder?.name],
        ),
      ).toEqual([['Maya R.', 'Demo Guardian']]);

      expect((await run(t)).campWaitlistEntries).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('campWaitlistEntries').collect())).toHaveLength(1);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: training registration', () => {
  const CLINIC = { orgSlug: GULF_COAST, trainingSlug: 'tuesday-serving-clinic' };

  test(
    'player@ holds a place in every class of the Tuesday Serving Clinic series, which only that account sees, guardian@ holds Maya R. in the first class, and a rerun adds none',
    async () => {
      const t = setup();
      expect((await run(t)).trainingRegistrations).toBe(3);
      const { rows, classes, users } = await t.run(async (ctx) => {
        const training = await trainingWithSlug(ctx, 'tuesday-serving-clinic');
        return {
          rows: (await ctx.db.query('trainingRegistrations').collect()).filter(
            (row) => row.trainingId === training._id,
          ),
          classes: (await ctx.db.query('trainingClasses').collect()).filter(
            (row) => row.trainingId === training._id,
          ),
          users: await ctx.db.query('users').collect(),
        };
      });
      expect(rows).toHaveLength(2);
      const series = rows.find((row) => row.classId === undefined);
      expect(series).toMatchObject({
        participant: { kind: 'self' },
        participantKey: 'self',
        userId: users.find((user) => user.name === 'Demo Player')!._id,
      });
      expect(classes).toHaveLength(8);
      expect(rows.find((row) => row.classId !== undefined)).toMatchObject({
        classId: classes[0]._id,
        participant: storedMinor('Maya R.'),
        userId: users.find((user) => user.name === 'Demo Guardian')!._id,
      });
      expect(classes.map((row) => row.registeredCount)).toEqual([2, ...Array<number>(7).fill(1)]);

      const player = await as(t, EMAILS.player);
      expect(await player.query(api.trainingRegistrations.listMineForTraining, CLINIC)).toEqual({
        self: true,
        minorNames: [],
        paymentDue: true,
        classes: [],
      });
      expect(
        (await player.query(api.trainingRegistrations.getForRegistration, CLINIC))?.registered,
      ).toBe(true);
      const captain = await as(t, EMAILS.captain);
      expect(await captain.query(api.trainingRegistrations.listMineForTraining, CLINIC)).toEqual({
        self: false,
        minorNames: [],
        classes: [],
      });
      const page = await captain.query(api.trainings.getPublicPage, CLINIC);
      expect(page?.classes.map((row) => row.placesLeft)).toEqual([
        10,
        ...Array<number>(7).fill(11),
      ]);

      expect((await run(t)).trainingRegistrations).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('trainingRegistrations').collect())).toHaveLength(3);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: training waitlist', () => {
  const DROP_IN = { orgSlug: GULF_COAST, trainingSlug: 'thursday-drop-in-clinic' };

  test(
    'player@ holds the one place in every class of the Thursday Drop-in Clinic, so each class reads Full, guardian@ waits there with Maya R. for the series at position 1 and with Sam R. for the third class, and a rerun adds none',
    async () => {
      const t = setup();
      expect((await run(t)).trainingWaitlistEntries).toBe(2);
      const { training, classes, entries, registrations, users } = await t.run(async (ctx) => {
        const found = await trainingWithSlug(ctx, 'thursday-drop-in-clinic');
        return {
          training: found,
          classes: (await ctx.db.query('trainingClasses').collect()).filter(
            (row) => row.trainingId === found._id,
          ),
          entries: await ctx.db.query('trainingWaitlistEntries').collect(),
          registrations: (await ctx.db.query('trainingRegistrations').collect()).filter(
            (row) => row.trainingId === found._id,
          ),
          users: await ctx.db.query('users').collect(),
        };
      });
      expect(classes).toHaveLength(4);
      expect(classes.map((row) => [row.places, row.registeredCount])).toEqual(
        Array(4).fill([1, 1]),
      );
      expect(registrations).toHaveLength(1);
      expect(registrations[0]).toMatchObject({
        participant: { kind: 'self' },
        userId: users.find((user) => user.name === 'Demo Player')!._id,
      });
      expect(registrations[0]).not.toHaveProperty('classId');
      expect(entries).toHaveLength(2);
      const guardianId = users.find((user) => user.name === 'Demo Guardian')!._id;
      const seriesEntry = entries.find((row) => row.classId === undefined)!;
      expect(seriesEntry).toMatchObject({
        trainingId: training._id,
        status: 'waiting',
        participant: storedMinor('Maya R.'),
        participantKey: MINOR_KEY,
        userId: guardianId,
      });
      const classEntry = entries.find((row) => row.classId !== undefined)!;
      expect(classEntry).toMatchObject({
        trainingId: training._id,
        classId: classes[2]._id,
        status: 'waiting',
        participant: storedMinor('Sam R.'),
        participantKey: expect.stringMatching(
          new RegExp(`^class:${classes[2]._id}:minor:[^:]+$`),
        ) as string,
        userId: guardianId,
      });
      expect(classEntry.requestedAt).toBeGreaterThanOrEqual(seriesEntry.requestedAt);

      const guardian = await as(t, EMAILS.guardian);
      expect(await guardian.query(api.trainingWaitlist.listMineForTraining, DROP_IN)).toEqual([
        { participant: storedMinor('Maya R.'), position: 1 },
      ]);
      expect(await guardian.query(api.trainingWaitlist.listMineForClasses, DROP_IN)).toEqual([
        {
          classId: classes[2]._id,
          participant: storedMinor('Sam R.'),
          position: 2,
        },
      ]);
      const page = await guardian.query(api.trainings.getPublicPage, DROP_IN);
      expect(page?.classes.map((row) => row.placesLeft)).toEqual(Array(4).fill(0));
      const player = await as(t, EMAILS.player);
      expect(await player.query(api.trainingWaitlist.listMineForTraining, DROP_IN)).toEqual([]);
      expect(
        (await player.query(api.trainingRegistrations.getForRegistration, DROP_IN))?.registered,
      ).toBe(true);
      const admin = await as(t, EMAILS.admin);
      expect(
        (await admin.query(api.trainingWaitlist.listForTraining, { trainingId: training._id })).map(
          ({ name, guardian: holder, canPromote }) => [name, holder?.name, canPromote],
        ),
      ).toEqual([
        ['Maya R.', 'Demo Guardian', false],
        ['Sam R.', 'Demo Guardian', false],
      ]);

      expect((await run(t)).trainingWaitlistEntries).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('trainingWaitlistEntries').collect())).toHaveLength(
        2,
      );
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the class waitlist on a deployment seeded before it', () => {
  test(
    'adds Sam R. to the third class once, beside Maya R., and changes nothing else',
    async () => {
      const t = setup();
      await run(t);
      const classEntries = () =>
        t.run(async (ctx) =>
          (await ctx.db.query('trainingWaitlistEntries').collect()).filter(
            (row) => row.classId !== undefined,
          ),
        );
      const [added] = await classEntries();
      await t.run((ctx) => ctx.db.delete('trainingWaitlistEntries', added._id));
      expect(await classEntries()).toHaveLength(0);
      expect((await run(t)).trainingWaitlistEntries).toBe(1);
      expect(await classEntries()).toHaveLength(1);
      expect((await run(t)).trainingWaitlistEntries).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('trainingWaitlistEntries').collect())).toHaveLength(
        2,
      );
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: a second run', () => {
  test(
    'returns exists for all, duplicates nothing, makes no breach call and no session',
    async () => {
      const t = setup();
      await run(t);
      const before = {
        app: await appRows(t),
        users: await authRows(t, 'user'),
        accounts: await authRows(t, 'account'),
        sessions: await authRows(t, 'session'),
      };
      const calls = pwned.mock.calls.length;
      const second = await run(t);
      expect(second).toEqual({
        organizations: 0,
        locations: 0,
        customLevels: 0,
        leagues: 0,
        seasons: 0,
        tournaments: 0,
        camps: 0,
        campSessions: 0,
        trainings: 0,
        trainingClasses: 0,
        connectedAccounts: 0,
        platformBills: 0,
        logos: 0,
        memberships: 0,
        invites: 0,
        teams: 0,
        teamInvites: 0,
        freeAgents: 0,
        campRegistrations: 0,
        campWaitlistEntries: 0,
        trainingRegistrations: 0,
        trainingWaitlistEntries: 0,
        accounts: ALL('exists'),
      });
      expect({
        app: await appRows(t),
        users: await authRows(t, 'user'),
        accounts: await authRows(t, 'account'),
        sessions: await authRows(t, 'session'),
      }).toEqual(before);
      expect(pwned.mock.calls.length).toBe(calls);
      expect(await t.run((ctx) => ctx.db.query('signInFailures').collect())).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'gives every organization with staff an owner',
    async () => {
      const t = setup();
      await run(t);
      const { memberships } = await appRows(t);
      const staffed = new Set(memberships.map((m) => m.organizationId));
      const owned = memberships.filter((m) => m.role === 'owner').map((m) => m.organizationId);
      expect(staffed.size).toBeGreaterThan(0);
      expect(new Set(owned)).toEqual(staffed);
    },
    TIMEOUT,
  );

  test(
    'puts back a deleted membership and changes no other row',
    async () => {
      const t = setup();
      await run(t);
      const before = await appRows(t);
      const gone = before.memberships.find((m) => m.role === 'admin');
      if (!gone) throw new Error('no admin membership');
      await t.run((ctx) => deleteMembership(ctx, gone));
      const second = await run(t);
      expect(second.memberships).toBe(1);
      expect(second.accounts).toEqual(ALL('exists'));
      const after = await appRows(t);
      expect(after.memberships).toHaveLength(10);
      expect(after.memberships.map((m) => [m.userId, m.organizationId, m.role]).sort()).toEqual(
        before.memberships.map((m) => [m.userId, m.organizationId, m.role]).sort(),
      );
      expect({ ...after, memberships: [] }).toEqual({ ...before, memberships: [] });
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: an address someone else holds', () => {
  test(
    'a different password gives conflict, no membership, and leaves the hash and sessions',
    async () => {
      // Sending off, so the other holder's sign-up makes the session this test keeps an eye on.
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      const t = setup();
      await signUp(t, EMAILS.organizer, OTHER_PASSWORD);
      const hashes = async () =>
        (await authRows(t, 'account')).map((a) => [a['userId'], a['password']]);
      const hashBefore = await hashes();
      const sessionsBefore = await authRows(t, 'session');
      expect(sessionsBefore).toHaveLength(1);

      const result = await run(t);
      expect(result.accounts).toEqual({
        owner: 'created',
        admin: 'created',
        organizer: 'conflict',
        coach: 'created',
        player: 'created',
        captain: 'created',
        guardian: 'created',
      });
      expect(await membershipsOf(t, EMAILS.organizer)).toEqual([]);
      expect(await membershipsOf(t, EMAILS.admin)).toHaveLength(4);
      expect(await hashes()).toEqual(expect.arrayContaining(hashBefore));
      expect(await authRows(t, 'session')).toEqual(expect.arrayContaining(sessionsBefore));
      expect((await signIn(t, EMAILS.organizer, OTHER_PASSWORD)).status).toBe(200);
      expect((await signIn(t, EMAILS.organizer, PASSWORD)).status).toBe(401);
      expect(result.memberships).toBe(9);
    },
    TIMEOUT,
  );

  test(
    'a user with no credential row gives conflict, writes nothing to it, and does not throw',
    async () => {
      const t = setup();
      const now = Date.now();
      await t.run((ctx) =>
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: 'user',
            data: {
              name: 'Half Made',
              email: EMAILS.player,
              emailVerified: false,
              createdAt: now,
              updatedAt: now,
            },
          },
        }),
      );
      const result = await run(t);
      expect(result.accounts).toEqual({
        owner: 'created',
        admin: 'created',
        organizer: 'created',
        coach: 'created',
        player: 'conflict',
        captain: 'created',
        guardian: 'created',
      });
      const players = (await authRows(t, 'user')).filter((u) => u['email'] === EMAILS.player);
      expect(players).toHaveLength(1);
      expect((await authRows(t, 'account')).map((a) => a['userId'])).not.toContain(
        players[0]?.['_id'],
      );
      // With sending on, a sign-up makes no session.
      expect(await authRows(t, 'session')).toEqual([]);
      expect(await membershipsOf(t, EMAILS.player)).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the password', () => {
  test.each([
    ['unset', undefined],
    ['empty', ''],
  ])(
    'when it is %s, every code is skipped:unset, no account exists, and the data and invite are seeded',
    async (_name, value) => {
      vi.stubEnv('DEMO_ACCOUNT_PASSWORD', value);
      const t = setup();
      const result = await run(t);
      expect(result).toEqual({
        ...DATA,
        logos: 7,
        memberships: 0,
        invites: 2,
        teams: 0,
        teamInvites: 0,
        freeAgents: 0,
        campRegistrations: 0,
        campWaitlistEntries: 0,
        trainingRegistrations: 0,
        trainingWaitlistEntries: 0,
        accounts: ALL('skipped:unset'),
      });
      expect(await authRows(t, 'user')).toEqual([]);
      expect(await authRows(t, 'account')).toEqual([]);
      expect((await appRows(t)).memberships).toEqual([]);
      expect(pwned).not.toHaveBeenCalled();
    },
    TIMEOUT,
  );

  test(
    'unset after set: the accounts keep the last password and nothing changes',
    async () => {
      const t = setup();
      await run(t);
      const before = {
        app: await appRows(t),
        accounts: await authRows(t, 'account'),
        sessions: await authRows(t, 'session'),
      };
      vi.stubEnv('DEMO_ACCOUNT_PASSWORD', undefined);
      const result = await run(t);
      expect(result.accounts).toEqual(ALL('skipped:unset'));
      expect({
        app: await appRows(t),
        accounts: await authRows(t, 'account'),
        sessions: await authRows(t, 'session'),
      }).toEqual(before);
      expect((await signIn(t, EMAILS.admin)).status).toBe(200);
    },
    TIMEOUT,
  );

  const breached = async () => {
    const hash = await sha1Hex(PASSWORD);
    pwned.mockImplementation(() => Promise.resolve(pwnedRangeResponse(hash.slice(5))));
  };

  test.each([
    [
      '14 characters',
      'rejected:too_short',
      () => vi.stubEnv('DEMO_ACCOUNT_PASSWORD', 'a'.repeat(14)),
    ],
    [
      '129 characters',
      'rejected:too_long',
      () => vi.stubEnv('DEMO_ACCOUNT_PASSWORD', 'a'.repeat(129)),
    ],
    ['a breached value', 'rejected:breached', breached],
    [
      'an unreachable breach check',
      'rejected:check_unavailable',
      () => pwned.mockImplementation(() => Promise.reject(new TypeError('fetch failed'))),
    ],
    [
      'a failing breach check',
      'rejected:check_unavailable',
      () => pwned.mockImplementation(() => Promise.resolve(new Response('', { status: 503 }))),
    ],
  ])(
    'with %s, every code is %s, no account is created, the run does not throw, and the data is seeded',
    async (_name, code, arrange) => {
      await arrange();
      const t = setup();
      const result = await run(t);
      expect(result.accounts).toEqual(ALL(code));
      expect(result).toMatchObject({
        ...DATA,
        memberships: 0,
        invites: 2,
        teams: 0,
        teamInvites: 0,
        freeAgents: 0,
        campRegistrations: 0,
        campWaitlistEntries: 0,
        trainingRegistrations: 0,
        trainingWaitlistEntries: 0,
      });
      expect(await authRows(t, 'user')).toEqual([]);
      expect(await authRows(t, 'account')).toEqual([]);
      expect((await appRows(t)).memberships).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'an unexpected error fails the run without the password in its message',
    async () => {
      // With no auth secret every sign-up is refused with AUTH_NOT_CONFIGURED: not a code the seed maps.
      vi.stubEnv('BETTER_AUTH_SECRET', '');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const t = setup();
      const failure = await run(t).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect(String(failure)).not.toContain(PASSWORD);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the production guard', () => {
  const calls: [string, (t: T) => Promise<unknown>][] = [
    ['seed:demo', (t) => t.action(internal.seed.demo, {})],
    ['insertDemoData', (t) => t.mutation(internal.seed.insertDemoData, {})],
    ['insertDemoInvite', (t) => t.mutation(internal.seed.insertDemoInvite, { tokenHash: 'x' })],
    [
      'insertDemoCoachInvite',
      (t) => t.mutation(internal.seed.insertDemoCoachInvite, { tokenHash: 'x' }),
    ],
    [
      'grantDemoMemberships',
      (t) =>
        t.mutation(internal.seed.grantDemoMemberships, { authUserId: 'someone', account: 'admin' }),
    ],
    ['findDemoCredential', (t) => t.query(internal.seed.findDemoCredential, { account: 'admin' })],
    [
      'findFictionalDemoUser',
      (t) => t.query(internal.seed.findFictionalDemoUser, { email: FICTIONAL_CAPTAINS[0] }),
    ],
    ['insertDemoFreeAgents', (t) => t.mutation(internal.seed.insertDemoFreeAgents, { people: [] })],
    ['insertDemoTeams', (t) => t.mutation(internal.seed.insertDemoTeams, { captains: [] })],
    [
      'insertDemoTeamPlayer',
      (t) => t.mutation(internal.seed.insertDemoTeamPlayer, { authUserId: 'someone' }),
    ],
    [
      'insertDemoTournamentInvites',
      (t) => t.mutation(internal.seed.insertDemoTournamentInvites, { people: [] }),
    ],
    [
      'insertDemoTournamentPayment',
      (t) => t.mutation(internal.seed.insertDemoTournamentPayment, { people: [] }),
    ],
  ];

  test.each(calls)(
    '%s throws before writing anything when PREVIEW_ORIGIN_PATTERN is unset or another string',
    async (_name, call) => {
      for (const value of [undefined, '^https://example\\.com$']) {
        vi.stubEnv('PREVIEW_ORIGIN_PATTERN', value);
        const t = setup();
        await expect(call(t)).rejects.toThrow(/PREVIEW_ORIGIN_PATTERN/);
        const rows = await appRows(t);
        expect(Object.values(rows).flat()).toEqual([]);
        expect(await authRows(t, 'user')).toEqual([]);
      }
    },
  );
});

describe('seed:demo accounts: two runs at once', () => {
  test(
    'neither throws, and the final rows are one per address and one membership and invite each',
    async () => {
      const t = setup();
      const logos = await seedDataWithLogos(t);
      expect(await authRows(t, 'user')).toEqual([]);
      const results = await Promise.all([run(t), run(t)]);
      for (const result of results) {
        expect(result.logos).toBe(0);
        for (const code of Object.values(result.accounts)) {
          expect(['created', 'exists', 'conflict']).toContain(code);
        }
      }
      expect(await logoFiles(t)).toEqual({ files: logos, logos });
      const users = await authRows(t, 'user');
      const accounts = await authRows(t, 'account');
      for (const email of Object.values(EMAILS)) {
        const user = users.filter((u) => u['email'] === email);
        expect(user).toHaveLength(1);
        expect(accounts.filter((a) => a['userId'] === user[0]?.['_id'])).toHaveLength(1);
      }
      // A run that lost the race may have left an account without a role; the next run settles it.
      const third = await run(t);
      expect(third.accounts).toEqual(ALL('exists'));
      const rows = await appRows(t);
      expect(rows.users).toHaveLength(USERS);
      expect(rows.memberships).toHaveLength(10);
      expect(rows.invites).toHaveLength(2);
      expect(await membershipsOf(t, EMAILS.admin)).toHaveLength(4);
      expect(await membershipsOf(t, EMAILS.organizer)).toHaveLength(1);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the password never leaks', () => {
  const SENTINEL = 'sentinel-passphrase-7Q9x-do-not-log';

  test(
    'no return value, thrown error, console output, or credential query result holds it',
    async () => {
      vi.stubEnv('DEMO_ACCOUNT_PASSWORD', SENTINEL);
      const logged: string[] = [];
      for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          logged.push(
            args
              .map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a)))
              .join(' '),
          );
        });
      }
      const outputs: string[] = [];
      const attempt = async (t: T) => {
        try {
          outputs.push(JSON.stringify(await run(t)));
        } catch (error) {
          outputs.push(
            error instanceof Error
              ? `${error.name} ${error.message} ${error.stack}`
              : String(error),
          );
        }
      };

      const seedTwice = async () => {
        const t = setup();
        await attempt(t);
        await attempt(t);
        return t;
      };
      const readStoredHash = async (t: T) =>
        outputs.push(
          JSON.stringify(await t.query(internal.seed.findDemoCredential, { account: 'admin' })),
        );
      const seedOverTakenAddress = async () => {
        const t = setup();
        await signUp(t, EMAILS.player, OTHER_PASSWORD);
        await attempt(t);
      };
      const seedWithBreachedPassword = async () => {
        const hash = await sha1Hex(SENTINEL);
        pwned.mockImplementation(() => Promise.resolve(pwnedRangeResponse(hash.slice(5))));
        await attempt(setup());
      };
      const seedWithUnreachableBreachCheck = async () => {
        pwned.mockImplementation(() => Promise.reject(new Error(`failed for ${SENTINEL}`)));
        await attempt(setup());
      };
      const seedWithShortPassword = async () => {
        vi.stubEnv('DEMO_ACCOUNT_PASSWORD', SENTINEL.slice(0, 10));
        await attempt(setup());
        vi.stubEnv('DEMO_ACCOUNT_PASSWORD', SENTINEL);
      };
      const seedWithoutPassword = async () => {
        vi.stubEnv('DEMO_ACCOUNT_PASSWORD', undefined);
        await attempt(setup());
        vi.stubEnv('DEMO_ACCOUNT_PASSWORD', SENTINEL);
      };
      const seedWithoutAuthSecret = async () => {
        vi.stubEnv('BETTER_AUTH_SECRET', '');
        await attempt(setup());
      };

      await readStoredHash(await seedTwice());
      await seedOverTakenAddress();
      await seedWithBreachedPassword();
      await seedWithUnreachableBreachCheck();
      await seedWithShortPassword();
      await seedWithoutPassword();
      await seedWithoutAuthSecret();

      expect(outputs.length).toBeGreaterThan(8);
      for (const text of [...outputs, ...logged]) {
        expect(text).not.toContain(SENTINEL);
        expect(text).not.toContain(SENTINEL.slice(0, 10));
      }
    },
    TIMEOUT,
  );

  test('the password is read once, through env, and is no argument to another function', () => {
    const code = seedSource
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(code.match(/DEMO_ACCOUNT_PASSWORD/g)).toHaveLength(1);
    expect(code).toContain('env.DEMO_ACCOUNT_PASSWORD');
    expect(code).not.toContain('process.env');

    const starts = [...code.matchAll(/ctx\.run(?:Mutation|Query|Action)\(/g)];
    expect(starts.length).toBeGreaterThan(3);
    for (const start of starts) {
      let depth = 0;
      let end = start.index;
      for (let i = start.index + start[0].length - 1; i < code.length; i++) {
        if (code[i] === '(') depth++;
        if (code[i] === ')') depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
      expect(code.slice(start.index, end + 1).toLowerCase()).not.toContain('password');
    }
  });
});

describe('seed:demo accounts: the seeded invite', () => {
  test(
    'cannot be accepted, even by the invited address, with the stored hash or a guessed token',
    async () => {
      const t = setup();
      await run(t);
      const { invites: seeded } = await appRows(t);
      await signUp(t, INVITED, OTHER_PASSWORD);
      const invited = await as(t, INVITED);
      const memberships = (await appRows(t)).memberships.length;

      const guesses = [
        ...seeded.map(({ tokenHash }) => tokenHash),
        '',
        'x'.repeat(43),
        INVITED,
        GULF_COAST,
        'coed-7v7-rec',
        'A'.repeat(43),
        'x'.repeat(129),
      ];
      for (const token of guesses) {
        expect(await t.query(api.invites.getByToken, { token })).toEqual({ status: 'invalid' });
        const failure = await invited.mutation(api.invites.accept, { token }).then(
          () => null,
          (error: unknown) => error,
        );
        expect(failure, `token ${token.slice(0, 12)}`).not.toBeNull();
      }
      const after = await appRows(t);
      expect(after.invites).toEqual(seeded);
      expect(after.memberships).toHaveLength(memberships);
      expect(await membershipsOf(t, INVITED)).toEqual([]);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: three runs at once', () => {
  test(
    'none throws, and the rows end one per address, membership, and invite',
    async () => {
      const t = setup();
      const logos = await seedDataWithLogos(t);
      expect(await authRows(t, 'user')).toEqual([]);
      const results = await Promise.all([run(t), run(t), run(t)]);
      for (const result of results) {
        expect(result.logos).toBe(0);
        for (const code of Object.values(result.accounts)) {
          expect(['created', 'exists', 'conflict']).toContain(code);
        }
      }
      expect(await logoFiles(t)).toEqual({ files: logos, logos });
      const users = await authRows(t, 'user');
      const accounts = await authRows(t, 'account');
      for (const email of Object.values(EMAILS)) {
        const user = users.filter((u) => u['email'] === email);
        expect(user).toHaveLength(1);
        expect(accounts.filter((a) => a['userId'] === user[0]?.['_id'])).toHaveLength(1);
      }
      expect((await run(t)).accounts).toEqual(ALL('exists'));
      const rows = await appRows(t);
      expect(rows.users).toHaveLength(USERS);
      expect(rows.memberships).toHaveLength(10);
      expect(rows.invites).toHaveLength(2);
    },
    TIMEOUT,
  );
});

describe('seed:demo accounts: the password hash cost', () => {
  test(
    'every hash the seed makes goes through the cheap scrypt wrapper',
    async () => {
      const t = setup();
      const before = scryptCalls.count;
      await run(t);
      expect(scryptCalls.count).toBeGreaterThan(before);
    },
    TIMEOUT,
  );
});
