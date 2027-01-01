import type { NamedScreen } from './screen';
import { INVITE_TOKEN_KEY, TEAM_INVITE_TOKEN_KEY } from '../../invites/invite-token-store';
import { VERIFICATION_TOKEN_KEY } from '../../verify-email/verification-token-store';
import { verificationToken } from '../../verify-email/testing/token';
import { RESET_TOKEN_KEY } from '../../reset-password/reset-token-store';

const TODAY = '2027-05-01';
const EXPIRES = Date.parse('2027-05-12T12:00:00Z');
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP-_0123456';
const GULF = 'gulf-coast-sport-social';
const GULF_NAME = 'Gulf Coast Sport & Social';
const LEAGUE_NAME = 'Sunday Reverse Coed 4s';

const TEAM = {
  teamId: 'team_sharks',
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  leagueName: LEAGUE_NAME,
  organizationName: GULF_NAME,
  role: 'captain',
  seasonStartDate: '2027-06-06',
  seasonEndDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  minimumRosterSize: 4,
  rosterCount: 3,
};

const FREE_AGENT = {
  freeAgentId: 'fa_1',
  leagueName: 'Coed 7v7 Rec',
  seasonName: 'Summer 2027',
  organizationName: GULF_NAME,
  registrationDeadline: '2027-05-19',
  seasonStartDate: '2027-06-06',
  seasonEndDate: '2027-08-29',
};

const CAMP_ROW = {
  rowId: 'cr_1',
  status: 'registered',
  participant: { kind: 'minor', minorId: 'minor_maya' as never, minorName: 'Maya R.' },
  organizationName: GULF_NAME,
  organizationSlug: GULF,
  campName: 'Junior Beach Volleyball Camp',
  campSlug: 'junior-beach-volleyball-camp',
  sessionName: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  dailyStartTime: '09:00',
  dailyEndTime: '12:30',
  locations: ['Alpha Beach'],
};

const TRAINING_ROW = {
  rowId: 'tr_1',
  kind: 'series',
  status: 'waiting',
  position: 2,
  participant: { kind: 'self' },
  organizationName: GULF_NAME,
  organizationSlug: GULF,
  trainingName: 'Tuesday Serving Clinic',
  trainingSlug: 'tuesday-serving-clinic',
  classDate: '2027-06-08',
  startTime: '18:00',
  endTime: '19:00',
  locations: ['Alpha Beach'],
};

const ORGANIZATION = {
  name: 'Coastal Bend Rec Club',
  slug: 'coastal-bend-rec-club',
  role: 'owner',
  leagues: [],
};

const NOTHING_YET = {
  'users:me': { name: 'Maya Okafor', email: 'maya.okafor@example.com', emailVerified: true },
  'organizations:listMine': [],
  'teams:listMine': [],
  'freeAgents:listMine': [],
  'campRegistrations:listMine': [],
  'trainingRegistrations:listMine': [],
  'payments:configured': { configured: true, simulated: false },
};

const HOME = {
  ...NOTHING_YET,
  'organizations:listMine': [ORGANIZATION],
  'teams:listMine': [TEAM],
  'freeAgents:listMine': [FREE_AGENT],
  'campRegistrations:listMine': [CAMP_ROW],
  'trainingRegistrations:listMine': [TRAINING_ROW],
};

const player = (id: number, name: string, more: object = {}) => ({
  rosterEntryId: `re_${id}`,
  name,
  isCaptain: false,
  isViewer: false,
  minor: null,
  viewerCanRename: false,
  viewerCanRemove: true,
  ...more,
});

const SHARKS = {
  name: 'Sand Sharks',
  organization: { name: GULF_NAME, slug: GULF },
  league: { name: LEAGUE_NAME, slug: 'sunday-reverse-coed-4s' },
  season: { name: 'Summer 2027', slug: 'summer-2027' },
  minimumRosterSize: 4,
  rosterCount: 3,
  roster: [
    player(1, 'Maya Okafor', { isCaptain: true, isViewer: true, viewerCanRemove: false }),
    player(2, 'Devon Park'),
    player(3, 'Maya R.', { minor: { guardianName: 'Maya Okafor' }, viewerCanRename: true }),
  ],
  viewerIsCaptain: true,
  viewerCanManage: true,
  viewerOnTeam: true,
  viewerTeamName: 'Sand Sharks',
};

