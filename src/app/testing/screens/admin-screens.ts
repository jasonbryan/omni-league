import type { NamedScreen } from './screen';
import { AS_COACH, CAMP, CAMP_URL, SESSIONS } from '../../organizations/admin/testing/camp-harness';
import {
  ALL_PROGRAM_TYPES,
  COASTAL,
  COASTAL_LOCATIONS,
} from '../../organizations/admin/testing/admin-harness';
import {
  CLASSES,
  SCHEDULED_AS_COACH,
  SCHEDULED_TRAINING,
  TRAINING,
  TRAINING_URL,
} from '../../organizations/admin/testing/training-harness';
import { COED, LEAGUE_URL, SEASONS } from '../../organizations/league/testing/league-harness';

const TODAY = '2027-01-02';
const BASE = `/app/organizations/${COASTAL.slug}`;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse(`${TODAY}T18:00:00Z`);

const [PELICAN, REDFISH] = COASTAL_LOCATIONS.map(({ locationId, name }) => ({ locationId, name }));

const LEAGUES = [
  { name: 'Coed 7v7 Rec', sport: 'soccer', sportName: 'Soccer', location: REDFISH },
  {
    name: 'Sunday Reverse Coed 4s',
    sport: 'beachVolleyball',
    sportName: 'Beach volleyball',
    location: PELICAN,
  },
].map(({ name, sport, sportName, location }, i) => ({
  leagueId: `lg_${i}`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  sport,
  sportName,
  status: i === 0 ? 'published' : 'draft',
  locations: [location],
  locationNames: [location.name],
  seasonDates: [],
}));

const PROGRAM_PLACE = { sport: 'beachVolleyball', locations: [PELICAN] };

const TOURNAMENT_ROW = {
  ...PROGRAM_PLACE,
  tournamentId: 'tn_winter',
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  startDate: '2027-01-16',
  endDate: '2027-01-17',
  status: 'draft',
};

const CAMP_ROW = {
  ...PROGRAM_PLACE,
  campId: 'cp_junior',
  programId: 'pg_junior',
  name: 'Junior Beach Volleyball Camp',
  slug: 'junior-beach-volleyball-camp',
  minimumAge: 9,
  maximumAge: 14,
  status: 'draft',
  sessionCount: 1,
};

const TRAINING_ROW = {
  ...PROGRAM_PLACE,
  trainingId: 'tr_serving',
  programId: 'pg_serving',
  name: 'Tuesday Serving Clinic',
  slug: 'tuesday-serving-clinic',
  coachNames: ['Dana Ruiz'],
  status: 'draft',
};

const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

const NONE = { total: 0, capped: false };

const ADMIN = {
  'users:me': { name: 'Maya Okafor', email: 'maya.okafor@example.com', emailVerified: true },
  'programs:publishableTypes': ALL_PROGRAM_TYPES,
  'organizations:getAdminContext': COASTAL,
  'organizations:listMine': [{ ...COASTAL, leagues: [] }],
  'leagues:publishedCount': 1,
  'leagues:draftCount': 1,
  'locations:listForAdmin': COASTAL_LOCATIONS,
  'memberships:staffCount': 2,
};

const COACHES = {
  'programCoaches:listForManagement': [
    {
      programCoachId: 'pc_dana',
      name: 'Dana Ruiz',
      access: { email: 'dana.ruiz@example.com', keeps: 'nothing' },
    },
    { programCoachId: 'pc_marcus', name: 'Marcus Webb' },
    {
      programCoachId: 'pc_priya',
      name: 'Priya Nair',
      invite: { email: 'priya.nair@example.com', expiresAt: NOW + 12 * DAY, keeps: 'other' },
    },
    {
      programCoachId: 'pc_theo',
      name: 'Theo Blanchard',
      invite: { email: 'theo.blanchard@example.com', expiresAt: NOW - DAY, keeps: 'nothing' },
    },
  ],
};

const OVERVIEW = {
  ...ADMIN,
  'organizations:getAttention': {
    draftSeasons: { items: [], ...NONE },
    leaguesWithoutSeason: {
      items: [{ leagueId: 'lg_0', name: 'Coed 7v7 Rec', slug: 'coed-7v7-rec' }],
      total: 1,
      capped: false,
    },
    pendingInvites: { soonest: [], ...NONE },
    disputedPayments: { total: 2, capped: false },
  },
  'seasons:listOpenForOrganization': [
    {
      name: 'Spring 2027',
      slug: 'spring-2027',
      startDate: '2027-03-01',
      endDate: '2027-05-30',
      registrationDeadline: '2027-02-15',
      minimumRosterSize: 4,
      isFull: false,
      league: {
        name: 'Coed 7v7 Rec',
        slug: 'coed-7v7-rec',
        sportName: 'Soccer',
        locationNames: [],
      },
    },
  ],
};

const TOURNAMENT = {
  tournamentId: 'tn_winter',
  programId: 'pg_winter',
  organizationId: COASTAL.organizationId,
  role: 'owner',
  status: 'draft',
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 2v2 · Open',
  locations: [{ name: 'Pelican Shoals Sand Courts', address: '2150 Pelican Shoals Dr' }],
  startDate: '2027-01-16',
  endDate: '2027-01-17',
  registrationDeadline: '2027-01-09',
  minimumRosterSize: 2,
  maximumTeams: 16,
  sport: 'beachVolleyball',
  teamCount: 3,
  setsPerGame: 1,
  bracketCreated: true,
  teamPriceCents: 8000,
  pricesLocked: true,
  pricesAvailable: true,
  priceLimits: { floorCents: 200 },
};

const TEAMS = (
  [
    ['Alpha', 'paid', []],
    ['Bravo', 'processing', [{ kind: 'team_price_processing', text: 'Team price processing' }]],
    ['Charlie', 'due', [{ kind: 'team_price_due', text: 'Team price due' }]],
  ] as const
).map(([name, teamPrice, reasons]) => ({
  teamId: `tm_${name}`,
  name,
  teamPrice,
  confirmed: reasons.length === 0,
  reasons,
  captainName: `Captain of ${name}`,
  rosterCount: 2,
  pendingInviteCount: 0,
}));
const placed = ({ teamId, name }: { teamId: string; name: string }) => ({ teamId, name });
const seasonGame = (
  gameId: string,
  date: string,
  status: string,
  confirmed: boolean,
  scores: object = {},
) => ({
  gameId,
  date,
  startTime: '18:00',
  teamA: { ...placed(TEAMS[0]), confirmed: true },
  teamB: { ...placed(TEAMS[1]), confirmed },
  locationId: COED.locations[0].locationId,
  locationName: COED.locations[0].name,
  status,
  result: null,
  reports: [],
  ...scores,
});
const scoreOf = (a: number, b: number) => ({ kind: 'sets', sets: [{ a, b }] });
const NOT_PLAYED = { winnerTeamId: null, result: null, locked: false, reports: [] };

const TOURNAMENT_ANSWERS = {
  ...ADMIN,
  'tournaments:getForManagement': TOURNAMENT,
  'waitlist:listForTournament': {
    rows: [
      {
        waitlistEntryId: 'wl_0',
        teamName: 'Late Lobsters',
        captainName: 'Lee Park',
        captainEmail: 'lee.park@example.com',
        requestedAt: NOW - DAY,
      },
    ],
    waitlistCount: 1,
  },
  'teams:listForTournamentOrganizer': { rows: TEAMS, teamCount: TEAMS.length },
  'payments:offlineQuote': {
    name: 'Charlie',
    priceCents: 8000,
    feeCents: 400,
    refusal: null,
    viewer: { viewsPayments: true, mayConnect: true, mayPay: true },
  },
  'tournamentGames:getSetup': {
    seeds: TEAMS.map(({ teamId, name, rosterCount }) => ({ teamId, name, rosterCount })),
    unconfirmedCount: 0,
    bracket: {
      hasResult: false,
      winner: null,
      rounds: [
        {
          round: 1,
          name: 'Semifinals',
          games: [
            {
              ...NOT_PLAYED,
              gameId: 'g_1',
              slot: 1,
              teams: [placed(TEAMS[0]), null],
              winnerTeamId: TEAMS[0].teamId,
            },
            { ...NOT_PLAYED, gameId: 'g_2', slot: 2, teams: [placed(TEAMS[1]), placed(TEAMS[2])] },
          ],
        },
        {
          round: 2,
          name: 'Final',
          games: [{ ...NOT_PLAYED, gameId: 'g_3', slot: 1, teams: [placed(TEAMS[0]), null] }],
        },
      ],
    },
  },
};