const teamGame = (gameId: string, date: string, opponent: string) => ({
  gameId,
  date,
  startTime: '18:00',
  teams: [
    { teamId: 'team_sharks', name: 'Sand Sharks' },
    { teamId: `team_${opponent}`, name: opponent },
  ],
  locationName: 'Corpus Christi Sand Courts',
  result: null,
});
const SHARKS_SCORE = { kind: 'sets', sets: [{ a: 21, b: 17 }] };
const PLAYED_GAME = {
  ...teamGame('game_played', '2027-04-18', 'Block Party'),
  result: {
    score: SHARKS_SCORE,
    winnerTeamId: 'team_sharks',
    forfeitTeamId: null,
    resultEnteredAt: 1,
  },
};
const captainOf = (reportFrom: string, report: object | null = null) => ({
  captain: { report, canReport: false, reportFrom, opponentConfirmed: true },
});

const CAMP_TO_REGISTER = {
  organizationName: GULF_NAME,
  name: 'Junior Beach Volleyball Camp',
  minimumAge: 14,
  maximumAge: 30,
  session: {
    sessionId: 'week1',
    name: 'Week 1',
    startDate: '2027-07-05',
    endDate: '2027-07-09',
    dailyStartTime: '09:00',
    dailyEndTime: '12:00',
    registrationDeadline: '2027-06-28',
    placesLeft: 12,
  },
  registered: false,
  waitlisted: false,
};

const SERIES_TO_REGISTER = {
  trainingId: 'training_1',
  organizationName: GULF_NAME,
  name: 'Tuesday Serving Clinic',
  pattern: {
    weekday: 2,
    startTime: '18:00',
    endTime: '19:00',
    firstDate: '2027-06-08',
    weeks: 8,
    registrationDeadline: '2027-06-01',
  },
  minimumAge: 14,
  maximumAge: 30,
  classCount: 8,
  placesLeft: 12,
  registered: false,
  waitlisted: false,
};

const SEASON_TO_REGISTER = {
  organizationName: GULF_NAME,
  leagueName: LEAGUE_NAME,
  seasonName: 'Summer 2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  formatName: '4v4',
  minimumRosterSize: 4,
  isFull: false,
  team: null,
  freeAgent: null,
  waitlist: null,
  teamPayment: null,
  playerPayment: null,
  payments: null,
};

const SAVED_MINORS = {
  'minors:listMine': [
    { minorId: 'minor_leo', name: 'Leo Rivera' },
    { minorId: 'minor_maya', name: 'Maya Rivera' },
  ],
};
const REGISTER_PATH = `/app/register/${GULF}/sunday-reverse-coed-4s/summer-2027`;