const GUARDIAN = { name: 'Demo Guardian', email: 'guardian@example.test' };
const REGISTRANTS = [
  { registrationId: 're_maya', name: 'Maya R.', guardian: GUARDIAN, registeredAt: NOW - DAY },
  { registrationId: 're_pat', name: 'Pat Player', registeredAt: NOW - DAY },
];
const [MAYA_DUE, PAT_MARKED] = [
  { ...REGISTRANTS[0], payment: { state: 'due' } },
  { ...REGISTRANTS[1], payment: { state: 'paid', paidOffline: true } },
];
/** A coach reads names alone: no address, no payment, and of the coaches no access. */
const REGISTRANTS_FOR_A_COACH = REGISTRANTS.map((row) => ({
  ...row,
  guardian: { name: 'Rosa Reyes' },
}));
const LEE_WAITING = {
  ...{ name: 'Lee Park', guardian: { name: 'Jin Park' } },
  requestedAt: NOW - DAY,
};
const COACH = {
  ...ADMIN,
  'programCoaches:listForManagement': [
    { programCoachId: 'pc_dana', name: 'Dana Ruiz' },
    { programCoachId: 'pc_marcus', name: 'Marcus Webb' },
  ],
  'organizations:listMine': [
    {
      ...{ ...COASTAL, role: 'assigned', leagues: [] },
      camps: [{ name: CAMP_ROW.name, slug: CAMP_ROW.slug, coached: true }],
      trainings: [{ name: TRAINING_ROW.name, slug: TRAINING_ROW.slug, coached: true }],
    },
  ],
};
const offlineQuoteOf = (name: string, priceCents: number, feeCents: number) => ({
  'payments:offlineQuote': {
    ...{ name, priceCents, feeCents },
    refusal: null,
    viewer: { viewsPayments: true, mayConnect: true, mayPay: true },
  },
});

const PLAYED_TOURNAMENT = {
  ...TOURNAMENT,
  status: 'published',
  startDate: '2026-12-12',
  endDate: '2026-12-13',
  registrationDeadline: '2026-12-05',
};
const SETUP = TOURNAMENT_ANSWERS['tournamentGames:getSetup'];
const POOL_SIZE = 3;
const POOL_TEAMS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'].map((name, i) => ({
  teamId: `tm_${name}`,
  name,
  rosterCount: 2,
  seed: i + 1,
}));
const NOT_CONFIRMED_TEAM = {
  ...{ teamId: 'tm_Golf', name: 'Golf', rosterCount: 1 },
  ...{ seed: 0, notConfirmed: true },
};
const POOLS = [
  { pool: 'A', teams: POOL_TEAMS.slice(0, POOL_SIZE) },
  { pool: 'B', teams: POOL_TEAMS.slice(POOL_SIZE) },
];

const POOLS_ANSWERS = {
  ...TOURNAMENT_ANSWERS,
  'tournaments:getForManagement': {
    ...PLAYED_TOURNAMENT,
    structure: 'pools',
    poolGamesCreated: true,
  },
  'tournamentGames:getPools': {
    confirmedCount: POOL_TEAMS.length,
    unconfirmedCount: 0,
    pools: POOLS.map(({ pool, teams }) => ({
      pool,
      teams,
      games: [
        {
          ...NOT_PLAYED,
          gameId: `pg_${pool}`,
          round: 1,
          slot: 1,
          teams: teams.slice(0, 2).map(placed),
        },
      ],
    })),
    seeds: POOL_TEAMS,
    unassigned: [],
    gamesCreated: true,
    gamesCurrent: true,
    hasResult: false,
  },
  'tournamentGames:getPoolBracket': {
    poolCount: POOLS.length,
    smallestPool: POOL_SIZE,
    gamesCreated: true,
    gamesWithoutResult: 0,
    ranked: POOLS.flatMap(({ pool, teams }) =>
      teams.map((team, i) => ({ ...placed(team), pool, place: i + 1, tie: null })),
    ),
    bracketSeeds: POOL_TEAMS.map(({ teamId }) => teamId),
    bracket: SETUP.bracket,
  },
};

const PRICE_LIMITS = {
  floorCents: 200,
  minimumTeamPriceCents: 850,
  minimumPlayerPriceCents: 250,
};

const LEAGUE_ANSWERS = {
  ...ADMIN,
  'leagues:getOrganizerContext': COED,
  'seasons:listForOrganizer': SEASONS,
  'seasons:getPricing': { available: true, limits: PRICE_LIMITS, teamPriceCents: 40000 },
  'customLevels:listForSport': [],
};

const PAYMENTS = {
  ...ADMIN,
  'payments:configured': { configured: true, simulated: false },
  'stripeConnect:status': {
    connected: true,
    status: 'restricted',
    requirementsAreDue: true,
    checking: false,
    checkFailed: true,
  },
  'payments:openDisputes': {
    disputes: [
      {
        paymentId: 'pay_team',
        name: 'Net Results',
        details: ['Coed 4s', 'Winter 2027', 'Team price'],
        amountCents: 24_000,
        needsResponse: true,
        respondBy: Date.parse('2099-01-11T18:00:00Z'),
      },
      {
        paymentId: 'pay_camp',
        name: 'Junior Beach Volleyball Camp',
        details: ['Registration: Maya T.'],
        amountCents: 9_500,
        needsResponse: false,
      },
    ],
    capped: false,
  },
  'billing:nextBill': {
    groups: [
      {
        leagueName: 'Coed 7v7 Rec',
        seasonName: 'Spring 2027',
        reason: 'free_season',
        count: 3,
        amountCents: 600,
      },
    ],
    totalCents: 600,
    more: false,
    firstBillLimit: { capCents: 10_000, owedCents: 3_450 },
  },
  'billing:platformBills': [
    {
      period: '2026-12',
      amountCents: 2_850,
      status: 'open',
      dueAt: Date.parse('2027-01-15T18:00:00Z'),
      hostedInvoiceUrl: 'https://invoice.example.test/in_december',
    },
    {
      period: '2026-11',
      amountCents: 1_200,
      status: 'void',
      dueAt: null,
      hostedInvoiceUrl: null,
    },
  ],
};

const STAFF = {
  ...ADMIN,
  'invites:pendingCount': 1,
  'invites:listPending': [
    {
      inviteId: 'inv_dana',
      email: 'dana.whitlock@example.com',
      role: 'assigned',
      leagueNames: ['Coed 7v7 Rec'],
      expiresAt: NOW + 12 * DAY,
    },
    {
      inviteId: 'inv_priya',
      email: 'priya.nair@example.com',
      role: 'assigned',
      leagueNames: [],
      coaches: [
        { type: 'camp', name: CAMP_ROW.name, slug: CAMP_ROW.slug },
        { type: 'training', name: TRAINING_ROW.name, slug: TRAINING_ROW.slug },
      ],
      expiresAt: NOW + 12 * DAY,
    },
  ],
  'memberships:listForOrganization': [
    {
      membershipId: 'mem_2',
      name: 'Maya Okafor',
      email: 'maya.okafor@example.com',
      role: 'owner',
      leagueNames: [],
      isYou: true,
    },
    {
      membershipId: 'mem_4',
      name: 'Luis Herrera',
      email: 'luis.herrera@example.com',
      role: 'admin',
      leagueNames: [],
      isYou: false,
    },
    {
      membershipId: 'mem_3',
      name: 'Priya Natarajan',
      email: 'priya.natarajan@example.com',
      role: 'assigned',
      leagueNames: ['Sunday Reverse Coed 4s'],
      leagueIds: ['lg_1'],
      coaches: [{ type: 'camp', name: CAMP_ROW.name, slug: CAMP_ROW.slug }],
      isYou: false,
    },
  ],
  'leagues:listForAdmin': LEAGUES,
  'tournaments:listForOrganization': [TOURNAMENT_ROW],
  'camps:listForOrganization': [CAMP_ROW],
  'trainings:listForOrganization': [TRAINING_ROW],
};