export const ACCOUNT_SCREENS: NamedScreen[] = [
  {
    name: 'the home of a new user',
    url: '/app',
    today: TODAY,
    signedIn: true,
    answers: NOTHING_YET,
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the home of a coach',
    url: '/app',
    today: TODAY,
    signedIn: true,
    answers: {
      ...NOTHING_YET,
      'organizations:listMine': [
        {
          ...ORGANIZATION,
          camps: [{ name: 'Junior Beach Volleyball Camp', slug: 'junior-camp', coached: true }],
          trainings: [{ name: 'Thursday Drop-in Clinic', slug: 'thursday-clinic', coached: true }],
        },
      ],
    },
    stops: { phone: 4, desktop: 4 },
  },
  {
    name: 'the home with a team, a free agent, a camp, and a training series',
    url: '/app',
    today: TODAY,
    signedIn: true,
    answers: HOME,
    stops: { phone: 5, desktop: 5 },
  },
  {
    name: 'the home with a camp to pay for and a training series that is paid',
    url: '/app',
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'campRegistrations:listMine': [
        {
          ...CAMP_ROW,
          payment: {
            registrationId: 'cr_1',
            state: 'due',
            paymentId: null,
            priceCents: 15_000,
            amountCents: 15_750,
            platformFeeCents: 750,
            availability: 'available',
          },
        },
      ],
      'trainingRegistrations:listMine': [
        {
          ...TRAINING_ROW,
          status: 'registered',
          position: undefined,
          payment: {
            registrationId: 'tr_1',
            state: 'paid',
            paymentId: 'payment_1',
            priceCents: 12_000,
            amountCents: 12_000,
            availability: 'available',
          },
        },
      ],
      'payments:configured': { configured: true, simulated: true },
    },
    stops: { phone: 6, desktop: 6 },
  },
  {
    name: 'the account settings page',
    url: '/app/account',
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'minors:listMine': [
        {
          minorId: 'minor_max',
          name: 'Maximiliano Montgomery-Featherstonehaugh de la Cruz Rivera',
        },
        { minorId: 'minor_maya', name: 'Maya Rivera' },
      ],
    },
    stops: { phone: 6, desktop: 6 },
  },
  {
    name: 'the account settings page with no minors saved',
    url: '/app/account',
    today: TODAY,
    signedIn: true,
    answers: { ...HOME, 'minors:listMine': [] },
    stops: { phone: 2, desktop: 2 },
  },
  {
    name: 'the notifications page',
    url: '/app/notifications',
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'push:getConfig': { vapidPublicKey: 'key' },
      'push:getMyDeviceStatus': null,
      'push:getMyUserId': 'user-a',
    },
    stops: { phone: 1, desktop: 1 },
  },
  {
    name: 'the not-found page of a signed-in user',
    url: '/app/no-such-page',
    today: TODAY,
    signedIn: true,
    answers: HOME,
    stops: { phone: 1, desktop: 1 },
  },
  {
    name: 'the verify email page',
    url: '/verify-email',
    today: TODAY,
    stored: {
      [VERIFICATION_TOKEN_KEY]: verificationToken('maya.okafor@example.com', EXPIRES / 1000),
    },
    answers: { 'authEmail:sendingStatus': { enabled: true, paused: false, resumesAt: null } },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the create organization page',
    url: '/app/organizations/new',
    today: TODAY,
    signedIn: true,
    answers: { ...HOME, 'organizations:isSlugAvailable': true },
    stops: { phone: 5, desktop: 5 },
  },
  {
    name: 'the team page of a captain',
    url: '/app/teams/team_sharks',
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'minors:listMine': [{ minorId: 'minor_maya', name: 'Maya Rivera' }],
      'teams:getForMember': {
        ...SHARKS,
        season: { ...SHARKS.season, startDate: '2027-06-06', hasPrice: true },
        inactiveEntryIds: ['re_3'],
        hasTeamPayment: true,
        hasPlayerPrice: true,
        confirmation: {
          confirmed: false,
          reasons: [
            { kind: 'players', text: 'Needs 1 more player' },
            { kind: 'team_price_due', text: 'Team price due' },
          ],
        },
      },
      'payments:configured': { configured: true, simulated: false },
      'payments:teamPayment': {
        state: 'due',
        paymentId: null,
        priceCents: 40_000,
        amountCents: 42_000,
        platformFeeCents: 2_000,
        availability: 'available',
      },
      'payments:playerPayments': {
        own: [
          {
            rosterEntryId: 're_1',
            active: true,
            state: 'paid',
            paymentId: 'payment_1',
            priceCents: 3_000,
            amountCents: 3_000,
          },
          {
            rosterEntryId: 're_3',
            active: false,
            minorName: 'Maya R.',
            state: 'due',
            paymentId: null,
            priceCents: 3_000,
            amountCents: 3_000,
          },
        ],
        rows: [
          { rosterEntryId: 're_1', state: 'paid' },
          { rosterEntryId: 're_2', state: 'processing' },
          { rosterEntryId: 're_3', state: 'due' },
        ],
        availability: 'available',
        newEntry: {
          priceCents: 3_000,
          amountCents: 3_000,
          freePrepaidSlots: 0,
          teamPaymentInProgress: false,
        },
      },
      'leagueStandings:forSeason': {
        columns: [],
        rows: [
          { place: 1, name: 'Dig Deep', cells: [] },
          { place: 2, name: 'Net Gains', cells: [] },
          { place: 2, name: 'Sand Sharks', cells: [] },
        ],
        hasResult: true,
        note: '',
      },
      'leagueGames:forTeam': {
        sport: 'beachVolleyball',
        setsPerGame: 1,
        captain: {
          confirmed: false,
          reasons: [
            { kind: 'players', text: 'Needs 1 more player' },
            { kind: 'team_price_due', text: 'Team price due' },
          ],
        },
        games: [
          {
            ...teamGame('game_reported', '2027-04-25', 'Dig Deep'),
            ...captainOf('2027-04-25', { score: SHARKS_SCORE, reportedAt: 1 }),
          },
          { ...teamGame('game_next', '2027-05-09', 'Net Gains'), ...captainOf('2027-05-09') },
          { ...PLAYED_GAME, ...captainOf('2027-04-18') },
        ],
      },
      'teams:listForSeasonMember': {
        rows: [
          { teamId: 'team_dig', name: 'Dig Deep', isViewerTeam: false },
          { teamId: 'team_sharks', name: 'Sand Sharks', isViewerTeam: true },
        ],
        total: 2,
      },
      'teamInvites:listPending': {
        rows: [{ inviteId: 'ti_1', email: 'casey@example.com', expiresAt: EXPIRES }],
        total: 1,
      },
    },
    stops: { phone: 17, desktop: 17 },
  },
  {
    name: 'the team page of an organizer',
    url: '/app/teams/team_sharks',
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'teams:getForMember': {
        ...SHARKS,
        season: { ...SHARKS.season, startDate: '2027-06-06', hasPrice: true },
        roster: [
          player(1, 'Tasha Greene', { isCaptain: true, viewerCanRemove: false }),
          ...SHARKS.roster.slice(1).map((row) => ({ ...row, viewerCanMarkOffline: true })),
        ],
        hasPlayerPrice: true,
        viewerIsCaptain: false,
        viewerOnTeam: false,
        viewerTeamName: null,
      },
      'leagueStandings:forSeason': {
        columns: [],
        rows: [{ place: 1, name: 'Sand Sharks', cells: [] }],
        hasResult: true,
        note: '',
      },
      'leagueGames:forTeam': { sport: 'beachVolleyball', setsPerGame: 1, games: [PLAYED_GAME] },
      'payments:configured': { configured: true, simulated: false },
      'payments:playerPayments': {
        own: [],
        rows: [
          { rosterEntryId: 're_1', state: 'paid', paidOffline: true },
          { rosterEntryId: 're_2', state: 'due' },
          { rosterEntryId: 're_3', state: 'due' },
        ],
        availability: 'available',
        newEntry: null,
      },
      'payments:offlineQuote': {
        name: 'Devon Park',
        priceCents: 3_000,
        feeCents: null,
        refusal: { code: 'billing_unavailable' },
        viewer: { viewsPayments: true, mayConnect: true, mayPay: true },
      },
      'teams:listForSeasonMember': {
        rows: [{ teamId: 'team_sharks', name: 'Sand Sharks', isViewerTeam: false }],
        total: 1,
      },
      'teamInvites:listPending': { rows: [], total: 0 },
    },
    stops: { phone: 13, desktop: 13 },
  },
  {
    name: 'the register a team page',
    url: `${REGISTER_PATH}/team`,
    today: TODAY,
    signedIn: true,
    answers: { ...HOME, 'seasons:getForRegistration': SEASON_TO_REGISTER },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register a team page of a season with a team price',
    url: `${REGISTER_PATH}/team`,
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'seasons:getForRegistration': {
        ...SEASON_TO_REGISTER,
        teamPayment: { priceCents: 40_000, amountCents: 42_000, platformFeeCents: 2_000 },
        payments: 'available',
      },
      'payments:configured': { configured: true, simulated: false },
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register as a free agent page',
    url: `${REGISTER_PATH}/free-agent`,
    today: TODAY,
    signedIn: true,
    answers: { ...HOME, 'seasons:getForRegistration': SEASON_TO_REGISTER },
    stops: { phone: 2, desktop: 2 },
  },
  {
    name: 'the register for a tournament page',
    url: `/app/organizations/${GULF}/tournaments/gulf-coast-beach-open/register`,
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'tournaments:getForRegistration': {
        organizationName: GULF_NAME,
        name: 'Gulf Coast Beach Open',
        divisionLabel: 'Coed · 2v2 · Open',
        startDate: '2027-06-12',
        endDate: '2027-06-13',
        registrationDeadline: '2027-06-05',
        minimumRosterSize: 2,
        maximumTeams: 16,
        isFull: false,
        team: null,
        waitlist: null,
        teamPayment: null,
        playerPayment: null,
        payments: null,
      },
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register for a camp page',
    url: `/app/organizations/${GULF}/camps/junior-beach-volleyball-camp/register?session=week1`,
    today: TODAY,
    signedIn: true,
    answers: { ...HOME, ...SAVED_MINORS, 'campRegistrations:getForRegistration': CAMP_TO_REGISTER },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register for a camp page of a session with a price',
    url: `/app/organizations/${GULF}/camps/junior-beach-volleyball-camp/register?session=week1`,
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      ...SAVED_MINORS,
      'campRegistrations:getForRegistration': {
        ...CAMP_TO_REGISTER,
        payment: { priceCents: 15_000, amountCents: 15_750, platformFeeCents: 750 },
        payments: 'available',
      },
      'payments:configured': { configured: true, simulated: true },
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register for a training series page',
    url: `/app/organizations/${GULF}/training/tuesday-serving-clinic/register`,
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      ...SAVED_MINORS,
      'trainingRegistrations:getForRegistration': SERIES_TO_REGISTER,
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the register for a training series page of a person who has paid for a class',
    url: `/app/organizations/${GULF}/training/tuesday-serving-clinic/register`,
    today: TODAY,
    signedIn: true,
    answers: {
      ...HOME,
      'trainingRegistrations:getForRegistration': {
        ...SERIES_TO_REGISTER,
        minimumAge: 18,
        payment: { priceCents: 12_000, amountCents: 12_600, platformFeeCents: 600 },
        payments: 'available',
        credits: [
          {
            participant: { kind: 'self' },
            creditCents: 2_000,
            payment: { priceCents: 12_000, amountCents: 10_500, platformFeeCents: 500 },
          },
        ],
      },
      'payments:configured': { configured: true, simulated: true },
    },
    stops: { phone: 4, desktop: 4 },
  },
  {
    name: 'the staff invite page',
    url: '/invites/accept',
    today: TODAY,
    signedIn: true,
    stored: { [INVITE_TOKEN_KEY]: TOKEN },
    answers: {
      ...HOME,
      'invites:getByToken': {
        status: 'valid',
        organizationName: 'Coastal Bend Rec Club',
        role: 'assigned',
        leagueNames: ['Coed 7v7 Rec'],
        expiresAt: EXPIRES,
      },
    },
    stops: { phone: 1, desktop: 1 },
  },
  {
    name: 'the team invite page',
    url: '/teams/join',
    today: TODAY,
    signedIn: true,
    stored: { [TEAM_INVITE_TOKEN_KEY]: TOKEN },
    answers: {
      ...HOME,
      'teamInvites:getByToken': {
        status: 'valid',
        teamName: 'Sand Sharks',
        seasonName: 'Summer 2027',
        leagueName: LEAGUE_NAME,
        organizationName: GULF_NAME,
        expiresAt: EXPIRES,
        playerPayment: null,
        payments: null,
      },
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the team invite page of a season with a player price',
    url: '/teams/join',
    today: TODAY,
    signedIn: true,
    stored: { [TEAM_INVITE_TOKEN_KEY]: TOKEN },
    answers: {
      ...HOME,
      'teamInvites:getByToken': {
        status: 'valid',
        teamName: 'Sand Sharks',
        seasonName: 'Summer 2027',
        leagueName: LEAGUE_NAME,
        organizationName: GULF_NAME,
        expiresAt: EXPIRES,
        playerPayment: {
          priceCents: 6_000,
          amountCents: 6_300,
          platformFeeCents: 300,
          freePrepaidSlots: 0,
          teamPaymentInProgress: false,
        },
        payments: 'available',
      },
      'payments:configured': { configured: true, simulated: false },
    },
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the new password page',
    url: '/reset-password',
    today: TODAY,
    stored: { [RESET_TOKEN_KEY]: TOKEN },
    answers: {},
    stops: { phone: 3, desktop: 3 },
  },
];