const AS_ADMIN = { 'organizations:getAdminContext': { ...COASTAL, role: 'admin' } };
const BILLS_AS_ADMIN = {
  'billing:platformBills': PAYMENTS['billing:platformBills'].map((bill) => ({
    ...bill,
    hostedInvoiceUrl: null,
  })),
};

const admin = (
  name: string,
  url: string,
  stops: NamedScreen['stops'],
  answers: Record<string, unknown>,
): NamedScreen => ({
  name,
  url,
  today: TODAY,
  signedIn: true,
  answers,
  stops,
});

export const ADMIN_SCREENS: NamedScreen[] = [
  admin('the admin overview', BASE, { phone: 7, desktop: 7 }, OVERVIEW),
  admin('the admin locations tab', `${BASE}/locations`, { phone: 4, desktop: 4 }, ADMIN),
  admin(
    'the admin details tab',
    `${BASE}/details`,
    { phone: 5, desktop: 5 },
    {
      ...ADMIN,
      'organizations:getAdminContext': { ...COASTAL, logoUrl: LOGO },
    },
  ),
  admin('the admin payments tab', `${BASE}/payments`, { phone: 5, desktop: 5 }, PAYMENTS),
  admin(
    'the admin payments tab as an admin sees it',
    `${BASE}/payments`,
    { phone: 3, desktop: 3 },
    { ...PAYMENTS, ...AS_ADMIN, ...BILLS_AS_ADMIN },
  ),
  admin(
    'the admin leagues tab',
    `${BASE}/leagues`,
    { phone: 12, desktop: 12 },
    {
      ...ADMIN,
      'leagues:listForAdmin': LEAGUES,
      'leagues:isSlugAvailable': true,
      'customLevels:listForSport': [],
    },
  ),
  admin(
    'the admin leagues tab with an archived league',
    `${BASE}/leagues?status=archived`,
    { phone: 10, desktop: 10 },
    {
      ...ADMIN,
      'leagues:listForAdmin': LEAGUES.map((league, i) => ({
        ...league,
        status: i === 0 ? 'archived' : league.status,
      })),
    },
  ),
  admin(
    'the admin tournaments tab',
    `${BASE}/tournaments`,
    { phone: 8, desktop: 8 },
    {
      ...ADMIN,
      'tournaments:listForOrganization': [TOURNAMENT_ROW],
      'tournaments:isSlugAvailable': true,
      'tournaments:getPricing': { available: true, floorCents: 200 },
    },
  ),
  admin(
    'the admin camps tab',
    `${BASE}/camps`,
    { phone: 8, desktop: 8 },
    {
      ...ADMIN,
      'camps:listForOrganization': [CAMP_ROW],
      'camps:isSlugAvailable': true,
    },
  ),
  admin(
    'the admin training tab',
    `${BASE}/training`,
    { phone: 8, desktop: 8 },
    {
      ...ADMIN,
      'trainings:listForOrganization': [TRAINING_ROW],
      'trainings:isSlugAvailable': true,
    },
  ),
  admin('the admin staff tab', `${BASE}/staff`, { phone: 6, desktop: 6 }, STAFF),
  admin(
    'the admin staff tab as an admin sees it',
    `${BASE}/staff`,
    { phone: 6, desktop: 6 },
    { ...STAFF, ...AS_ADMIN },
  ),
  admin('the league management page', LEAGUE_URL, { phone: 9, desktop: 9 }, LEAGUE_ANSWERS),
  admin(
    'the season management page',
    `${LEAGUE_URL}/seasons/summer-2027`,
    { phone: 34, desktop: 34 },
    {
      ...LEAGUE_ANSWERS,
      'payments:offlineQuote': {
        name: 'Bravo',
        priceCents: 40_000,
        feeCents: 2_000,
        refusal: null,
        viewer: { viewsPayments: true, mayConnect: true, mayPay: true },
      },
      'seasons:getOrganizerView': {
        seasonId: 'se_summer27',
        name: 'Summer 2027',
        slug: 'summer-2027',
        status: 'published',
        startDate: '2027-06-06',
        endDate: '2027-08-29',
        registrationDeadline: '2027-05-23',
        formatName: '7v7',
        minimumRosterSize: 4,
        teams: TEAMS.map((team, index) =>
          index === 0
            ? { ...team, confirmed: true, reasons: [], teamPrice: 'paid_offline' }
            : {
                ...team,
                confirmed: false,
                reasons: [{ kind: 'team_price_due', text: 'Team price due' }],
                teamPrice: 'due',
              },
        ),
        teamCount: TEAMS.length,
        teamPriceCents: 40000,
        playerPriceCents: 6000,
        pricesLocked: true,
        pricesAvailable: true,
        priceLimits: PRICE_LIMITS,
        setsPerGame: 1,
        setsPerGameLocked: false,
        league: COED,
      },
      'freeAgents:listForOrganizer': {
        rows: [
          {
            freeAgentId: 'fa_0',
            name: 'Devon Park',
            email: 'devon.park@example.com',
            registeredAt: NOW - DAY,
            payment: { state: 'paid', refundableCents: 6_000 },
          },
          {
            freeAgentId: 'fa_1',
            name: 'Lena Ortiz',
            email: 'lena.ortiz@example.com',
            registeredAt: NOW - DAY,
            payment: { state: 'due' },
          },
        ],
        hasMore: false,
        unplacedPayments: [
          {
            paymentId: 'payment_1',
            amountCents: 6_000,
            paidAt: NOW - DAY,
            stripePaymentId: 'pi_3QkT9vLkdIwHu7ix0aBcDeFg',
          },
        ],
      },
      'waitlist:listForOrganizer': { rows: [], waitlistCount: 0 },
      'leagueGames:listForOrganizer': [
        seasonGame('game_reported', '2026-12-20', 'published', true, {
          reports: [
            { teamId: TEAMS[0].teamId, score: scoreOf(21, 17), reportedAt: NOW - DAY },
            { teamId: TEAMS[1].teamId, score: scoreOf(19, 21), reportedAt: NOW - DAY },
          ],
        }),
        seasonGame('game_played', '2026-12-27', 'published', true, {
          result: {
            score: scoreOf(21, 17),
            winnerTeamId: TEAMS[0].teamId,
            forfeitTeamId: null,
            resultEnteredAt: NOW - DAY,
          },
        }),
        seasonGame('game_0', '2027-06-06', 'published', true),
        seasonGame('game_1', '2027-06-13', 'draft', true),
        seasonGame('game_2', '2027-06-20', 'draft', false),
      ],
    },
  ),
  admin(
    'the tournament management page',
    `${BASE}/tournaments/winter-doubles-classic`,
    { phone: 19, desktop: 19 },
    TOURNAMENT_ANSWERS,
  ),
  admin(
    'the management page of a tournament with a bracket',
    `${BASE}/tournaments/winter-doubles-classic`,
    { phone: 20, desktop: 20 },
    { ...TOURNAMENT_ANSWERS, 'tournaments:getForManagement': PLAYED_TOURNAMENT },
  ),
  admin(
    'the management page of a tournament with no confirmed team',
    `${BASE}/tournaments/winter-doubles-classic`,
    { phone: 14, desktop: 14 },
    {
      ...TOURNAMENT_ANSWERS,
      'tournaments:getForManagement': { ...PLAYED_TOURNAMENT, bracketCreated: false },
      'tournamentGames:getSetup': { seeds: [], unconfirmedCount: 3, bracket: null },
    },
  ),
  admin(
    'the management page of a tournament with pools',
    `${BASE}/tournaments/winter-doubles-classic`,
    { phone: 47, desktop: 47 },
    {
      ...POOLS_ANSWERS,
      'tournamentGames:getPools': {
        ...POOLS_ANSWERS['tournamentGames:getPools'],
        pools: POOLS_ANSWERS['tournamentGames:getPools'].pools.map((pool) =>
          pool.pool === 'A' ? { ...pool, teams: [...pool.teams, NOT_CONFIRMED_TEAM] } : pool,
        ),
        unconfirmedCount: 2,
        gamesCurrent: false,
      },
      'tournamentGames:getPoolBracket': {
        ...POOLS_ANSWERS['tournamentGames:getPoolBracket'],
        ranked: POOLS_ANSWERS['tournamentGames:getPoolBracket'].ranked.map((team) =>
          team.name === 'Bravo' ? { ...team, notConfirmed: true } : team,
        ),
        bracketSeeds: [],
        bracket: null,
      },
    },
  ),
  admin(
    'the management page of a tournament with pools and a bracket',
    `${BASE}/tournaments/winter-doubles-classic`,
    { phone: 50, desktop: 50 },
    POOLS_ANSWERS,
  ),
  admin(
    'the camp management page',
    CAMP_URL,
    { phone: 28, desktop: 28 },
    {
      ...ADMIN,
      ...COACHES,
      'camps:getForManagement': CAMP,
      'campSessions:listForCamp': SESSIONS.map((row) => ({ ...row, priceCents: 15000 })),
      'campRegistrations:listForSession': [MAYA_DUE, PAT_MARKED],
      ...offlineQuoteOf('Maya R.', 15_000, 750),
      'campWaitlist:listForSession': [
        { campWaitlistEntryId: 'cw_lee', name: 'Lee Park', requestedAt: NOW - DAY },
      ],
    },
  ),
  admin(
    'the management page of an archived camp',
    CAMP_URL,
    { phone: 9, desktop: 9 },
    {
      ...ADMIN,
      ...COACHES,
      'camps:getForManagement': { ...CAMP, status: 'archived' },
      'campSessions:listForCamp': SESSIONS,
      'campRegistrations:listForSession': [],
      'campWaitlist:listForSession': [],
    },
  ),
  admin(
    'the training management page',
    TRAINING_URL,
    { phone: 25, desktop: 25 },
    {
      ...ADMIN,
      ...COACHES,
      'trainings:getForManagement': {
        ...SCHEDULED_TRAINING,
        seriesPriceCents: 12000,
        classPriceCents: 2000,
        pricesLocked: true,
      },
      'trainingClasses:listForTraining': CLASSES,
      'trainingRegistrations:listForClass': [MAYA_DUE, PAT_MARKED].map((row) => ({
        ...row,
        kind: 'series',
      })),
      ...offlineQuoteOf('Maya R.', 12_000, 600),
    },
  ),
  admin(
    'the management page of a training program with no classes',
    TRAINING_URL,
    { phone: 19, desktop: 19 },
    {
      ...ADMIN,
      ...COACHES,
      'trainings:getForManagement': TRAINING,
      'trainingClasses:listForTraining': [],
    },
  ),
  admin(
    'the camp management page of a coach',
    CAMP_URL,
    { phone: 11, desktop: 11 },
    {
      ...COACH,
      'camps:getForManagement': AS_COACH,
      'campSessions:listForCamp': SESSIONS.map((row) => ({
        ...Object.fromEntries(Object.entries(row).filter(([field]) => field !== 'priceLocked')),
        registeredCount: 2,
        waitlistCount: 1,
      })),
      'campRegistrations:listForSession': REGISTRANTS_FOR_A_COACH,
      'campWaitlist:listForSession': [{ campWaitlistEntryId: 'cw_lee', ...LEE_WAITING }],
    },
  ),
  admin(
    'the training management page of a coach',
    TRAINING_URL,
    { phone: 7, desktop: 7 },
    {
      ...COACH,
      'trainings:getForManagement': {
        ...SCHEDULED_AS_COACH,
        status: 'published',
        waitlistCount: 1,
      },
      'trainingClasses:listForTraining': CLASSES,
      'trainingRegistrations:listForClass': REGISTRANTS_FOR_A_COACH.map((row) => ({
        ...row,
        kind: 'series',
      })),
      'trainingWaitlist:listForTraining': [
        {
          ...{ trainingWaitlistEntryId: 'tw_lee', canPromote: true, hasPlace: true },
          ...LEE_WAITING,
        },
      ],
    },
  ),
];
