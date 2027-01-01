import { v, type Infer } from 'convex/values';
import { components, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { ADULT_CONFIRMATION_FIELD, createAuth } from './auth';
import { authUserIdByEmail } from './lib/authUsers';
import { CAMP_SESSIONS_LIMIT, findCampBySlugs } from './lib/campLookup';
import { connectedAccountOf } from './lib/connectedAccounts';
import { DEMO_CONNECTED_ACCOUNTS } from './lib/demoConnectedAccounts';
import { SELF_PARTICIPANT } from './lib/individualRegistration';
import { insertCampRegistration } from './lib/campRegistrationWrites';
import { insertCampWaitlistEntry } from './lib/campWaitlistWrites';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import { INVITE_LIFETIME_MS } from './lib/inviteInput';
import { pendingInviteTo } from './lib/inviteLookup';
import { insertPendingInvite } from './lib/inviteWrites';
import {
  insertDraftGame,
  publishGames,
  saveGameResult,
  saveScoreReport,
} from './lib/leagueGameWrites';
import { outcomeOfScore } from './lib/leagueResults';
import { insertMembership } from './lib/memberships';
import { participantNamed, savedMinorsOf, saveMinor } from './lib/minors';
import { verifyPassword } from './lib/password';
import type { Gender, StandardLevel } from './lib/divisions';
import { newestTeamPayment, PAYMENT_CURRENCY } from './lib/payments';
import {
  applyCheckoutSession,
  applyDispute,
  applyRefund,
  reservePlayerPayment,
  reserveFreeAgentPayment,
  reserveRegistrationPayment,
  reserveTeamPayment,
  storeSession,
  type StripeObjectReport,
} from './lib/paymentWrites';
import { BILL_DAYS_UNTIL_DUE, periodBefore } from './lib/platformBills';
import {
  applyCheckedInvoice,
  applyInvoice,
  insertDraftBill,
  storeInvoiceId,
} from './lib/platformBillWrites';
import { pricedPlayers } from './lib/playerCharge';
import { coachesOf, coachRowOf, insertCoach, linkCoach } from './lib/programCoaches';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import { addCalendarDays, dateAtUtcMinus12 } from './lib/registration';
import type { RegistrationDoc } from './lib/registrationRef';
import { findTrainingBySlugs } from './lib/trainingLookup';
import { hasScheduledClass } from './lib/trainingPublicList';
import { classesToAttend } from './lib/trainingRegistrationReads';
import {
  insertTrainingClassRegistration,
  insertTrainingSeriesRegistration,
} from './lib/trainingRegistrationWrites';
import { waitingClassEntriesOfUser } from './lib/trainingWaitlistReads';
import { insertTrainingWaitlistEntry } from './lib/trainingWaitlistWrites';
import { WEEKDAY_NAMES, weekdayOf } from './lib/trainingPattern';
import type { Role } from './lib/roles';
import {
  acceptTeamInvite,
  addMinorEntry,
  addRosterEntry,
  adultEntryInSeason,
  adultEntryInTournament,
  freeAgentInSeason,
  insertFreeAgent,
  insertPlacedFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
  pendingTeamInvite,
  registerTeamOrJoinWaitlist,
  registerTournamentTeamOrJoinWaitlist,
  removeRosterEntry,
  teamWithSortName,
} from './lib/rosterWrites';
import { findLeagueBySlugs, findSeasonBySlugs } from './lib/seasonLookup';
import { seasonIsFull } from './lib/seasonInput';
import { feesOf } from './lib/priceWrites';
import { pricedTeam } from './lib/teamCharge';
import { teamSortName } from './lib/teamInput';
import { tournamentIsFull } from './lib/tournamentInput';
import {
  bracketExists,
  bracketGames,
  bracketHasResult,
  gameHasResult,
  replaceBracket,
  saveResult,
  tournamentTeams as seededTeamsOf,
} from './lib/tournamentBracket';
import { findTournamentBySlugs } from './lib/tournamentLookup';
import { poolResults, replaceBracketFromPools } from './lib/tournamentPoolBracket';
import {
  assignPools,
  poolGames,
  poolHasResult,
  poolSetup,
  replacePoolGames,
} from './lib/tournamentPools';
import type { BracketType, Structure } from './lib/tournamentEdit';
import { DEMO_LOGO_SLUGS, DEMO_LOGO_TYPE, demoLogoBytes } from './seedAssets';
import type { SeasonStatus } from './lib/seasonStatus';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import { quoteOffline, recordOfflinePayment } from './payments/offline';
import { pricedFreeAgents } from './payments/freeAgent';
import { pricedRegistration } from './payments/registration';
import { scoreWinnerSide, type Score, type Sport } from './lib/sports';
import { statFieldsOf } from './lib/statLineInput';
import { saveStatLines } from './lib/statLineWrites';
import { activeRosterEntryIds, rosteredEntriesOf } from './lib/teamConfirmation';
import {
  archiveProgram,
  findCustomLevel,
  insertCustomLevel,
  insertLeague,
  insertLocation,
  insertCampSession,
  insertDraftCamp,
  insertDraftTraining,
  insertTrainingClasses,
  insertDraftTournament,
  publishCamp,
  publishTraining,
  publishTournament,
  insertSeason,
  insertTenant,
  programSlugTaken,
  seasonSlugTaken,
  type DivisionSeed,
  type NewSeason,
  type Tenant,
} from './lib/tenantWrites';

function division(
  gender: Gender,
  playersPerSide: number,
  level: StandardLevel,
  rest: Partial<DivisionSeed> = {},
): DivisionSeed {
  return { gender, playersPerSide, level, ageGroup: 'adult', ...rest };
}

// Insert-only: never rename or remove an entry, or the seed inserts it again next to the old one.
export const DEMO: readonly Tenant[] = [
  {
    organization: {
      name: 'Gulf Coast Sport & Social',
      slug: 'gulf-coast-sport-social',
      cityState: 'Corpus Christi, TX',
    },
    locations: [
      {
        name: 'Bayside Athletic Complex',
        address: '4410 Gullwing Commons Dr, Corpus Christi, TX 78412',
      },
      {
        name: 'Flour Bluff Softball Park',
        address: '2001 Bluff Diamond Rd, Corpus Christi, TX 78418',
      },
      { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' },
    ],
    leagues: [
      {
        name: 'Coed 7v7 Rec',
        sport: 'soccer',
        locations: ['Bayside Athletic Complex'],
        division: division('coed', 7, 'rec'),
      },
      {
        name: 'Men Over-30 11v11',
        sport: 'soccer',
        locations: ['Bayside Athletic Complex'],
        division: division('mens', 11, 'rec', { ageGroup: 'over30' }),
      },
      {
        name: 'Sunday Reverse Coed 4s',
        sport: 'beachVolleyball',
        locations: ['North Beach Sand Courts'],
        division: division('coed', 4, 'bb'),
      },
      {
        name: 'Thursday Night Coed 2s',
        sport: 'beachVolleyball',
        locations: ['North Beach Sand Courts'],
        division: division('coed', 2, 'b'),
      },
      {
        name: 'Wednesday Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Flour Bluff Softball Park', 'Bayside Athletic Complex'],
        division: division('coed', 10, 'rec'),
      },
      {
        name: 'Sunday Coed 5v5',
        sport: 'soccer',
        locations: ['Bayside Athletic Complex'],
        division: division('coed', 5, 'rec'),
        status: 'draft',
      },
    ],
  },
  {
    organization: {
      name: 'Port Aransas Beach Volleyball Club',
      slug: 'port-aransas-beach-volleyball-club',
      cityState: 'Port Aransas, TX',
    },
    locations: [],
    leagues: [],
  },
  {
    organization: {
      name: 'Front Range Rec Sports',
      slug: 'front-range-rec-sports',
      cityState: 'Denver, CO',
    },
    locations: [
      { name: 'Cottonwood Creek Fields', address: '1850 Cottonwood Creek Pkwy, Denver, CO 80219' },
      { name: 'Bluebird Softball Complex', address: '7720 Bluebird Ridge Rd, Aurora, CO 80016' },
      { name: 'Larkspur Turf Center', address: '455 Larkspur Mesa Dr, Lakewood, CO 80228' },
    ],
    leagues: [
      {
        name: 'Coed 6v6 Indoor',
        sport: 'soccer',
        locations: ['Larkspur Turf Center'],
        division: division('coed', 6, 'rec', { minimumRosterSize: 8 }),
      },
      {
        name: 'U10 Girls Fall Rec',
        sport: 'soccer',
        locations: ['Cottonwood Creek Fields'],
        division: division('womens', 7, 'rec', { ageGroup: 'u10' }),
      },
      {
        name: 'Women Sunday 11v11',
        sport: 'soccer',
        locations: ['Cottonwood Creek Fields'],
        division: division('womens', 11, 'intermediate'),
      },
      {
        name: 'U10 Girls Select',
        sport: 'soccer',
        locations: ['Larkspur Turf Center'],
        division: division('womens', 7, 'competitive', { ageGroup: 'u10' }),
      },
      {
        name: 'Monday Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Bluebird Softball Complex'],
        division: division('coed', 10, 'rec'),
      },
      {
        name: 'Men Modified Fast-Pitch',
        sport: 'softball',
        locations: ['Bluebird Softball Complex', 'Cottonwood Creek Fields'],
        division: division('mens', 9, 'competitive'),
      },
    ],
  },
  {
    organization: {
      name: 'Lakeshore Sand League',
      slug: 'lakeshore-sand-league',
      cityState: 'Chicago, IL',
    },
    locations: [
      { name: 'Driftwood Beach Courts', address: '2600 Driftwood Shore Dr, Chicago, IL 60614' },
      { name: 'Harbor Point Sand Courts', address: '915 Harbor Point Ave, Evanston, IL 60201' },
    ],
    leagues: [
      {
        name: 'Tuesday Women 2s',
        sport: 'beachVolleyball',
        locations: ['Driftwood Beach Courts'],
        division: division('womens', 2, 'a'),
      },
      {
        name: 'Saturday Coed 6s',
        sport: 'beachVolleyball',
        locations: ['Driftwood Beach Courts', 'Harbor Point Sand Courts'],
        division: division('coed', 6, 'rec'),
      },
      {
        name: 'Competitive Men 4s',
        sport: 'beachVolleyball',
        locations: ['Harbor Point Sand Courts'],
        division: division('mens', 4, 'aa'),
      },
      {
        name: 'Monday Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Driftwood Beach Courts'],
        division: division('coed', 4, 'bb'),
      },
      {
        name: 'Wednesday Reverse Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Harbor Point Sand Courts'],
        division: division('coed', 4, 'b'),
      },
    ],
  },
  {
    organization: {
      name: 'Saguaro Valley Softball',
      slug: 'saguaro-valley-softball',
      cityState: 'Phoenix, AZ',
    },
    locations: [
      { name: 'Saguaro Ridge Park', address: '3180 Saguaro Ridge Rd, Phoenix, AZ 85042' },
      { name: 'Mesquite Flats Diamonds', address: '640 Mesquite Flats Ln, Tempe, AZ 85281' },
    ],
    leagues: [
      {
        name: 'Friday Night Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Saguaro Ridge Park'],
        division: division('coed', 10, 'rec'),
      },
      {
        name: 'Senior 55+ Slow-Pitch',
        sport: 'softball',
        locations: ['Mesquite Flats Diamonds'],
        division: division('coed', 10, 'rec', { ageGroup: 'over55' }),
      },
      {
        name: 'Men D Division Slow-Pitch',
        sport: 'softball',
        locations: ['Saguaro Ridge Park', 'Mesquite Flats Diamonds'],
        division: division('mens', 10, 'rec', { customLevel: 'D' }),
      },
    ],
  },
  {
    organization: {
      name: 'Rockport Sand Volleyball',
      slug: 'rockport-sand-volleyball',
      cityState: 'Rockport, TX',
    },
    locations: [
      { name: 'Rockport Beach Courts', address: '300 Beach Access Rd, Rockport, TX 78382' },
    ],
    leagues: [
      {
        name: 'Wednesday Coed 2s',
        sport: 'beachVolleyball',
        locations: ['Rockport Beach Courts'],
        division: division('coed', 2, 'rec'),
      },
    ],
  },
  {
    organization: {
      name: 'Confluence Sport & Social',
      slug: 'confluence-sport-social',
      cityState: 'Sacramento, CA',
    },
    locations: [
      {
        name: 'American River Sand Courts',
        address: '2150 Riverbend Levee Rd, Sacramento, CA 95833',
      },
      { name: 'Arden Oaks Fields', address: '4810 Arden Hollow Dr, Sacramento, CA 95821' },
      {
        name: 'Bridgeway Softball Complex',
        address: '900 Bridgeway Landing Blvd, West Sacramento, CA 95691',
      },
      {
        name: 'Capitol Grove Turf Center',
        address: '1730 Capitol Grove Way, Sacramento, CA 95814',
      },
      { name: 'Cosumnes Meadow Park', address: '9055 Meadowlark Bend Rd, Elk Grove, CA 95624' },
      { name: 'Delta Breeze Fields', address: '3340 Delta Breeze Way, Sacramento, CA 95834' },
      { name: 'Heron Marsh Fields', address: '5125 Heron Marsh Rd, Sacramento, CA 95823' },
      { name: 'Juniper Glen Diamonds', address: '2860 Juniper Glen Dr, Roseville, CA 95661' },
      { name: 'Lakeshore Cove Sand Courts', address: '8410 Lakeshore Cove Rd, Folsom, CA 95630' },
      { name: 'Mallard Point Park', address: '4475 Mallard Point Ln, Elk Grove, CA 95758' },
      { name: 'Oak Hollow Diamonds', address: '7120 Oak Hollow Ct, Citrus Heights, CA 95610' },
      { name: 'Pocket Bend Sand Courts', address: '6600 Pocket Bend Dr, Sacramento, CA 95831' },
      {
        name: 'Riverside Landing Softball Park',
        address: '1980 Landing Pier Rd, West Sacramento, CA 95605',
      },
      { name: 'Sunrise Ridge Turf', address: '10250 Sunrise Ridge Pkwy, Rancho Cordova, CA 95670' },
    ],
    leagues: [
      {
        name: 'Coed 6v6 Indoor',
        sport: 'soccer',
        locations: ['Arden Oaks Fields'],
        division: division('coed', 6, 'rec'),
      },
      {
        name: 'Coed 7v7 Rec',
        sport: 'soccer',
        locations: ['Capitol Grove Turf Center', 'Heron Marsh Fields'],
        division: division('coed', 7, 'rec'),
      },
      {
        name: 'Coed 9v9 Twilight',
        sport: 'soccer',
        locations: ['Heron Marsh Fields'],
        division: division('coed', 9, 'intermediate'),
      },
      {
        name: 'Coed Slow-Pitch Sundays',
        sport: 'softball',
        locations: ['Bridgeway Softball Complex'],
        division: division('coed', 10, 'rec'),
      },
      {
        name: 'Competitive Coed 6s',
        sport: 'beachVolleyball',
        locations: ['American River Sand Courts'],
        division: division('coed', 6, 'aa'),
      },
      {
        name: 'Competitive Men 2s',
        sport: 'beachVolleyball',
        locations: ['Lakeshore Cove Sand Courts', 'Pocket Bend Sand Courts'],
        division: division('mens', 2, 'open'),
      },
      {
        name: 'Competitive Men Fast-Pitch',
        sport: 'softball',
        locations: ['Oak Hollow Diamonds'],
        division: division('mens', 9, 'competitive'),
      },
      {
        name: 'Friday Night Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Pocket Bend Sand Courts'],
        division: division('coed', 4, 'b'),
      },
      {
        name: 'Intermediate Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Juniper Glen Diamonds', 'Cosumnes Meadow Park'],
        division: division('coed', 10, 'intermediate'),
      },
      {
        name: 'Men 11v11 Competitive',
        sport: 'soccer',
        locations: ['Delta Breeze Fields'],
        division: division('mens', 11, 'competitive'),
      },
      {
        name: 'Men Over-40 7v7',
        sport: 'soccer',
        locations: ['Sunrise Ridge Turf'],
        division: division('mens', 7, 'rec', { ageGroup: 'over40' }),
      },
      {
        name: 'Monday Coed 4s',
        sport: 'beachVolleyball',
        locations: ['American River Sand Courts'],
        division: division('coed', 4, 'bb'),
      },
      {
        name: 'Monday Coed Slow-Pitch',
        sport: 'softball',
        locations: ['Riverside Landing Softball Park'],
        division: division('coed', 10, 'rec'),
      },
      {
        name: 'Reverse Coed 4s',
        sport: 'beachVolleyball',
        locations: ['Lakeshore Cove Sand Courts'],
        division: division('coed', 4, 'rec'),
      },
      {
        name: 'Saturday Coed 6s',
        sport: 'beachVolleyball',
        locations: ['American River Sand Courts', 'Pocket Bend Sand Courts'],
        division: division('coed', 6, 'rec'),
      },
      {
        name: 'Sunday Men Over-50 Slow-Pitch',
        sport: 'softball',
        locations: ['Bridgeway Softball Complex', 'Riverside Landing Softball Park'],
        division: division('mens', 10, 'rec', { ageGroup: 'over50' }),
      },
      {
        name: 'Sunday Women 2s',
        sport: 'beachVolleyball',
        locations: ['Lakeshore Cove Sand Courts'],
        division: division('womens', 2, 'a'),
      },
      {
        name: 'Thursday Coed 2s',
        sport: 'beachVolleyball',
        locations: ['Lakeshore Cove Sand Courts'],
        division: division('coed', 2, 'b'),
      },
      {
        name: 'Thursday Men 4s',
        sport: 'beachVolleyball',
        locations: ['American River Sand Courts'],
        division: division('mens', 4, 'bb'),
      },
      {
        name: 'Tuesday Open Men 2s',
        sport: 'beachVolleyball',
        locations: ['Pocket Bend Sand Courts'],
        division: division('mens', 2, 'open'),
      },
      {
        name: 'U12 Boys Fall Rec',
        sport: 'soccer',
        locations: ['Cosumnes Meadow Park', 'Mallard Point Park'],
        division: division('mens', 9, 'rec', { ageGroup: 'u12' }),
      },
      {
        name: 'Wednesday Women 4s',
        sport: 'beachVolleyball',
        locations: ['Pocket Bend Sand Courts'],
        division: division('womens', 4, 'b'),
      },
      {
        name: 'Women 7v7 Intermediate',
        sport: 'soccer',
        locations: ['Mallard Point Park'],
        division: division('womens', 7, 'intermediate'),
      },
      {
        name: 'Women A 6s',
        sport: 'beachVolleyball',
        locations: ['American River Sand Courts'],
        division: division('womens', 6, 'a'),
      },
      {
        name: 'Women Modified Fast-Pitch',
        sport: 'softball',
        locations: ['Oak Hollow Diamonds'],
        division: division('womens', 9, 'intermediate'),
      },
      {
        name: 'Women Sunday 11v11',
        sport: 'soccer',
        locations: ['Capitol Grove Turf Center'],
        division: division('womens', 11, 'competitive'),
      },
    ],
  },
];

// Never rename or remove an entry: a renamed one is inserted again next to the old.
const DEMO_CUSTOM_LEVELS: readonly {
  organizationSlug: string;
  sport: Sport;
  name: string;
  standardLevel: StandardLevel;
}[] = [
  {
    organizationSlug: 'saguaro-valley-softball',
    sport: 'softball',
    name: 'D',
    standardLevel: 'rec',
  },
];

interface RunSeason {
  organizationSlug: string;
  leagueSlug: string;
  name: string;
  slug: string;
  playersPerSide: number;
  deadlineDaysFromRun: number;
  startDaysFromRun: number;
  endDaysFromRun: number;
  status?: SeasonStatus;
  maxRosterSize?: number;
  maxTeams?: number;
  teamPriceCents?: number;
  playerPriceCents?: number;
}

// Dated from the run, so each new deployment shows four seasons with registration open, one in
// progress, one past its deadline and one past season, two drafts after the open ones, and one that its
// organization's past-due bill keeps a draft.
export const DEMO_RUN_SEASONS: readonly RunSeason[] = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'sunday-reverse-coed-4s',
    name: 'Later season',
    slug: 'later-season',
    playersPerSide: 4,
    deadlineDaysFromRun: 179,
    startDaysFromRun: 193,
    endDaysFromRun: 256,
    status: 'draft',
    teamPriceCents: 40000,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'coed-7v7-rec',
    name: 'Later season',
    slug: 'later-season',
    playersPerSide: 7,
    deadlineDaysFromRun: 175,
    startDaysFromRun: 189,
    endDaysFromRun: 252,
    status: 'draft',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'sunday-reverse-coed-4s',
    name: 'Upcoming season',
    slug: 'upcoming-season',
    playersPerSide: 4,
    deadlineDaysFromRun: 81,
    startDaysFromRun: 95,
    endDaysFromRun: 179,
    maxRosterSize: 6,
    teamPriceCents: 40000,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'coed-7v7-rec',
    name: 'Upcoming season',
    slug: 'upcoming-season',
    playersPerSide: 7,
    deadlineDaysFromRun: 77,
    startDaysFromRun: 91,
    endDaysFromRun: 175,
    playerPriceCents: 6000,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'thursday-night-coed-2s',
    name: 'Upcoming season',
    slug: 'upcoming-season',
    playersPerSide: 2,
    deadlineDaysFromRun: 78,
    startDaysFromRun: 92,
    endDaysFromRun: 176,
    maxTeams: 2,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'sunday-reverse-coed-4s',
    name: 'Current season',
    slug: 'current-season',
    playersPerSide: 4,
    deadlineDaysFromRun: -21,
    startDaysFromRun: -14,
    endDaysFromRun: 56,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'coed-7v7-rec',
    name: 'Next season',
    slug: 'next-season',
    playersPerSide: 7,
    deadlineDaysFromRun: -2,
    startDaysFromRun: 5,
    endDaysFromRun: 89,
    playerPriceCents: 6000,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    leagueSlug: 'coed-7v7-rec',
    name: 'Past season',
    slug: 'past-season',
    playersPerSide: 7,
    deadlineDaysFromRun: -70,
    startDaysFromRun: -63,
    endDaysFromRun: -8,
  },
  {
    organizationSlug: 'rockport-sand-volleyball',
    leagueSlug: 'wednesday-coed-2s',
    name: 'First season',
    slug: 'first-season',
    playersPerSide: 2,
    deadlineDaysFromRun: 60,
    startDaysFromRun: 74,
    endDaysFromRun: 137,
    status: 'draft',
  },
  {
    organizationSlug: 'saguaro-valley-softball',
    leagueSlug: 'friday-night-coed-slow-pitch',
    name: 'Upcoming season',
    slug: 'upcoming-season',
    playersPerSide: 10,
    deadlineDaysFromRun: 83,
    startDaysFromRun: 97,
    endDaysFromRun: 181,
    teamPriceCents: 100000,
  },
];

function runSeason(demo: RunSeason, today: string): NewSeason {
  return {
    name: demo.name,
    slug: demo.slug,
    startDate: addCalendarDays(today, demo.startDaysFromRun),
    endDate: addCalendarDays(today, demo.endDaysFromRun),
    registrationDeadline: addCalendarDays(today, demo.deadlineDaysFromRun),
    playersPerSide: demo.playersPerSide,
    minimumRosterSize: demo.playersPerSide,
    ...(demo.maxRosterSize !== undefined && { maxRosterSize: demo.maxRosterSize }),
    ...(demo.maxTeams !== undefined && { maxTeams: demo.maxTeams }),
    ...(demo.teamPriceCents !== undefined && { teamPriceCents: demo.teamPriceCents }),
    ...(demo.playerPriceCents !== undefined && { playerPriceCents: demo.playerPriceCents }),
    ...(demo.status !== 'draft' && { fees: feesOf(TEST_FEE_SETTINGS) }),
  };
}

interface DemoTournament {
  organizationSlug: string;
  name: string;
  slug: string;
  sport: Sport;
  locations: readonly string[];
  division: Pick<DivisionSeed, 'gender' | 'playersPerSide' | 'level' | 'ageGroup'>;
  startDaysFromRun: number;
  endDaysFromRun: number;
  deadlineDaysFromRun: number;
  maximumTeams: number;
  structure?: Structure;
  bracketType?: BracketType;
  teamPriceCents?: number;
  status: 'draft' | 'published';
}

// Dated from the run. The last one ended the day before, so it shows as ended for a week.
export const DEMO_TOURNAMENTS: readonly DemoTournament[] = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 60,
    endDaysFromRun: 61,
    deadlineDaysFromRun: 53,
    maximumTeams: 16,
    status: 'draft',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 30,
    endDaysFromRun: 31,
    deadlineDaysFromRun: 23,
    maximumTeams: 16,
    teamPriceCents: 8000,
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Gulf Coast King of the Beach',
    slug: 'gulf-coast-king-of-the-beach',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 45,
    endDaysFromRun: 46,
    deadlineDaysFromRun: 38,
    maximumTeams: 4,
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Labor Day Sand Slam',
    slug: 'labor-day-sand-slam',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 4,
    endDaysFromRun: 5,
    deadlineDaysFromRun: -3,
    maximumTeams: 8,
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Fall Pool Play Open',
    slug: 'fall-pool-play-open',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 6,
    endDaysFromRun: 7,
    deadlineDaysFromRun: -3,
    maximumTeams: 8,
    structure: 'pools',
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Harvest Pools Classic',
    slug: 'harvest-pools-classic',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 8,
    endDaysFromRun: 9,
    deadlineDaysFromRun: -3,
    maximumTeams: 8,
    structure: 'pools',
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Double Trouble Doubles',
    slug: 'double-trouble-doubles',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    division: division('coed', 2, 'open'),
    startDaysFromRun: 10,
    endDaysFromRun: 11,
    deadlineDaysFromRun: -3,
    maximumTeams: 8,
    bracketType: 'double',
    status: 'published',
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Bayside Sevens Cup',
    slug: 'bayside-sevens-cup',
    sport: 'soccer',
    locations: ['Bayside Athletic Complex'],
    division: division('coed', 7, 'rec'),
    startDaysFromRun: -2,
    endDaysFromRun: -1,
    deadlineDaysFromRun: -9,
    maximumTeams: 8,
    status: 'published',
  },
];

interface DemoCamp {
  organizationSlug: string;
  name: string;
  slug: string;
  sport: Sport;
  locations: readonly string[];
  minimumAge: number;
  maximumAge: number;
  coachNames?: readonly string[];
  sessions: readonly DemoCampSession[];
  published?: boolean;
}

interface DemoCampSession {
  name: string;
  startDaysFromRun: number;
  lengthDays: number;
  deadlineDaysBeforeStart: number;
  dailyStartTime: string;
  dailyEndTime: string;
  places: number;
  priceCents?: number;
}

const WEEK_OF_MORNINGS = {
  lengthDays: 5,
  deadlineDaysBeforeStart: 3,
  dailyStartTime: '09:00',
  dailyEndTime: '12:00',
  places: 20,
} as const;

export const DEMO_CAMPS: readonly DemoCamp[] = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Junior Beach Volleyball Camp',
    slug: 'junior-beach-volleyball-camp',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    minimumAge: 9,
    maximumAge: 14,
    coachNames: ['Dana Ruiz', 'Priya Nair'],
    sessions: [
      { name: 'Week 1', startDaysFromRun: 14, ...WEEK_OF_MORNINGS },
      { name: 'Week 2', startDaysFromRun: 21, ...WEEK_OF_MORNINGS, priceCents: 12000 },
      { name: 'Week 3', startDaysFromRun: 28, ...WEEK_OF_MORNINGS },
      { name: 'Week 4', startDaysFromRun: 35, ...WEEK_OF_MORNINGS, places: 1 },
    ],
    published: true,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Adult Beach Skills Camp',
    slug: 'adult-beach-skills-camp',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    minimumAge: 18,
    maximumAge: 99,
    sessions: [
      {
        name: 'Week 1',
        startDaysFromRun: 30,
        ...WEEK_OF_MORNINGS,
        deadlineDaysBeforeStart: 7,
        places: 12,
        priceCents: 15000,
      },
    ],
    published: true,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Beach Defense Camp',
    slug: 'beach-defense-camp',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    minimumAge: 18,
    maximumAge: 99,
    sessions: [{ name: 'Week 1', startDaysFromRun: 40, ...WEEK_OF_MORNINGS, places: 1 }],
    published: true,
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Fall Break Camp',
    slug: 'fall-break-camp',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    minimumAge: 10,
    maximumAge: 16,
    sessions: [],
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Softball Fundamentals Camp',
    slug: 'softball-fundamentals-camp',
    sport: 'softball',
    locations: ['Flour Bluff Softball Park'],
    minimumAge: 8,
    maximumAge: 12,
    sessions: [{ name: 'Week 1', startDaysFromRun: -5, ...WEEK_OF_MORNINGS }],
    published: true,
  },
];

async function locationIdsNamed(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  names: readonly string[],
): Promise<Id<'locations'>[] | null> {
  const ids: Id<'locations'>[] = [];
  for (const name of names) {
    const location = await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) =>
        q.eq('organizationId', organizationId).eq('name', name),
      )
      .first();
    if (!location) return null;
    ids.push(location._id);
  }
  return ids;
}

interface DemoTraining {
  organizationSlug: string;
  name: string;
  slug: string;
  sport: Sport;
  locations: readonly string[];
  coachNames: readonly [string, ...string[]];
  seriesPriceCents?: number;
  classPriceCents?: number;
  published: boolean;
  classes: {
    /** Absent for the weekday that `firstDaysFromRun` falls on. */
    weekday?: number;
    firstDaysFromRun: number;
    deadlineDaysFromRun: number;
    startTime: string;
    endTime: string;
    weeks: number;
    placesPerClass: number;
    allowSingleRegistration: boolean;
  };
}

const DEMO_TRAININGS: readonly DemoTraining[] = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Tuesday Serving Clinic',
    slug: 'tuesday-serving-clinic',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    coachNames: ['Dana Ruiz'],
    seriesPriceCents: 12000,
    classPriceCents: 2000,
    published: true,
    classes: {
      weekday: WEEKDAY_NAMES.indexOf('Tuesday'),
      firstDaysFromRun: 14,
      deadlineDaysFromRun: 7,
      startTime: '18:00',
      endTime: '19:00',
      weeks: 8,
      placesPerClass: 12,
      allowSingleRegistration: true,
    },
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Thursday Drop-in Clinic',
    slug: 'thursday-drop-in-clinic',
    sport: 'beachVolleyball',
    locations: ['North Beach Sand Courts'],
    coachNames: ['Marcus Webb', 'Priya Nair'],
    published: true,
    classes: {
      weekday: WEEKDAY_NAMES.indexOf('Thursday'),
      firstDaysFromRun: 14,
      deadlineDaysFromRun: 7,
      startTime: '18:00',
      endTime: '19:00',
      weeks: 4,
      placesPerClass: 1,
      allowSingleRegistration: true,
    },
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Saturday Hitting Clinic',
    slug: 'saturday-hitting-clinic',
    sport: 'softball',
    locations: ['Flour Bluff Softball Park'],
    coachNames: ['Marcus Webb'],
    published: false,
    classes: {
      weekday: WEEKDAY_NAMES.indexOf('Saturday'),
      firstDaysFromRun: 28,
      deadlineDaysFromRun: 21,
      startTime: '09:00',
      endTime: '10:00',
      weeks: 4,
      placesPerClass: 10,
      allowSingleRegistration: false,
    },
  },
  {
    organizationSlug: 'gulf-coast-sport-social',
    name: 'Footwork Clinic',
    slug: 'footwork-clinic',
    sport: 'soccer',
    locations: ['Bayside Athletic Complex'],
    coachNames: ['Priya Nair'],
    published: true,
    classes: {
      firstDaysFromRun: -22,
      deadlineDaysFromRun: -23,
      startTime: '18:00',
      endTime: '19:00',
      weeks: 4,
      placesPerClass: 14,
      allowSingleRegistration: false,
    },
  },
];

async function insertCoaches(
  ctx: MutationCtx,
  programId: Id<'programs'>,
  names: readonly string[],
): Promise<void> {
  const program = await ctx.db.get('programs', programId);
  for (const name of names) await insertCoach(ctx, program!, name);
}

async function ensureTraining(ctx: MutationCtx, demo: DemoTraining): Promise<boolean> {
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization || (await programSlugTaken(ctx, organization._id, demo.slug))) return false;
  const locationIds = await locationIdsNamed(ctx, organization._id, demo.locations);
  if (!locationIds) return false;
  const [coachName, ...otherCoaches] = demo.coachNames;
  const trainingId = await insertDraftTraining(ctx, organization._id, {
    name: demo.name,
    slug: demo.slug,
    sport: demo.sport,
    locationIds,
    coachName,
    ...(demo.seriesPriceCents !== undefined && { seriesPriceCents: demo.seriesPriceCents }),
    ...(demo.classPriceCents !== undefined && { classPriceCents: demo.classPriceCents }),
  });
  const training = await ctx.db.get('trainings', trainingId);
  await insertCoaches(ctx, training!.programId, otherCoaches);
  return true;
}

/** Schedules classes only for a program that has none, so a second run changes nothing. */
async function ensureTrainingClasses(
  ctx: MutationCtx,
  demo: DemoTraining,
  today: string,
): Promise<number> {
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization) return 0;
  const found = await findTrainingBySlugs(ctx, organization, demo.slug);
  if (!found) return 0;
  if (found.training.pattern !== undefined) return 0;
  const earliest = addCalendarDays(today, demo.classes.firstDaysFromRun);
  const weekday = demo.classes.weekday ?? weekdayOf(earliest);
  const firstDate = addCalendarDays(earliest, (weekday - weekdayOf(earliest) + 7) % 7);
  return insertTrainingClasses(ctx, found.training, {
    weekday,
    startTime: demo.classes.startTime,
    endTime: demo.classes.endTime,
    firstDate,
    weeks: demo.classes.weeks,
    placesPerClass: demo.classes.placesPerClass,
    registrationDeadline: addCalendarDays(today, demo.classes.deadlineDaysFromRun),
    allowSingleRegistration: demo.classes.allowSingleRegistration,
  });
}

async function ensureCamp(ctx: MutationCtx, demo: DemoCamp): Promise<boolean> {
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization || (await programSlugTaken(ctx, organization._id, demo.slug))) return false;
  const locationIds = await locationIdsNamed(ctx, organization._id, demo.locations);
  if (!locationIds) return false;
  const campId = await insertDraftCamp(ctx, organization._id, {
    name: demo.name,
    slug: demo.slug,
    sport: demo.sport,
    locationIds,
    minimumAge: demo.minimumAge,
    maximumAge: demo.maximumAge,
  });
  const camp = await ctx.db.get('camps', campId);
  await insertCoaches(ctx, camp!.programId, demo.coachNames ?? []);
  return true;
}

/** Adds the sessions the camp lacks by name, so a second run adds none. */
async function ensureCampSessions(
  ctx: MutationCtx,
  demo: DemoCamp,
  today: string,
): Promise<number> {
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization) return 0;
  const found = await findCampBySlugs(ctx, organization, demo.slug);
  if (!found) return 0;
  const existing = await ctx.db
    .query('campSessions')
    .withIndex('by_campId_and_startDate', (q) => q.eq('campId', found.camp._id))
    .take(CAMP_SESSIONS_LIMIT);
  let inserted = 0;
  for (const session of demo.sessions) {
    if (existing.some((row) => row.name === session.name)) continue;
    const startDate = addCalendarDays(today, session.startDaysFromRun);
    await insertCampSession(ctx, found.camp, {
      name: session.name,
      startDate,
      endDate: addCalendarDays(startDate, session.lengthDays - 1),
      dailyStartTime: session.dailyStartTime,
      dailyEndTime: session.dailyEndTime,
      places: session.places,
      registrationDeadline: addCalendarDays(startDate, -session.deadlineDaysBeforeStart),
      priceCents: session.priceCents,
    });
    inserted++;
  }
  return inserted;
}

async function ensureCampPublished(ctx: MutationCtx, demo: DemoCamp): Promise<void> {
  if (!demo.published) return;
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization) return;
  const found = await findCampBySlugs(ctx, organization, demo.slug);
  if (!found || found.camp.sessionCount === 0) return;
  await publishCamp(ctx, found.camp, feesOf(TEST_FEE_SETTINGS));
}

async function ensureTrainingPublished(ctx: MutationCtx, demo: DemoTraining): Promise<void> {
  if (!demo.published) return;
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization) return;
  const found = await findTrainingBySlugs(ctx, organization, demo.slug);
  if (!found || !(await hasScheduledClass(ctx, found.training._id))) return;
  await publishTraining(ctx, found.training, feesOf(TEST_FEE_SETTINGS));
}

/** Archived through the same writer as an owner's press. Restored on a kept deployment, it stays restored. */
export const DEMO_ARCHIVED_TOURNAMENT: DemoTournament = {
  organizationSlug: 'gulf-coast-sport-social',
  name: 'Spring Break Doubles',
  slug: 'spring-break-doubles',
  sport: 'beachVolleyball',
  locations: ['North Beach Sand Courts'],
  division: division('coed', 2, 'open'),
  startDaysFromRun: -200,
  endDaysFromRun: -199,
  deadlineDaysFromRun: -207,
  maximumTeams: 16,
  status: 'published',
};

async function ensureArchivedTournament(ctx: MutationCtx, today: string): Promise<boolean> {
  const { organizationSlug, slug } = DEMO_ARCHIVED_TOURNAMENT;
  if (!(await ensureTournament(ctx, DEMO_ARCHIVED_TOURNAMENT, today))) return false;
  const organization = (await organizationBySlug(ctx, organizationSlug))!;
  const program = await ctx.db
    .query('programs')
    .withIndex('by_organizationId_and_slug', (q) =>
      q.eq('organizationId', organization._id).eq('slug', slug),
    )
    .unique();
  await archiveProgram(ctx, program!);
  return true;
}

async function ensureTournament(
  ctx: MutationCtx,
  demo: DemoTournament,
  today: string,
): Promise<boolean> {
  const organization = await organizationBySlug(ctx, demo.organizationSlug);
  if (!organization || (await programSlugTaken(ctx, organization._id, demo.slug))) return false;
  const locationIds = await locationIdsNamed(ctx, organization._id, demo.locations);
  if (!locationIds) return false;
  const tournamentId = await insertDraftTournament(ctx, organization._id, {
    name: demo.name,
    slug: demo.slug,
    sport: demo.sport,
    locationIds,
    division: demo.division,
    startDate: addCalendarDays(today, demo.startDaysFromRun),
    endDate: addCalendarDays(today, demo.endDaysFromRun),
    registrationDeadline: addCalendarDays(today, demo.deadlineDaysFromRun),
    maximumTeams: demo.maximumTeams,
    ...(demo.structure && { structure: demo.structure }),
    ...(demo.bracketType && { bracketType: demo.bracketType }),
    ...(demo.teamPriceCents !== undefined && { teamPriceCents: demo.teamPriceCents }),
  });
  if (demo.status === 'published') {
    await publishTournament(
      ctx,
      (await ctx.db.get('tournaments', tournamentId))!,
      feesOf(TEST_FEE_SETTINGS),
    );
  }
  return true;
}

const resultValidator = v.object({
  organizations: v.number(),
  locations: v.number(),
  customLevels: v.number(),
  leagues: v.number(),
  seasons: v.number(),
  tournaments: v.number(),
  camps: v.number(),
  campSessions: v.number(),
  trainings: v.number(),
  trainingClasses: v.number(),
  connectedAccounts: v.number(),
  platformBills: v.number(),
});

// Refuses to write on production, even when run from the dashboard or the CLI.
function assertPreviewDeployment(): void {
  if (env.PREVIEW_ORIGIN_PATTERN !== PREVIEW_ORIGIN_PATTERN) {
    throw new Error(
      'seed:demo refused: PREVIEW_ORIGIN_PATTERN on this deployment is not the preview origin ' +
        'pattern of convex/lib/previewOrigin.ts, so this is not a preview or staging deployment',
    );
  }
}

async function ensureOrganization(
  ctx: MutationCtx,
  tenant: Tenant,
): Promise<{ id: Id<'organizations'>; inserted: boolean }> {
  const existing = await ctx.db
    .query('organizations')
    .withIndex('by_slug', (q) => q.eq('slug', tenant.organization.slug))
    .unique();
  if (existing) return { id: existing._id, inserted: false };
  const id = await insertTenant(ctx, {
    organization: tenant.organization,
    locations: [],
    leagues: [],
  });
  return { id, inserted: true };
}

async function findLeagueByName(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  name: string,
): Promise<Doc<'leagues'> | null> {
  return ctx.db
    .query('leagues')
    .withIndex('by_organizationId_and_name', (q) =>
      q.eq('organizationId', organizationId).eq('name', name),
    )
    .first();
}

async function ensureCustomLevels(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  organizationSlug: string,
): Promise<number> {
  let inserted = 0;
  for (const level of DEMO_CUSTOM_LEVELS) {
    if (level.organizationSlug !== organizationSlug) continue;
    if (await findCustomLevel(ctx, organizationId, level.sport, level.name)) continue;
    await insertCustomLevel(ctx, organizationId, level);
    inserted++;
  }
  return inserted;
}

async function insertDemoConnectedAccounts(ctx: MutationCtx): Promise<number> {
  let inserted = 0;
  for (const { organizationSlug, account } of DEMO_CONNECTED_ACCOUNTS) {
    const organization = await organizationBySlug(ctx, organizationSlug);
    if (!organization || (await connectedAccountOf(ctx, organization._id))) continue;
    const now = Date.now();
    await ctx.db.insert('connectedAccounts', {
      organizationId: organization._id,
      stripeAccountId: account.id,
      contactEmail: DEMO_ACCOUNTS.owner.email,
      status: account.cardPaymentsActive ? 'active' : 'restricted',
      requirementsDue: account.requirementsDue,
      linkAttempts: 1,
      checkedAt: now,
      checkFailed: false,
      updatedAt: now,
    });
    inserted++;
  }
  return inserted;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** With no hosted link, because it would lead nowhere. */
const DEMO_PLATFORM_BILLS = [
  {
    organizationSlug: 'gulf-coast-sport-social',
    stripeInvoiceId: 'in_demo_gulf_coast',
    paid: true,
  },
  {
    organizationSlug: 'rockport-sand-volleyball',
    stripeInvoiceId: 'in_demo_rockport',
    paid: false,
  },
] as const;
const DEMO_PLATFORM_BILL_CENTS = 1_200;

/** Bills each organization for the month before, once. An unpaid bill was due yesterday. */
async function insertDemoPlatformBills(ctx: MutationCtx): Promise<number> {
  const now = Date.now();
  let inserted = 0;
  for (const { organizationSlug, stripeInvoiceId, paid } of DEMO_PLATFORM_BILLS) {
    const organization = await organizationBySlug(ctx, organizationSlug);
    const account = organization && (await connectedAccountOf(ctx, organization._id));
    if (!account?.stripeAccountId) continue;
    const { organizationId, stripeAccountId } = account;
    const seeded = await ctx.db
      .query('platformBills')
      .withIndex('by_organizationId_and_period', (q) => q.eq('organizationId', organizationId))
      .first();
    if (seeded) continue;
    const platformBillId = await insertDraftBill(ctx, {
      organizationId,
      period: periodBefore(now),
      stripeAccountId,
      amountCents: DEMO_PLATFORM_BILL_CENTS,
    });
    await storeInvoiceId(ctx, platformBillId, stripeInvoiceId);
    const invoice = {
      id: stripeInvoiceId,
      stripeAccountId,
      currency: PAYMENT_CURRENCY,
      total: DEMO_PLATFORM_BILL_CENTS,
      hostedInvoiceUrl: null,
      paymentProcessing: false,
    };
    if (paid) {
      await applyInvoice(ctx, platformBillId, { ...invoice, status: 'paid', dueAt: null });
    } else {
      const dueAt = now - DAY_MS;
      const open = { ...invoice, status: 'open' as const, dueAt };
      await applyInvoice(ctx, platformBillId, open, dueAt - BILL_DAYS_UNTIL_DUE * DAY_MS);
      await applyCheckedInvoice(ctx, platformBillId, open);
    }
    inserted++;
  }
  return inserted;
}

export const insertDemoData = internalMutation({
  args: {},
  returns: resultValidator,
  handler: async (ctx) => {
    assertPreviewDeployment();
    const inserted = {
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
    };
    for (const tenant of DEMO) {
      const organization = await ensureOrganization(ctx, tenant);
      const organizationId = organization.id;
      if (organization.inserted) inserted.organizations++;

      for (const location of tenant.locations) {
        const existing = await ctx.db
          .query('locations')
          .withIndex('by_organizationId_and_name', (q) =>
            q.eq('organizationId', organizationId).eq('name', location.name),
          )
          .first();
        if (existing) continue;
        await insertLocation(ctx, organizationId, location);
        inserted.locations++;
      }

      inserted.customLevels += await ensureCustomLevels(
        ctx,
        organizationId,
        tenant.organization.slug,
      );

      for (const league of tenant.leagues) {
        if (await findLeagueByName(ctx, organizationId, league.name)) continue;
        await insertLeague(ctx, organizationId, league);
        inserted.leagues++;
      }
    }

    const today = dateAtUtcMinus12(Date.now());
    for (const demo of DEMO_RUN_SEASONS) {
      // A league is missing when a slug collision gave it another slug.
      const found = await findLeagueBySlugs(ctx, {
        orgSlug: demo.organizationSlug,
        leagueSlug: demo.leagueSlug,
      });
      if (!found) continue;
      if (await seasonSlugTaken(ctx, found.league._id, demo.slug)) continue;
      await insertSeason(ctx, found.league, runSeason(demo, today), demo.status ?? 'published');
      inserted.seasons++;
    }
    for (const demo of DEMO_TOURNAMENTS) {
      if (await ensureTournament(ctx, demo, today)) inserted.tournaments++;
    }
    if (await ensureArchivedTournament(ctx, today)) inserted.tournaments++;
    for (const demo of DEMO_CAMPS) {
      if (await ensureCamp(ctx, demo)) inserted.camps++;
      inserted.campSessions += await ensureCampSessions(ctx, demo, today);
      await ensureCampPublished(ctx, demo);
    }
    for (const demo of DEMO_TRAININGS) {
      if (await ensureTraining(ctx, demo)) inserted.trainings++;
      inserted.trainingClasses += await ensureTrainingClasses(ctx, demo, today);
      await ensureTrainingPublished(ctx, demo);
    }
    inserted.connectedAccounts = await insertDemoConnectedAccounts(ctx);
    inserted.platformBills = await insertDemoPlatformBills(ctx);
    return inserted;
  },
});

/** The reserved, non-routable domain (RFC 2606) of every demo account address. */
export const DEMO_ACCOUNT_DOMAIN = 'demo.omni-league.test';

const accountKeyValidator = v.union(
  v.literal('owner'),
  v.literal('admin'),
  v.literal('organizer'),
  v.literal('coach'),
  v.literal('player'),
  v.literal('captain'),
  v.literal('guardian'),
);

type AccountKey = Infer<typeof accountKeyValidator>;

/** The organizations that `owner@` owns and `admin@` administers, each with a state worth seeing. */
const STAFFED_ORGANIZATIONS = [
  'gulf-coast-sport-social',
  'port-aransas-beach-volleyball-club',
  // The organization where the custom division level "D" (Rec) shows.
  'saguaro-valley-softball',
  // The organization with exactly one location, which the create-league form preselects.
  'rockport-sand-volleyball',
] as const;

const inEveryStaffedOrganization = (role: 'owner' | 'admin'): DemoMembership[] =>
  STAFFED_ORGANIZATIONS.map((organizationSlug) => ({ organizationSlug, role, leagueSlugs: [] }));

interface DemoMembership {
  organizationSlug: string;
  role: Role;
  leagueSlugs: readonly string[];
  tournamentSlugs?: readonly string[];
  /** Camps and training programs the account coaches, whether or not it manages them. */
  coaches?: readonly { type: 'camp' | 'training'; slug: string }[];
}

/**
 * One per role, all with the password in `DEMO_ACCOUNT_PASSWORD`. An address is the account's
 * identity, so it is never renamed: a second run on kept data would make a second account. A plain
 * value, not a Convex function, so it adds nothing to the API.
 */
export const DEMO_ACCOUNTS: Readonly<
  Record<AccountKey, { email: string; name: string; memberships: readonly DemoMembership[] }>
> = {
  owner: {
    email: `owner@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Demo Owner',
    memberships: inEveryStaffedOrganization('owner'),
  },
  admin: {
    email: `admin@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Demo Admin',
    memberships: inEveryStaffedOrganization('admin'),
  },
  organizer: {
    email: `organizer@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Demo Organizer',
    memberships: [
      {
        organizationSlug: 'gulf-coast-sport-social',
        role: 'assigned',
        leagueSlugs: ['sunday-reverse-coed-4s'],
        tournamentSlugs: ['gulf-coast-beach-open'],
      },
    ],
  },
  coach: {
    email: `coach@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Demo Coach',
    memberships: [
      {
        organizationSlug: 'gulf-coast-sport-social',
        role: 'assigned',
        leagueSlugs: [],
        coaches: [
          { type: 'camp', slug: 'junior-beach-volleyball-camp' },
          { type: 'camp', slug: 'fall-break-camp' },
          { type: 'training', slug: 'thursday-drop-in-clinic' },
        ],
      },
    ],
  },
  player: { email: `player@${DEMO_ACCOUNT_DOMAIN}`, name: 'Demo Player', memberships: [] },
  captain: { email: `captain@${DEMO_ACCOUNT_DOMAIN}`, name: 'Demo Captain', memberships: [] },
  guardian: { email: `guardian@${DEMO_ACCOUNT_DOMAIN}`, name: 'Demo Guardian', memberships: [] },
};

const ACCOUNT_KEYS = [
  'owner',
  'admin',
  'organizer',
  'coach',
  'player',
  'captain',
  'guardian',
] as const;

export const DEMO_TEAM_SEASON = {
  orgSlug: 'gulf-coast-sport-social',
  leagueSlug: 'sunday-reverse-coed-4s',
  seasonSlug: 'upcoming-season',
} as const;

export const DEMO_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'gulf-coast-beach-open',
} as const;

/**
 * Fictional captains, signed up with a random password that is discarded, so nobody can sign in as
 * them. An address is the captain's identity, so an entry is never renamed or removed.
 */
export const DEMO_CAPTAINS = [
  { email: `maya.chen@${DEMO_ACCOUNT_DOMAIN}`, name: 'Maya Chen' },
  { email: `jordan.reyes@${DEMO_ACCOUNT_DOMAIN}`, name: 'Jordan Reyes' },
  { email: `priya.patel@${DEMO_ACCOUNT_DOMAIN}`, name: 'Priya Patel' },
] as const;

/**
 * Fictional free agents, waiting in `DEMO_TEAM_SEASON` and signed up as the captains are. An address is
 * the person's identity, so an entry is never renamed or removed.
 */
export const DEMO_FREE_AGENT_PEOPLE = [
  { email: `sam.okoye@${DEMO_ACCOUNT_DOMAIN}`, name: 'Sam Okoye' },
  { email: `lena.ortiz@${DEMO_ACCOUNT_DOMAIN}`, name: 'Lena Ortiz' },
  { email: `theo.grant@${DEMO_ACCOUNT_DOMAIN}`, name: 'Theo Grant' },
] as const;

/**
 * A fictional free agent already placed on a demo team, signed up as the captains are. It is inserted
 * placed, with its roster entry, so the seed never patches a waiting free agent.
 */
const DEMO_PLACED_FREE_AGENT = {
  email: `nia.brooks@${DEMO_ACCOUNT_DOMAIN}`,
  name: 'Nia Brooks',
  teamName: 'Dig Dynasty',
} as const;

/** Charges a player price and no team price. */
const DEMO_PLAYER_PRICED_SEASON = {
  orgSlug: 'gulf-coast-sport-social',
  leagueSlug: 'coed-7v7-rec',
  seasonSlug: 'upcoming-season',
} as const;

/** Fictional free agents who have paid their season's player price, signed up as the captains are. */
const DEMO_PAID_FREE_AGENTS = [
  {
    email: `elle.marsh@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Elle Marsh',
    sessionId: 'cs_demo_elle_marsh',
    paymentIntentId: 'pi_demo_elle_marsh',
    // player@ owes the price there, so admin@ can place one of the two.
    season: DEMO_PLAYER_PRICED_SEASON,
  },
  {
    email: `owen.blake@${DEMO_ACCOUNT_DOMAIN}`,
    name: 'Owen Blake',
    sessionId: 'cs_demo_owen_blake',
    paymentIntentId: 'pi_demo_owen_blake',
    // Registration has closed there, so admin@ sees a refund owed.
    season: { ...DEMO_PLAYER_PRICED_SEASON, seasonSlug: 'next-season' },
  },
] as const;

/**
 * A fictional player removed from a demo team by its captain, signed up as the captains are. The entry
 * is kept with status `removed`, so it shows in the data and not on the roster.
 */
const DEMO_REMOVED_PLAYER = {
  email: `rio.santos@${DEMO_ACCOUNT_DOMAIN}`,
  name: 'Rio Santos',
  teamName: 'Net Results',
} as const;

/** The second player of each `DEMO_BRACKET_TEAMS` team beyond the two already in the demo data, signed up as the captains are. */
const DEMO_BRACKET_PARTNERS = [
  { email: `kai.mendoza@${DEMO_ACCOUNT_DOMAIN}`, name: 'Kai Mendoza' },
  { email: `zoe.hartley@${DEMO_ACCOUNT_DOMAIN}`, name: 'Zoe Hartley' },
  { email: `omar.haddad@${DEMO_ACCOUNT_DOMAIN}`, name: 'Omar Haddad' },
  { email: `ines.costa@${DEMO_ACCOUNT_DOMAIN}`, name: 'Ines Costa' },
] as const;

/** The second player of the last four `DEMO_POOL_TEAMS`, beside `DEMO_BRACKET_PARTNERS` for the first four, signed up as the captains are. */
const DEMO_POOL_PARTNERS = [
  { email: `abby.lund@${DEMO_ACCOUNT_DOMAIN}`, name: 'Abby Lund' },
  { email: `marcus.webb@${DEMO_ACCOUNT_DOMAIN}`, name: 'Marcus Webb' },
  { email: `tara.nguyen@${DEMO_ACCOUNT_DOMAIN}`, name: 'Tara Nguyen' },
  { email: `dev.kapoor@${DEMO_ACCOUNT_DOMAIN}`, name: 'Dev Kapoor' },
] as const;

/** The captain of `DEMO_PAID_TEAM`, signed up as the captains are. */
const DEMO_PAID_TEAM_CAPTAIN = {
  email: `rosa.delgado@${DEMO_ACCOUNT_DOMAIN}`,
  name: 'Rosa Delgado',
} as const;

/** The second player of a `DEMO_FULL_SEASON` team, in no other team of the season, signed up as the captains are. Its other team keeps only its captain. */
const DEMO_FULL_SEASON_PARTNER = {
  email: `ivy.lang@${DEMO_ACCOUNT_DOMAIN}`,
  name: 'Ivy Lang',
  teamName: 'Pair of Aces',
} as const;

/** The second player of Sunburnt in `DEMO_SCHEDULE`, on no other team, signed up as the captains are. */
const DEMO_SCHEDULE_PLAYER = {
  email: `remy.castillo@${DEMO_ACCOUNT_DOMAIN}`,
  name: 'Remy Castillo',
} as const;

const FICTIONAL_PEOPLE: readonly { email: string; name: string }[] = [
  ...DEMO_CAPTAINS,
  ...DEMO_FREE_AGENT_PEOPLE,
  DEMO_PLACED_FREE_AGENT,
  ...DEMO_PAID_FREE_AGENTS,
  DEMO_REMOVED_PLAYER,
  ...DEMO_BRACKET_PARTNERS,
  ...DEMO_POOL_PARTNERS,
  DEMO_PAID_TEAM_CAPTAIN,
  DEMO_FULL_SEASON_PARTNER,
  DEMO_SCHEDULE_PLAYER,
];

/** player@ waits in another season than its team's, so the one-place rule holds. */
export const DEMO_FREE_AGENTS: readonly {
  email: string;
  season: { orgSlug: string; leagueSlug: string; seasonSlug: string };
}[] = [
  ...DEMO_FREE_AGENT_PEOPLE.map(({ email }) => ({ email, season: DEMO_TEAM_SEASON })),
  { email: `player@${DEMO_ACCOUNT_DOMAIN}`, season: DEMO_PLAYER_PRICED_SEASON },
  ...DEMO_PAID_FREE_AGENTS.map(({ email, season }) => ({ email, season })),
  {
    email: `player@${DEMO_ACCOUNT_DOMAIN}`,
    season: {
      orgSlug: 'gulf-coast-sport-social',
      leagueSlug: 'coed-7v7-rec',
      seasonSlug: 'past-season',
    },
  },
];

/** Its demo teams fill its `maxTeams`, so it shows a full season. */
export const DEMO_FULL_SEASON = {
  orgSlug: 'gulf-coast-sport-social',
  leagueSlug: 'thursday-night-coed-2s',
  seasonSlug: 'upcoming-season',
} as const;

/** Each team is inserted by name in `DEMO_FULL_SEASON`, once its captain's account exists. */
export const DEMO_FULL_SEASON_TEAMS: readonly { name: string; captainEmail: string }[] = [
  { name: 'Pair of Aces', captainEmail: DEMO_CAPTAINS[0].email },
  { name: 'Two Tall', captainEmail: DEMO_CAPTAINS[1].email },
];

/** Joins `DEMO_FULL_SEASON`'s waitlist once the season is full, inserted by team name once its captain's account exists. */
export const DEMO_WAITLIST_ENTRY = {
  teamName: 'Late Lobsters',
  captainEmail: DEMO_CAPTAINS[2].email,
} as const;

/** Each team is inserted by name in `DEMO_TOURNAMENT`, once its captain's account exists. player@ captains Sand Crabs, so the player account has a tournament team under Your teams. */
export const DEMO_TOURNAMENT_TEAMS: readonly { name: string; captainEmail: string }[] = [
  { name: 'Sand Crabs', captainEmail: `player@${DEMO_ACCOUNT_DOMAIN}` },
  { name: 'Beach Bombers', captainEmail: DEMO_CAPTAINS[0].email },
  { name: 'Set Point', captainEmail: DEMO_CAPTAINS[1].email },
  { name: 'Spike Squad', captainEmail: DEMO_CAPTAINS[2].email },
];

/** Its demo teams fill its `maximumTeams`, so it shows a full tournament. */
export const DEMO_FULL_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'gulf-coast-king-of-the-beach',
} as const;

/** Each team is inserted by name in `DEMO_FULL_TOURNAMENT`, once its captain's account exists. */
export const DEMO_FULL_TOURNAMENT_TEAMS: readonly { name: string; captainEmail: string }[] = [
  { name: 'Salt & Spike', captainEmail: DEMO_CAPTAINS[0].email },
  { name: 'Dune Divers', captainEmail: DEMO_CAPTAINS[1].email },
  { name: 'Pepper Party', captainEmail: DEMO_CAPTAINS[2].email },
  { name: 'Tide Turners', captainEmail: DEMO_FREE_AGENT_PEOPLE[0].email },
];

/** Joins `DEMO_FULL_TOURNAMENT`'s waitlist once the tournament is full, inserted by team name once its captain's account exists. */
export const DEMO_TOURNAMENT_WAITLIST_ENTRY = {
  teamName: 'Sunrise Setters',
  captainEmail: DEMO_FREE_AGENT_PEOPLE[1].email,
} as const;

/** Registration is closed, so its teams are confirmed with two players each and its bracket exists. */
export const DEMO_BRACKET_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'labor-day-sand-slam',
} as const;

/** The two games the first round plays, so the semifinals are filled: seed 4 beats 5, and seed 6 beats 3. */
const DEMO_BRACKET_RESULTS: readonly { slot: number; score: Score }[] = [
  { slot: 2, score: { kind: 'sets', sets: [{ a: 21, b: 15 }] } },
  { slot: 4, score: { kind: 'sets', sets: [{ a: 18, b: 21 }] } },
];

/** Half of each pool's games are played: its first round and the first game of its second, scored from the game's first team. */
const DEMO_POOL_RESULTS: readonly { pool: 'A' | 'B'; round: number; slot: number; score: Score }[] =
  [
    { pool: 'A', round: 1, slot: 1, score: { kind: 'sets', sets: [{ a: 21, b: 15 }] } },
    { pool: 'A', round: 1, slot: 2, score: { kind: 'sets', sets: [{ a: 18, b: 21 }] } },
    { pool: 'A', round: 2, slot: 1, score: { kind: 'sets', sets: [{ a: 21, b: 12 }] } },
    { pool: 'B', round: 1, slot: 1, score: { kind: 'sets', sets: [{ a: 21, b: 19 }] } },
    { pool: 'B', round: 1, slot: 2, score: { kind: 'sets', sets: [{ a: 15, b: 21 }] } },
    { pool: 'B', round: 2, slot: 1, score: { kind: 'sets', sets: [{ a: 21, b: 17 }] } },
  ];

/**
 * Shoreline Smash's captain has reported the score of the second semifinal, Shoreline Smash v Wave Riders, so it reads Reported
 * on the organizer's page. The first semifinal, which player@'s Sand Crabs plays, has no report.
 */
const DEMO_BRACKET_REPORT = {
  round: 2,
  slot: 2,
  teamName: 'Shoreline Smash',
  captainEmail: DEMO_CAPTAINS[1].email,
  score: { kind: 'sets', sets: [{ a: 21, b: 17 }] } satisfies Score,
} as const;

/**
 * Registration is closed, so its teams are confirmed with two players each and its double-elimination bracket exists.
 * Winners round 1 plays as in the Labor Day Sand Slam (`DEMO_BRACKET_RESULTS`), so both losers meet in losers round 1.
 */
export const DEMO_DOUBLE_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'double-trouble-doubles',
} as const;

/** Every pool game of the Harvest Pools Classic has a confirmed result, scored for the winner and the loser by name. */
const DEMO_HARVEST_RESULTS: readonly { winner: string; loser: string; points: [number, number] }[] =
  [
    { winner: 'Pelican Point', loser: 'Low Tide', points: [21, 12] },
    { winner: 'Pelican Point', loser: 'Salt Marsh', points: [21, 15] },
    { winner: 'Low Tide', loser: 'Salt Marsh', points: [21, 9] },
    { winner: 'Sea Oats', loser: 'Boardwalk Bumps', points: [21, 18] },
    { winner: 'Sea Oats', loser: 'Sunset Sets', points: [21, 14] },
    { winner: 'Sunset Sets', loser: 'Boardwalk Bumps', points: [21, 19] },
  ];

/**
 * Reef Breakers' captain has reported the score of the last game of Pool A, Reef Breakers v Shell Shock, so it reads Reported
 * on the organizer's page and the standings do not count it. player@'s Sandbar Six does not play it.
 */
const DEMO_POOL_REPORT = {
  pool: 'A',
  round: 3,
  slot: 2,
  teamName: 'Reef Breakers',
  captainEmail: DEMO_FREE_AGENT_PEOPLE[1].email,
  score: { kind: 'sets', sets: [{ a: 21, b: 17 }] } satisfies Score,
} as const;

/** Each team is inserted by name in `DEMO_BRACKET_TOURNAMENT`, in seed order, once both players' accounts exist. */
export const DEMO_BRACKET_TEAMS: readonly {
  name: string;
  captainEmail: string;
  partnerEmail: string;
}[] = [
  {
    name: 'Sun Chasers',
    captainEmail: DEMO_CAPTAINS[0].email,
    partnerEmail: DEMO_PLACED_FREE_AGENT.email,
  },
  {
    name: 'Shoreline Smash',
    captainEmail: DEMO_CAPTAINS[1].email,
    partnerEmail: DEMO_REMOVED_PLAYER.email,
  },
  {
    name: 'Coastal Crush',
    captainEmail: DEMO_CAPTAINS[2].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[0].email,
  },
  {
    name: 'Sand Crabs',
    captainEmail: `player@${DEMO_ACCOUNT_DOMAIN}`,
    partnerEmail: DEMO_BRACKET_PARTNERS[1].email,
  },
  {
    name: 'Riptide',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[1].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[2].email,
  },
  {
    name: 'Wave Riders',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[2].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[3].email,
  },
];

/** Registration is closed, so its teams are confirmed with two players each, split into 2 pools of 4 with their games. */
export const DEMO_POOL_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'fall-pool-play-open',
} as const;

const DEMO_POOL_COUNT = 2;

/**
 * Each team is inserted by name in `DEMO_POOL_TOURNAMENT`, in seed order, once both players' accounts exist.
 * player@ captains Sandbar Six, which has two pool games to report: round 2 against Shell Shock and round 3 against Tidal Wave.
 */
export const DEMO_POOL_TEAMS: readonly {
  name: string;
  captainEmail: string;
  partnerEmail: string;
}[] = [
  {
    name: 'Tidal Wave',
    captainEmail: DEMO_CAPTAINS[0].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[0].email,
  },
  {
    name: 'Dune Runners',
    captainEmail: DEMO_CAPTAINS[1].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[1].email,
  },
  {
    name: 'Gull Force',
    captainEmail: DEMO_CAPTAINS[2].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[2].email,
  },
  {
    name: 'Sandbar Six',
    captainEmail: `player@${DEMO_ACCOUNT_DOMAIN}`,
    partnerEmail: DEMO_BRACKET_PARTNERS[3].email,
  },
  {
    name: 'Reef Breakers',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[1].email,
    partnerEmail: DEMO_POOL_PARTNERS[0].email,
  },
  {
    name: 'Driftwood',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[2].email,
    partnerEmail: DEMO_POOL_PARTNERS[1].email,
  },
  {
    name: 'Kelp Crushers',
    captainEmail: DEMO_PLACED_FREE_AGENT.email,
    partnerEmail: DEMO_POOL_PARTNERS[2].email,
  },
  {
    name: 'Shell Shock',
    captainEmail: DEMO_REMOVED_PLAYER.email,
    partnerEmail: DEMO_POOL_PARTNERS[3].email,
  },
];

/** Registration is closed and every pool game has a confirmed result, so its bracket is created from the pools. */
export const DEMO_HARVEST_TOURNAMENT = {
  orgSlug: 'gulf-coast-sport-social',
  tournamentSlug: 'harvest-pools-classic',
} as const;

const DEMO_HARVEST_ADVANCE = 2;

/**
 * Each team is inserted by name in `DEMO_HARVEST_TOURNAMENT`, in seed order, once both players' accounts exist.
 * The people are those of `DEMO_POOL_TEAMS` beyond player@, so player@'s team page lists the Fall Pool Play Open games only.
 */
export const DEMO_HARVEST_TEAMS: readonly {
  name: string;
  captainEmail: string;
  partnerEmail: string;
}[] = [
  {
    name: 'Pelican Point',
    captainEmail: DEMO_CAPTAINS[0].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[0].email,
  },
  {
    name: 'Sea Oats',
    captainEmail: DEMO_CAPTAINS[1].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[1].email,
  },
  {
    name: 'Boardwalk Bumps',
    captainEmail: DEMO_CAPTAINS[2].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[2].email,
  },
  {
    name: 'Low Tide',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[1].email,
    partnerEmail: DEMO_BRACKET_PARTNERS[3].email,
  },
  {
    name: 'Salt Marsh',
    captainEmail: DEMO_FREE_AGENT_PEOPLE[2].email,
    partnerEmail: DEMO_POOL_PARTNERS[0].email,
  },
  {
    name: 'Sunset Sets',
    captainEmail: DEMO_PLACED_FREE_AGENT.email,
    partnerEmail: DEMO_POOL_PARTNERS[1].email,
  },
];

/**
 * Each team is inserted by name in `DEMO_DOUBLE_TOURNAMENT`, in seed order, once both players' accounts exist.
 * The people are those of `DEMO_HARVEST_TEAMS`, who play another tournament, so no demo account has a second place in this one.
 */
export const DEMO_DOUBLE_TEAMS: readonly {
  name: string;
  captainEmail: string;
  partnerEmail: string;
}[] = [
  'Double Dippers',
  'Twin Towers',
  'Pair of Aces',
  'Back to Back',
  'Two Tides',
  'Double Take',
].map((name, index) => ({
  name,
  captainEmail: DEMO_HARVEST_TEAMS[index].captainEmail,
  partnerEmail: DEMO_HARVEST_TEAMS[index].partnerEmail,
}));

/** Each team is inserted by name in `DEMO_TEAM_SEASON`, once its captain's account exists. */
export const DEMO_TEAMS: readonly { name: string; captainEmail: string }[] = [
  { name: 'Net Results', captainEmail: DEMO_CAPTAINS[0].email },
  { name: 'Block Party', captainEmail: DEMO_CAPTAINS[1].email },
  { name: 'Dig Dynasty', captainEmail: DEMO_CAPTAINS[2].email },
  { name: 'Sand Sharks', captainEmail: `captain@${DEMO_ACCOUNT_DOMAIN}` },
];

/**
 * The pending invites on the captain@ account's team. Each `tokenHash` is a marker that no SHA-256
 * hex digest can equal, so no token opens it; no token is made in a mutation, whose randomness is
 * seeded.
 */
const DEMO_TEAM_INVITES = {
  teamName: 'Sand Sharks',
  invites: [
    { email: `devon.park@${DEMO_ACCOUNT_DOMAIN}`, tokenHash: 'demo-invite-1' },
    { email: `kai.nakamura@${DEMO_ACCOUNT_DOMAIN}`, tokenHash: 'demo-invite-2' },
  ],
} as const;

/**
 * Sand Crabs, which player@ captains in `DEMO_TOURNAMENT`: one pending invite, and one fictional
 * player who accepted. The markers work as in `DEMO_TEAM_INVITES`, and each invite is inserted once.
 */
const DEMO_TOURNAMENT_INVITES = {
  teamName: 'Sand Crabs',
  pending: { email: `ari.silva@${DEMO_ACCOUNT_DOMAIN}`, tokenHash: 'demo-invite-tournament-1' },
  accepted: {
    email: `theo.grant@${DEMO_ACCOUNT_DOMAIN}`,
    tokenHash: 'demo-invite-tournament-player',
  },
} as const;

/**
 * player@ joins the captain@ account's team by accepting an invite, so the team shows 2 of 4. The
 * marker inserts it once: a removed entry is not put back.
 */
const DEMO_TEAM_PLAYER = {
  teamName: 'Sand Sharks',
  email: `player@${DEMO_ACCOUNT_DOMAIN}`,
  tokenHash: 'demo-invite-player',
} as const;

/**
 * guardian@'s minor on a team the captain@ and player@ accounts play against, so they see the
 * shortened name. Inserted once: any entry of guardian@ in the season, removed included, means it was.
 */
const DEMO_MINOR = {
  teamName: 'Block Party',
  guardianEmail: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
  minorName: 'Ava Lane',
} as const;

/** Paid once the captain and the demo minor are on the team, so 2 entries and 2 empty places are paid for. */
const DEMO_TEAM_PAYMENT = {
  teamName: DEMO_MINOR.teamName,
  rosterCount: 2,
  sessionId: 'cs_demo_block_party',
  paymentIntentId: 'pi_demo_block_party',
} as const;

/** The confirmed team of `DEMO_TOURNAMENT`. The captain pays while alone on the roster, and the partner then takes the paid place, with no fee. */
const DEMO_TOURNAMENT_PAYMENT = {
  teamName: 'Beach Bombers',
  partnerEmail: DEMO_PLACED_FREE_AGENT.email,
  rosterCount: 1,
  sessionId: 'cs_demo_beach_bombers',
  paymentIntentId: 'pi_demo_beach_bombers',
} as const;

/**
 * The confirmed team of `DEMO_TEAM_SEASON`. The captain pays while alone on the roster, the players then
 * fill the 3 paid places, as players who accept an invite after the payment do, and the last one is a
 * late addition, billed to the organization. The payment is then disputed, which leaves the team confirmed.
 */
const DEMO_PAID_TEAM = {
  name: 'Dune Patrol',
  captainEmail: DEMO_PAID_TEAM_CAPTAIN.email,
  playerEmails: DEMO_BRACKET_PARTNERS.map(({ email }) => email),
  payment: {
    teamName: 'Dune Patrol',
    rosterCount: 1,
    sessionId: 'cs_demo_dune_patrol',
    paymentIntentId: 'pi_demo_dune_patrol',
  },
  disputeId: 'du_demo_dune_patrol',
} as const;

/**
 * A free season under way, whose schedule is part played. Its four full teams are confirmed, since a free
 * season's players are billed as they join. Sunburnt has too few players, so its game stays a draft.
 */
const DEMO_SCHEDULE = {
  season: {
    orgSlug: 'gulf-coast-sport-social',
    leagueSlug: 'sunday-reverse-coed-4s',
    seasonSlug: 'current-season',
  },
  teams: [
    {
      name: 'Shore Thing',
      captainEmail: `captain@${DEMO_ACCOUNT_DOMAIN}`,
      playerEmails: DEMO_FREE_AGENT_PEOPLE.map(({ email }) => email),
    },
    {
      name: 'Sandstorm',
      captainEmail: DEMO_CAPTAINS[0].email,
      playerEmails: [
        DEMO_PLACED_FREE_AGENT.email,
        DEMO_REMOVED_PLAYER.email,
        DEMO_BRACKET_PARTNERS[0].email,
      ],
    },
    {
      name: 'Tide Pool',
      captainEmail: DEMO_CAPTAINS[1].email,
      playerEmails: DEMO_BRACKET_PARTNERS.slice(1).map(({ email }) => email),
    },
    {
      name: 'Driftline',
      captainEmail: DEMO_CAPTAINS[2].email,
      playerEmails: DEMO_POOL_PARTNERS.slice(0, 3).map(({ email }) => email),
    },
    {
      name: 'Sunburnt',
      captainEmail: DEMO_POOL_PARTNERS[3].email,
      playerEmails: [DEMO_SCHEDULE_PLAYER.email],
    },
  ],
  /** Rounds 7 days before and 7 days after the run follow the first, on the start date. */
  published: [
    { daysFromStart: 0, startTime: '18:00', teams: ['Shore Thing', 'Sandstorm'] },
    { daysFromStart: 0, startTime: '19:00', teams: ['Tide Pool', 'Driftline'] },
    { daysFromStart: 7, startTime: '18:00', teams: ['Shore Thing', 'Tide Pool'] },
    { daysFromStart: 7, startTime: '19:00', teams: ['Sandstorm', 'Driftline'] },
    { daysFromStart: 21, startTime: '18:00', teams: ['Shore Thing', 'Driftline'] },
    { daysFromStart: 21, startTime: '19:00', teams: ['Sandstorm', 'Tide Pool'] },
  ],
  draft: { daysFromStart: 28, startTime: '18:00', teams: ['Shore Thing', 'Sunburnt'] },
  /**
   * Reported by the captain of `reporter`, team A's points first. admin@ confirmed the first round's; the last waits for organizer@.
   * `statLines` are each team's aces, kills, blocks, and digs, one row a player, entered by the team's captain.
   */
  reports: [
    {
      teams: ['Shore Thing', 'Sandstorm'],
      reporter: 'Shore Thing',
      a: 21,
      b: 17,
      confirmed: true,
      statLines: {
        'Shore Thing': [
          [2, 5, 1, 4],
          [1, 4, 0, 6],
          [0, 2, 1, 3],
          [1, 1, 0, 7],
        ],
        Sandstorm: [
          [1, 6, 0, 3],
          [0, 3, 1, 5],
          [1, 1, 0, 4],
          [0, 0, 0, 2],
        ],
      },
    },
    { teams: ['Tide Pool', 'Driftline'], reporter: 'Driftline', a: 19, b: 21, confirmed: true },
    { teams: ['Sandstorm', 'Driftline'], reporter: 'Sandstorm', a: 21, b: 15, confirmed: false },
  ],
} as const;

/** organizer@ marks its team price paid offline once the captain and the placed free agent are on the team. */
const DEMO_OFFLINE_PAYMENT = {
  teamName: 'Dig Dynasty',
  rosterCount: 2,
  organizerEmail: `organizer@${DEMO_ACCOUNT_DOMAIN}`,
} as const;

/** Each mark owes $50.00, so the two take the organization, which has paid no platform bill, to the billed fee cap, and the third team can't be marked. */
const DEMO_FEE_LIMIT = {
  season: {
    orgSlug: 'saguaro-valley-softball',
    leagueSlug: 'friday-night-coed-slow-pitch',
    seasonSlug: 'upcoming-season',
  },
  teams: [
    { name: 'Dugout Dogs', captainEmail: DEMO_CAPTAINS[0].email },
    { name: 'Base Invaders', captainEmail: DEMO_CAPTAINS[1].email },
    { name: 'Foul Play', captainEmail: DEMO_CAPTAINS[2].email },
  ],
  marked: ['Dugout Dogs', 'Base Invaders'],
  organizerEmail: `admin@${DEMO_ACCOUNT_DOMAIN}`,
} as const;

const DEMO_DISPUTE_RESPONSE_MS = 14 * DAY_MS;

/** The player-priced team: captain@ has paid their player price and got part of it back, and the other two players owe theirs. */
const DEMO_PLAYER_PRICED_TEAM = {
  season: DEMO_PLAYER_PRICED_SEASON,
  name: 'Net Six',
  captainEmail: `captain@${DEMO_ACCOUNT_DOMAIN}`,
  playerEmail: `abby.lund@${DEMO_ACCOUNT_DOMAIN}`,
  guardianEmail: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
  minorName: 'Leo R.',
  sessionId: 'cs_demo_net_six_captain',
  paymentIntentId: 'pi_demo_net_six_captain',
  refundedAmount: 2_000,
} as const;

/**
 * Each account holds a place in one session, so the camp page reads "You're registered" for player@ and "Maya R. is registered" for
 * guardian@. maya.chen@ takes the only place of Beach Defense Camp, so its organization page row reads Full. Inserted once: any
 * registration of the account in the session means it was.
 */
const DEMO_CAMP_REGISTRATIONS = {
  player: {
    organizationSlug: 'gulf-coast-sport-social',
    campSlug: 'adult-beach-skills-camp',
    sessionName: 'Week 1',
    email: `player@${DEMO_ACCOUNT_DOMAIN}`,
    participant: SELF_PARTICIPANT,
  },
  guardian: {
    organizationSlug: 'gulf-coast-sport-social',
    campSlug: 'junior-beach-volleyball-camp',
    sessionName: 'Week 1',
    email: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
    participant: { kind: 'minor', minorName: 'Maya R.' },
  },
  mayaChen: {
    organizationSlug: 'gulf-coast-sport-social',
    campSlug: 'beach-defense-camp',
    sessionName: 'Week 1',
    email: `maya.chen@${DEMO_ACCOUNT_DOMAIN}`,
    participant: SELF_PARTICIPANT,
  },
} as const;

/** player@ has paid for Week 1, and owes the series price of `DEMO_TRAINING_REGISTRATION`. */
const DEMO_REGISTRATION_PAYMENT = {
  account: 'player',
  sessionId: 'cs_demo_beach_skills',
  paymentIntentId: 'pi_demo_beach_skills',
} as const;

/**
 * guardian@'s minor "Maya R." has paid for the first class of the Tuesday Serving Clinic, so the series would cost them what is left of its
 * price. Inserted once: any registration of the account in the program means it was.
 */
const DEMO_PAID_CLASS = {
  organizationSlug: 'gulf-coast-sport-social',
  trainingSlug: 'tuesday-serving-clinic',
  email: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
  participant: { kind: 'minor', minorName: 'Maya R.' },
  sessionId: 'cs_demo_serving_class',
  paymentIntentId: 'pi_demo_serving_class',
} as const;

const CAMP_REGISTRATION_ACCOUNTS = ['player', 'guardian', 'mayaChen'] as const;

/**
 * Week 4 of the Junior Beach Volleyball Camp has one place, held by guardian@'s minor "Sam R.", so the session reads Full and
 * "Maya R." (guardian@) waits at position 1. Inserted once: any registration or entry of the account in the session means it was.
 */
const DEMO_CAMP_WAITLIST = {
  organizationSlug: 'gulf-coast-sport-social',
  campSlug: 'junior-beach-volleyball-camp',
  sessionName: 'Week 4',
  holding: { kind: 'minor', minorName: 'Sam R.' },
  waiting: { kind: 'minor', minorName: 'Maya R.' },
} as const;

/** Every minor of guardian@ that the demo data places on a team, in a camp, in training, or on a waitlist. */
const DEMO_SAVED_MINORS = [
  DEMO_MINOR.minorName,
  DEMO_PLAYER_PRICED_TEAM.minorName,
  DEMO_CAMP_WAITLIST.holding.minorName,
  DEMO_CAMP_WAITLIST.waiting.minorName,
] as const;

const demoCampRegistrationValidator = v.union(
  v.literal('player'),
  v.literal('guardian'),
  v.literal('mayaChen'),
);

/** player@ holds a place in every class of the Tuesday Serving Clinic series. Inserted once: any registration of the account in the series means it was. */
const DEMO_TRAINING_REGISTRATION = {
  organizationSlug: 'gulf-coast-sport-social',
  trainingSlug: 'tuesday-serving-clinic',
  email: `player@${DEMO_ACCOUNT_DOMAIN}`,
  participant: SELF_PARTICIPANT,
} as const;

/**
 * player@ holds the one place in every class of the Thursday Drop-in Clinic series, so each class reads Full, and guardian@'s minor
 * "Maya R." waits for the series at position 1. Inserted once: any registration of player@ in the series, or any entry of guardian@, means it was.
 */
const DEMO_TRAINING_WAITLIST = {
  organizationSlug: 'gulf-coast-sport-social',
  trainingSlug: 'thursday-drop-in-clinic',
  holderEmail: `player@${DEMO_ACCOUNT_DOMAIN}`,
  holding: SELF_PARTICIPANT,
  waitingEmail: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
  waiting: { kind: 'minor', minorName: 'Maya R.' },
} as const;

/**
 * guardian@'s minor "Sam R." waits for the third class of the Thursday Drop-in Clinic, which player@'s series registration fills.
 * Inserted once: any class entry of guardian@ in the program means it was.
 */
const DEMO_TRAINING_CLASS_WAITLIST = {
  organizationSlug: 'gulf-coast-sport-social',
  trainingSlug: 'thursday-drop-in-clinic',
  waitingEmail: `guardian@${DEMO_ACCOUNT_DOMAIN}`,
  waiting: { kind: 'minor', minorName: 'Sam R.' },
  classIndex: 2,
} as const;

/** The pending staff invite on the demo staff list. Its token is discarded, so it cannot be accepted. */
const DEMO_INVITE = {
  organizationSlug: 'gulf-coast-sport-social',
  email: `invited@${DEMO_ACCOUNT_DOMAIN}`,
  role: 'assigned',
  leagueSlugs: ['coed-7v7-rec'],
} as const;

/** Priya Nair is invited to coach the camp, and Dana Ruiz stays a name only. The token is discarded, as for `DEMO_INVITE`. */
const DEMO_COACH_INVITE = {
  organizationSlug: 'gulf-coast-sport-social',
  email: `invited-coach@${DEMO_ACCOUNT_DOMAIN}`,
  campSlug: 'junior-beach-volleyball-camp',
  coachName: 'Priya Nair',
} as const;

/**
 * What `seed:demo` reports for one demo account. Codes only: never the password, a hash, or an
 * error message.
 */
const accountCodeValidator = v.union(
  v.literal('created'),
  v.literal('exists'),
  v.literal('conflict'),
  v.literal('skipped:unset'),
  v.literal('rejected:too_short'),
  v.literal('rejected:too_long'),
  v.literal('rejected:breached'),
  v.literal('rejected:check_unavailable'),
);

type AccountCode = Infer<typeof accountCodeValidator>;

const demoResultValidator = v.object({
  ...resultValidator.fields,
  logos: v.number(),
  memberships: v.number(),
  invites: v.number(),
  teams: v.number(),
  teamInvites: v.number(),
  freeAgents: v.number(),
  campRegistrations: v.number(),
  campWaitlistEntries: v.number(),
  trainingRegistrations: v.number(),
  trainingWaitlistEntries: v.number(),
  accounts: v.object({
    owner: accountCodeValidator,
    admin: accountCodeValidator,
    organizer: accountCodeValidator,
    coach: accountCodeValidator,
    player: accountCodeValidator,
    captain: accountCodeValidator,
    guardian: accountCodeValidator,
  }),
});

type DemoResult = Infer<typeof demoResultValidator>;

async function organizationBySlug(ctx: Pick<QueryCtx | MutationCtx, 'db'>, slug: string) {
  return ctx.db
    .query('organizations')
    .withIndex('by_slug', (q) => q.eq('slug', slug))
    .unique();
}

async function leagueIdsBySlugs(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  slugs: readonly string[],
): Promise<Id<'leagues'>[] | null> {
  const ids: Id<'leagues'>[] = [];
  for (const slug of slugs) {
    const league = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organizationId).eq('slug', slug),
      )
      .unique();
    if (!league) return null;
    ids.push(league._id);
  }
  return ids;
}

async function programsBySlugs(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  programs: readonly { type: Doc<'programs'>['type']; slug: string }[],
): Promise<Doc<'programs'>[] | null> {
  const found: Doc<'programs'>[] = [];
  for (const { type, slug } of programs) {
    const program = await ctx.db
      .query('programs')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organizationId).eq('slug', slug),
      )
      .unique();
    if (program?.type !== type) return null;
    found.push(program);
  }
  return found;
}

/** So a run stores each file only once. */
export const demoLogosNeeded = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    assertPreviewDeployment();
    const needed: string[] = [];
    for (const slug of DEMO_LOGO_SLUGS) {
      const organization = await organizationBySlug(ctx, slug);
      if (organization && organization.logoStorageId === undefined) needed.push(slug);
    }
    return needed;
  },
});

/** The organization may have gained a logo since `demoLogosNeeded` answered. */
export const setDemoLogo = internalMutation({
  args: { slug: v.string(), storageId: v.id('_storage') },
  returns: v.number(),
  handler: async (ctx, { slug, storageId }) => {
    assertPreviewDeployment();
    const organization = await organizationBySlug(ctx, slug);
    if (!organization || organization.logoStorageId !== undefined) {
      await ctx.storage.delete(storageId);
      return 0;
    }
    await ctx.db.patch('organizations', organization._id, { logoStorageId: storageId });
    return 1;
  },
});

async function ensureDemoLogos(ctx: ActionCtx): Promise<number> {
  let stored = 0;
  for (const slug of await ctx.runQuery(internal.seed.demoLogosNeeded, {})) {
    const storageId = await ctx.storage.store(
      new Blob([demoLogoBytes(slug).slice()], { type: DEMO_LOGO_TYPE }),
    );
    stored += await ctx.runMutation(internal.seed.setDemoLogo, { slug, storageId });
  }
  return stored;
}

/**
 * Skips the insert when the address already has a pending invite (an expired one counts, as in
 * `invites.insertPending`). The token is made in the action and discarded, because a mutation's
 * randomness is seeded; only its hash arrives here, so nothing can accept the invite.
 */
export const insertDemoInvite = internalMutation({
  args: { tokenHash: v.string() },
  returns: v.number(),
  handler: async (ctx, { tokenHash }) => {
    assertPreviewDeployment();
    const organization = await organizationBySlug(ctx, DEMO_INVITE.organizationSlug);
    if (!organization) return 0;
    const leagueIds = await leagueIdsBySlugs(ctx, organization._id, DEMO_INVITE.leagueSlugs);
    if (!leagueIds) return 0;
    const pending = await ctx.db
      .query('invites')
      .withIndex('by_organizationId_and_email_and_status', (q) =>
        q
          .eq('organizationId', organization._id)
          .eq('email', DEMO_INVITE.email)
          .eq('status', 'pending'),
      )
      .first();
    if (pending) return 0;
    await insertPendingInvite(ctx, {
      organizationId: organization._id,
      email: DEMO_INVITE.email,
      role: DEMO_INVITE.role,
      leagueIds,
      tokenHash,
      expiresAt: Date.now() + INVITE_LIFETIME_MS,
    });
    return 1;
  },
});

/** Inserted once: a coach who has been given access or an invite since is left alone. */
export const insertDemoCoachInvite = internalMutation({
  args: { tokenHash: v.string() },
  returns: v.number(),
  handler: async (ctx, { tokenHash }) => {
    assertPreviewDeployment();
    const { organizationSlug, email, campSlug, coachName } = DEMO_COACH_INVITE;
    const organization = await organizationBySlug(ctx, organizationSlug);
    if (!organization) return 0;
    const [camp] =
      (await programsBySlugs(ctx, organization._id, [{ type: 'camp', slug: campSlug }])) ?? [];
    const coach = camp && (await coachesOf(ctx, camp._id)).find(({ name }) => name === coachName);
    if (!coach || coach.userId !== undefined || coach.inviteId !== undefined) return 0;
    if (await pendingInviteTo(ctx, organization._id, email)) return 0;
    const inviteId = await insertPendingInvite(ctx, {
      organizationId: organization._id,
      email,
      role: 'assigned',
      leagueIds: [],
      tokenHash,
      expiresAt: Date.now() + INVITE_LIFETIME_MS,
    });
    await linkCoach(ctx, coach._id, { inviteId });
    return 1;
  },
});

/**
 * Gives the demo account `account` (the auth user `authUserId`) the memberships it is listed with,
 * each only when the user has none in that organization, so a run never changes an existing role
 * and a deleted membership comes back. Takes the auth user id and a name, never the password.
 * Returns the rows inserted.
 */
export const grantDemoMemberships = internalMutation({
  args: { authUserId: v.string(), account: accountKeyValidator },
  returns: v.number(),
  handler: async (ctx, { authUserId, account }) => {
    assertPreviewDeployment();
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) throw new Error('seed:demo found a demo account with no app user record');
    let inserted = 0;
    for (const membership of DEMO_ACCOUNTS[account].memberships) {
      const organization = await organizationBySlug(ctx, membership.organizationSlug);
      if (!organization) continue;
      const existing = await ctx.db
        .query('memberships')
        .withIndex('by_userId_and_organizationId', (q) =>
          q.eq('userId', user._id).eq('organizationId', organization._id),
        )
        .unique();
      if (existing) continue;
      const leagueIds = await leagueIdsBySlugs(ctx, organization._id, membership.leagueSlugs);
      const managed = await programsBySlugs(
        ctx,
        organization._id,
        (membership.tournamentSlugs ?? []).map((slug) => ({ type: 'tournament', slug }) as const),
      );
      const coached = await programsBySlugs(ctx, organization._id, membership.coaches ?? []);
      if (!leagueIds || !managed || !coached) continue;
      await insertMembership(ctx, user._id, organization._id, membership.role, {
        leagueIds,
        programIds: managed.map(({ _id }) => _id),
      });
      for (const program of coached) {
        if (await coachRowOf(ctx, user._id, program)) continue;
        await insertCoach(ctx, program, DEMO_ACCOUNTS[account].name, { userId: user._id });
      }
      inserted++;
    }
    return inserted;
  },
});

/**
 * Takes a demo account key, not an address, so it can read only the demo accounts' hashes. Its
 * result goes to `verifyPassword` and nowhere else.
 */
export const findDemoCredential = internalQuery({
  args: { account: accountKeyValidator },
  returns: v.union(
    v.object({ status: v.literal('absent') }),
    v.object({ status: v.literal('noCredential') }),
    v.object({ status: v.literal('found'), authUserId: v.string(), hash: v.string() }),
  ),
  handler: async (ctx, { account }) => {
    assertPreviewDeployment();
    const authUserId = await authUserIdByEmail(ctx, DEMO_ACCOUNTS[account].email);
    if (!authUserId) return { status: 'absent' as const };
    // The component's generated return types are `any`.
    const credential = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'account',
      where: [
        { field: 'userId', value: authUserId },
        { field: 'providerId', value: 'credential' },
      ],
    })) as { password?: string | null } | null;
    if (!credential?.password) return { status: 'noCredential' as const };
    return { status: 'found' as const, authUserId, hash: credential.password };
  },
});

export const findFictionalDemoUser = internalQuery({
  args: { email: v.string() },
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { email }) => {
    assertPreviewDeployment();
    if (!FICTIONAL_PEOPLE.some((person) => person.email === email)) {
      throw new Error('seed:demo looked up an address that is not a fictional demo user');
    }
    return authUserIdByEmail(ctx, email);
  },
});

/**
 * Inserts each demo team whose captain is in `captains` (auth user ids by address) and is on no team
 * in its season yet, through the roster writer. Returns the teams inserted.
 */
export const insertDemoTeams = internalMutation({
  args: { captains: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { captains }) => {
    assertPreviewDeployment();
    const tournamentTeams =
      (await insertTournamentTeams(ctx, DEMO_TOURNAMENT, DEMO_TOURNAMENT_TEAMS, captains)) +
      (await insertTournamentTeams(
        ctx,
        DEMO_FULL_TOURNAMENT,
        DEMO_FULL_TOURNAMENT_TEAMS,
        captains,
      )) +
      (await insertTournamentTeams(ctx, DEMO_BRACKET_TOURNAMENT, DEMO_BRACKET_TEAMS, captains)) +
      (await insertTournamentTeams(ctx, DEMO_POOL_TOURNAMENT, DEMO_POOL_TEAMS, captains)) +
      (await insertTournamentTeams(ctx, DEMO_HARVEST_TOURNAMENT, DEMO_HARVEST_TEAMS, captains)) +
      (await insertTournamentTeams(ctx, DEMO_DOUBLE_TOURNAMENT, DEMO_DOUBLE_TEAMS, captains));
    await insertDemoPartners(ctx, DEMO_BRACKET_TOURNAMENT, DEMO_BRACKET_TEAMS, captains);
    await insertDemoPartners(ctx, DEMO_POOL_TOURNAMENT, DEMO_POOL_TEAMS, captains);
    await insertDemoPartners(ctx, DEMO_HARVEST_TOURNAMENT, DEMO_HARVEST_TEAMS, captains);
    await insertDemoPartners(ctx, DEMO_DOUBLE_TOURNAMENT, DEMO_DOUBLE_TEAMS, captains);
    await insertDemoPools(ctx, DEMO_POOL_TOURNAMENT, DEMO_POOL_TEAMS.length);
    await insertDemoPools(ctx, DEMO_HARVEST_TOURNAMENT, DEMO_HARVEST_TEAMS.length);
    await insertDemoPoolResults(ctx, captains);
    await insertDemoHarvestResults(ctx, captains);
    await insertDemoHarvestBracket(ctx);
    await insertDemoPoolReport(ctx, captains);
    await insertDemoBracket(ctx, DEMO_BRACKET_TOURNAMENT, DEMO_BRACKET_TEAMS.length);
    await insertDemoBracketResults(ctx, captains, DEMO_BRACKET_TOURNAMENT, DEMO_BRACKET_RESULTS);
    await insertDemoBracketReport(ctx, captains);
    await insertDemoBracket(ctx, DEMO_DOUBLE_TOURNAMENT, DEMO_DOUBLE_TEAMS.length);
    await insertDemoBracketResults(ctx, captains, DEMO_DOUBLE_TOURNAMENT, DEMO_BRACKET_RESULTS);
    await insertDemoTournamentWaitlistEntry(ctx, captains);
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    if (!found) return tournamentTeams;
    let inserted =
      tournamentTeams + (await insertSeasonTeams(ctx, found.season._id, DEMO_TEAMS, captains));
    await insertDemoRemovedPlayer(ctx, captains);
    const full = await findSeasonBySlugs(ctx, DEMO_FULL_SEASON);
    if (full) {
      inserted += await insertSeasonTeams(ctx, full.season._id, DEMO_FULL_SEASON_TEAMS, captains);
      await addDemoPlayerOnce(ctx, full.season._id, DEMO_FULL_SEASON_PARTNER, captains);
      await insertDemoWaitlistEntry(ctx, full.season._id, captains);
    }
    return inserted;
  },
});

async function insertTournamentTeams(
  ctx: MutationCtx,
  slugs: { orgSlug: string; tournamentSlug: string },
  teams: readonly { name: string; captainEmail: string }[],
  captains: readonly { email: string; authUserId: string }[],
): Promise<number> {
  const organization = await organizationBySlug(ctx, slugs.orgSlug);
  const found =
    organization && (await findTournamentBySlugs(ctx, organization, slugs.tournamentSlug));
  if (!found) return 0;
  const tournamentId = found.tournament._id;
  let inserted = 0;
  for (const team of teams) {
    const authUserId = captains.find((captain) => captain.email === team.captainEmail)?.authUserId;
    if (authUserId === undefined) continue;
    const sortName = teamSortName(team.name);
    const named = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) =>
        q.eq('tournamentId', tournamentId).eq('sortName', sortName),
      )
      .first();
    if (named) continue;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user || (await adultEntryInTournament(ctx, tournamentId, user._id))) continue;
    const tournament = await ctx.db.get('tournaments', tournamentId);
    if (!tournament || tournamentIsFull(tournament)) return inserted;
    await insertTournamentTeamWithCaptain(ctx, tournament, {
      name: team.name,
      captainUserId: user._id,
    });
    inserted++;
  }
  return inserted;
}

async function demoTournament(
  ctx: MutationCtx,
  slugs: { orgSlug: string; tournamentSlug: string },
): Promise<Doc<'tournaments'> | null> {
  const organization = await organizationBySlug(ctx, slugs.orgSlug);
  const found =
    organization && (await findTournamentBySlugs(ctx, organization, slugs.tournamentSlug));
  return found ? found.tournament : null;
}

const demoBracketTournament = (ctx: MutationCtx) => demoTournament(ctx, DEMO_BRACKET_TOURNAMENT);

/** A team below the minimum roster size gets its partner; a roster at the minimum is not refilled. */
async function insertDemoPartners(
  ctx: MutationCtx,
  slugs: { orgSlug: string; tournamentSlug: string },
  teams: readonly { name: string; partnerEmail: string }[],
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const tournament = await demoTournament(ctx, slugs);
  if (!tournament) return;
  for (const { name, partnerEmail } of teams) {
    const authUserId = people.find((person) => person.email === partnerEmail)?.authUserId;
    const team = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) =>
        q.eq('tournamentId', tournament._id).eq('sortName', teamSortName(name)),
      )
      .first();
    if (authUserId === undefined || !team || team.rosterCount >= tournament.minimumRosterSize) {
      continue;
    }
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user || (await adultEntryInTournament(ctx, tournament._id, user._id))) continue;
    await addRosterEntry(ctx, team, {
      userId: user._id,
      source: 'invite',
      addedByUserId: team.captainUserId,
    });
  }
}

/** Once, and only with every demo team confirmed, so the bracket is never made from some of them and left out of date. */
async function insertDemoBracket(
  ctx: MutationCtx,
  slugs: { orgSlug: string; tournamentSlug: string },
  teamCount: number,
): Promise<void> {
  const tournament = await demoTournament(ctx, slugs);
  if (!tournament || (await bracketExists(ctx, tournament._id))) return;
  const { seeds } = await seededTeamsOf(ctx, tournament);
  if (seeds.length < teamCount) return;
  await replaceBracket(ctx, tournament, seeds, []);
}

/** Once, and only with every demo team confirmed, so the pools are never made from some of them and left out of date. */
async function insertDemoPools(
  ctx: MutationCtx,
  slugs: { orgSlug: string; tournamentSlug: string },
  teamCount: number,
): Promise<void> {
  const tournament = await demoTournament(ctx, slugs);
  if (!tournament || (await poolGames(ctx, tournament._id)).length > 0) return;
  const setup = await poolSetup(ctx, tournament);
  if (setup.seeds.length < teamCount) return;
  await assignPools(ctx, setup, DEMO_POOL_COUNT);
  await replacePoolGames(ctx, tournament._id, (await poolSetup(ctx, tournament)).pools, []);
}

/** Entered by the demo admin, and only on pools with no result, so a second run changes nothing. */
async function insertDemoPoolResults(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const tournament = await demoTournament(ctx, DEMO_POOL_TOURNAMENT);
  const authUserId = people.find(
    (person) => person.email === DEMO_ACCOUNTS.admin.email,
  )?.authUserId;
  if (!tournament || authUserId === undefined) return;
  const admin = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  const games = await poolGames(ctx, tournament._id);
  if (!admin || poolHasResult(games)) return;
  for (const { pool, round, slot, score } of DEMO_POOL_RESULTS) {
    const game = games.find((row) => row.pool === pool && row.round === round && row.slot === slot);
    const side = scoreWinnerSide(score);
    const winnerTeamId = side === null ? undefined : game?.teamIds[side];
    if (!game || !winnerTeamId) continue;
    await saveResult(ctx, game, { score, winnerTeamId, enteredBy: admin._id });
  }
}

/** Entered by the demo admin, and only on pools with no result, so a second run changes nothing. */
async function insertDemoHarvestResults(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const tournament = await demoTournament(ctx, DEMO_HARVEST_TOURNAMENT);
  const authUserId = people.find(
    (person) => person.email === DEMO_ACCOUNTS.admin.email,
  )?.authUserId;
  if (!tournament || authUserId === undefined) return;
  const admin = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  const games = await poolGames(ctx, tournament._id);
  if (!admin || games.length === 0 || poolHasResult(games)) return;
  const teamIdOf = async (name: string) =>
    (
      await ctx.db
        .query('teams')
        .withIndex('by_tournamentId_and_sortName', (q) =>
          q.eq('tournamentId', tournament._id).eq('sortName', teamSortName(name)),
        )
        .first()
    )?._id;
  for (const { winner, loser, points } of DEMO_HARVEST_RESULTS) {
    const winnerTeamId = await teamIdOf(winner);
    const loserTeamId = await teamIdOf(loser);
    const game = games.find(
      (row) =>
        row.teamIds.includes(winnerTeamId ?? null) && row.teamIds.includes(loserTeamId ?? null),
    );
    if (!game || !winnerTeamId) continue;
    const [won, lost] = points;
    const winnerFirst = game.teamIds[0] === winnerTeamId;
    const score: Score = {
      kind: 'sets',
      sets: [winnerFirst ? { a: won, b: lost } : { a: lost, b: won }],
    };
    await saveResult(ctx, game, { score, winnerTeamId, enteredBy: admin._id });
  }
}

/** Once, and only when every pool game has a confirmed result, so the bracket is never made from standings that can still change. */
async function insertDemoHarvestBracket(ctx: MutationCtx): Promise<void> {
  const tournament = await demoTournament(ctx, DEMO_HARVEST_TOURNAMENT);
  if (!tournament || (await bracketExists(ctx, tournament._id))) return;
  const program = await ctx.db.get('programs', tournament.programId);
  if (!program) return;
  const results = await poolResults(ctx, tournament, program.sport);
  if (results.gameCount === 0 || results.withoutResult > 0) return;
  await replaceBracketFromPools(ctx, tournament, results, DEMO_HARVEST_ADVANCE, []);
}

/** Entered by the demo admin, and only on a bracket with no result, so a second run changes nothing. */
async function insertDemoBracketResults(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
  slugs: { orgSlug: string; tournamentSlug: string },
  results: readonly { slot: number; score: Score }[],
): Promise<void> {
  const tournament = await demoTournament(ctx, slugs);
  const authUserId = people.find(
    (person) => person.email === DEMO_ACCOUNTS.admin.email,
  )?.authUserId;
  if (!tournament || authUserId === undefined) return;
  const admin = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  const games = await bracketGames(ctx, tournament._id);
  if (!admin || bracketHasResult(games)) return;
  for (const { slot, score } of results) {
    const game = games.find((row) => row.round === 1 && row.slot === slot);
    const side = scoreWinnerSide(score);
    const winnerTeamId = side === null ? null : game?.teamIds[side];
    if (!game || !winnerTeamId) continue;
    await saveResult(ctx, game, { score, winnerTeamId, enteredBy: admin._id });
  }
}

/** Only on a game with no result and no report from the team, so a second run changes nothing. */
async function insertDemoBracketReport(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const { round, slot, ...reported } = DEMO_BRACKET_REPORT;
  const tournament = await demoBracketTournament(ctx);
  const game =
    tournament &&
    (await bracketGames(ctx, tournament._id)).find(
      (row) => row.round === round && row.slot === slot,
    );
  if (tournament && game) await insertDemoReport(ctx, people, tournament, game, reported);
}

async function insertDemoPoolReport(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const { pool, round, slot, ...reported } = DEMO_POOL_REPORT;
  const tournament = await demoTournament(ctx, DEMO_POOL_TOURNAMENT);
  const game =
    tournament &&
    (await poolGames(ctx, tournament._id)).find(
      (row) => row.pool === pool && row.round === round && row.slot === slot,
    );
  if (tournament && game) await insertDemoReport(ctx, people, tournament, game, reported);
}

async function insertDemoReport(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
  tournament: Doc<'tournaments'>,
  game: Doc<'tournamentGames'>,
  { teamName, captainEmail, score }: { teamName: string; captainEmail: string; score: Score },
): Promise<void> {
  const authUserId = people.find((person) => person.email === captainEmail)?.authUserId;
  if (authUserId === undefined) return;
  const team = await ctx.db
    .query('teams')
    .withIndex('by_tournamentId_and_sortName', (q) =>
      q.eq('tournamentId', tournament._id).eq('sortName', teamSortName(teamName)),
    )
    .first();
  const captain = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  if (!team || !captain || !game.teamIds.includes(team._id)) return;
  if (gameHasResult(game) || game.teamIds.includes(null)) return;
  const reported = await ctx.db
    .query('scoreReports')
    .withIndex('by_gameId_and_teamId', (q) => q.eq('gameId', game._id).eq('teamId', team._id))
    .first();
  if (reported) return;
  await ctx.db.insert('scoreReports', {
    gameId: game._id,
    teamId: team._id,
    reportedByUserId: captain._id,
    score,
    reportedAt: Date.now(),
  });
}

async function insertDemoWaitlistEntry(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  captains: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const { teamName, captainEmail } = DEMO_WAITLIST_ENTRY;
  const authUserId = captains.find((captain) => captain.email === captainEmail)?.authUserId;
  if (authUserId === undefined) return;
  const seeded = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_seasonId_and_sortName', (q) =>
      q.eq('seasonId', seasonId).eq('sortName', teamSortName(teamName)),
    )
    .first();
  if (seeded || (await teamWithSortName(ctx, seasonId, teamName))) return;
  const user = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  const season = await ctx.db.get('seasons', seasonId);
  // Only a full season puts the team on the waitlist; any other would register it.
  if (!user || !season || !seasonIsFull(season)) return;
  await registerTeamOrJoinWaitlist(ctx, season, { name: teamName, captainUserId: user._id });
}

async function insertDemoTournamentWaitlistEntry(
  ctx: MutationCtx,
  captains: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const { teamName, captainEmail } = DEMO_TOURNAMENT_WAITLIST_ENTRY;
  const authUserId = captains.find((captain) => captain.email === captainEmail)?.authUserId;
  if (authUserId === undefined) return;
  const organization = await organizationBySlug(ctx, DEMO_FULL_TOURNAMENT.orgSlug);
  const found =
    organization &&
    (await findTournamentBySlugs(ctx, organization, DEMO_FULL_TOURNAMENT.tournamentSlug));
  if (!found) return;
  const tournamentId = found.tournament._id;
  const seeded = await ctx.db
    .query('waitlistEntries')
    .withIndex('by_tournamentId_and_sortName', (q) =>
      q.eq('tournamentId', tournamentId).eq('sortName', teamSortName(teamName)),
    )
    .first();
  if (seeded) return;
  const user = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  const tournament = await ctx.db.get('tournaments', tournamentId);
  // Only a full tournament puts the team on the waitlist; any other would register it.
  if (!user || !tournament || !tournamentIsFull(tournament)) return;
  await registerTournamentTeamOrJoinWaitlist(ctx, tournament, {
    name: teamName,
    captainUserId: user._id,
  });
}

async function insertSeasonTeams(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  teams: readonly { name: string; captainEmail: string }[],
  captains: readonly { email: string; authUserId: string }[],
): Promise<number> {
  let inserted = 0;
  for (const team of teams) {
    const authUserId = captains.find((captain) => captain.email === team.captainEmail)?.authUserId;
    if (authUserId === undefined) continue;
    if (await teamWithSortName(ctx, seasonId, team.name)) continue;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) continue;
    if (await adultEntryInSeason(ctx, seasonId, user._id)) continue;
    const season = await ctx.db.get('seasons', seasonId);
    if (!season || seasonIsFull(season)) return inserted;
    await insertTeamWithCaptain(ctx, season, { name: team.name, captainUserId: user._id });
    inserted++;
  }
  return inserted;
}

async function insertDemoRemovedPlayer(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<void> {
  const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
  if (!found) return;
  const entry = await addDemoPlayerOnce(ctx, found.season._id, DEMO_REMOVED_PLAYER, people);
  if (entry) await removeRosterEntry(ctx, entry, entry.addedByUserId);
}

/** Once: any entry of the person in the season, removed included, means it was seeded already. */
async function addDemoPlayerOnce(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  { email, teamName }: { email: string; teamName: string },
  people: readonly { email: string; authUserId: string }[],
): Promise<Doc<'rosterEntries'> | null> {
  const authUserId = people.find((person) => person.email === email)?.authUserId;
  if (authUserId === undefined) return null;
  const team = await teamWithSortName(ctx, seasonId, teamName);
  if (!team) return null;
  const user = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  if (!user) return null;
  const seeded = await ctx.db
    .query('rosterEntries')
    .withIndex('by_seasonId_and_userId_and_minorName_and_status', (q) =>
      q.eq('seasonId', seasonId).eq('userId', user._id),
    )
    .first();
  if (seeded || (await freeAgentInSeason(ctx, seasonId, user._id))) return null;
  const entryId = await addRosterEntry(ctx, team, {
    userId: user._id,
    source: 'invite',
    addedByUserId: team.captainUserId,
  });
  return ctx.db.get('rosterEntries', entryId);
}

/** Each demo invite is inserted once, by its marker, even after it is revoked. */
export const insertDemoTeamInvites = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    assertPreviewDeployment();
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    const team = found
      ? await teamWithSortName(ctx, found.season._id, DEMO_TEAM_INVITES.teamName)
      : null;
    if (!team) return 0;
    let inserted = 0;
    for (const invite of DEMO_TEAM_INVITES.invites) {
      const marked = await ctx.db
        .query('teamInvites')
        .withIndex('by_tokenHash', (q) => q.eq('tokenHash', invite.tokenHash))
        .first();
      if (marked || (await pendingTeamInvite(ctx, team._id, invite.email))) continue;
      const current = await ctx.db.get('teams', team._id);
      if (!current) return inserted;
      await insertTeamInvite(ctx, current, {
        ...invite,
        expiresAt: Date.now() + INVITE_LIFETIME_MS,
        invitedByUserId: current.captainUserId,
      });
      inserted++;
    }
    return inserted;
  },
});

/** Each invite is inserted once, by its marker, so a revoked or removed one is not put back. */
export const insertDemoTournamentInvites = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const organization = await organizationBySlug(ctx, DEMO_TOURNAMENT.orgSlug);
    const found =
      organization &&
      (await findTournamentBySlugs(ctx, organization, DEMO_TOURNAMENT.tournamentSlug));
    if (!found) return 0;
    const team = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) =>
        q
          .eq('tournamentId', found.tournament._id)
          .eq('sortName', teamSortName(DEMO_TOURNAMENT_INVITES.teamName)),
      )
      .first();
    if (!team) return 0;
    const { pending, accepted } = DEMO_TOURNAMENT_INVITES;
    let inserted = 0;
    const marked = async (tokenHash: string) =>
      ctx.db
        .query('teamInvites')
        .withIndex('by_tokenHash', (q) => q.eq('tokenHash', tokenHash))
        .first();
    const invite = (row: { email: string; tokenHash: string }) =>
      insertTeamInvite(ctx, team, {
        ...row,
        expiresAt: Date.now() + INVITE_LIFETIME_MS,
        invitedByUserId: team.captainUserId,
      });
    if (
      !(await marked(pending.tokenHash)) &&
      !(await pendingTeamInvite(ctx, team._id, pending.email))
    ) {
      await invite(pending);
      inserted++;
    }
    const authUserId = people.find((person) => person.email === accepted.email)?.authUserId;
    const user =
      authUserId === undefined
        ? null
        : await ctx.db
            .query('users')
            .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
            .unique();
    if (
      user &&
      !(await marked(accepted.tokenHash)) &&
      !(await adultEntryInTournament(ctx, found.tournament._id, user._id))
    ) {
      await acceptTeamInvite(ctx, await invite(accepted), user._id);
      inserted++;
    }
    return inserted;
  },
});

export const insertDemoTeamPlayer = internalMutation({
  args: { authUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    if (!found) return false;
    const seasonId = found.season._id;
    const team = await teamWithSortName(ctx, seasonId, DEMO_TEAM_PLAYER.teamName);
    if (!team) return false;
    const marked = await ctx.db
      .query('teamInvites')
      .withIndex('by_tokenHash', (q) => q.eq('tokenHash', DEMO_TEAM_PLAYER.tokenHash))
      .first();
    if (marked || (await pendingTeamInvite(ctx, team._id, DEMO_TEAM_PLAYER.email))) return false;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user || (await adultEntryInSeason(ctx, seasonId, user._id))) return false;
    const inviteId = await insertTeamInvite(ctx, team, {
      email: DEMO_TEAM_PLAYER.email,
      tokenHash: DEMO_TEAM_PLAYER.tokenHash,
      expiresAt: Date.now() + INVITE_LIFETIME_MS,
      invitedByUserId: team.captainUserId,
    });
    await acceptTeamInvite(ctx, inviteId, user._id);
    return true;
  },
});

/** Inserted once: any saved minor of the account means they were. */
export const insertDemoSavedMinors = internalMutation({
  args: { authUserId: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user || (await savedMinorsOf(ctx, user._id)).length > 0) return null;
    for (const name of DEMO_SAVED_MINORS) await saveMinor(ctx, user._id, name);
    return null;
  },
});

export const insertDemoMinor = internalMutation({
  args: { authUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    const team = found ? await teamWithSortName(ctx, found.season._id, DEMO_MINOR.teamName) : null;
    if (!team) return false;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return false;
    const seeded = await ctx.db
      .query('rosterEntries')
      .withIndex('by_seasonId_and_userId_and_minorName_and_status', (q) =>
        q.eq('seasonId', team.seasonId).eq('userId', user._id),
      )
      .first();
    if (seeded) return false;
    await addMinorEntry(ctx, team, {
      guardianUserId: user._id,
      minorName: DEMO_MINOR.minorName,
      source: 'invite',
      addedByUserId: team.captainUserId,
    });
    return true;
  },
});

interface DemoTeamPayment {
  teamName: string;
  /** The payment is made once the roster has this many entries. */
  rosterCount: number;
  sessionId: string;
  paymentIntentId: string;
}

/** Answers the paid team, or `null` when it has paid already or is not ready to. */
async function payForDemoTeam(
  ctx: MutationCtx,
  team: Doc<'teams'> | null,
  { rosterCount, sessionId, paymentIntentId }: DemoTeamPayment,
): Promise<Doc<'teams'> | null> {
  if (team?.rosterCount !== rosterCount) return null;
  const account = await connectedAccountOf(ctx, team.organizationId);
  const priced = await pricedTeam(ctx, team);
  if (account?.stripeAccountId === undefined || priced === null) return null;
  if ((await newestTeamPayment(ctx, team._id, 'paid')) !== null) return null;

  const payer = { userId: team.captainUserId, email: null };
  const payment = await reserveTeamPayment(ctx, priced, payer, {
    stripeAccountId: account.stripeAccountId,
    siteUrl: STAGING_ORIGIN,
  });
  await settleDemoPayment(ctx, payment, { sessionId, paymentIntentId });
  return team;
}

async function payForDemoRegistration(
  ctx: MutationCtx,
  registration: RegistrationDoc | null,
  demo: Pick<DemoTeamPayment, 'sessionId' | 'paymentIntentId'>,
): Promise<void> {
  if (registration === null) throw new Error('No registration has this id');
  const priced = await pricedRegistration(ctx, registration);
  const account = await connectedAccountOf(ctx, registration.organizationId);
  if (!priced?.due || account?.stripeAccountId === undefined) return;
  const payer = { userId: registration.userId, email: null };
  const payment = await reserveRegistrationPayment(ctx, priced, priced.due, payer, {
    stripeAccountId: account.stripeAccountId,
    siteUrl: STAGING_ORIGIN,
  });
  await settleDemoPayment(ctx, payment, demo);
}

async function payForDemoFreeAgent(
  ctx: MutationCtx,
  { league, season }: { league: Doc<'leagues'>; season: Doc<'seasons'> },
  { freeAgentId, userId }: { freeAgentId: Id<'freeAgents'>; userId: Id<'users'> },
  demo: Pick<DemoTeamPayment, 'sessionId' | 'paymentIntentId'>,
): Promise<void> {
  const price = await pricedFreeAgents(ctx, season);
  const account = await connectedAccountOf(ctx, season.organizationId);
  if (price === null || account?.stripeAccountId === undefined) return;
  const freeAgent = { freeAgentId, leagueName: league.name };
  const payer = { userId, email: null };
  const payment = await reserveFreeAgentPayment(ctx, price, freeAgent, payer, {
    stripeAccountId: account.stripeAccountId,
    siteUrl: STAGING_ORIGIN,
  });
  await settleDemoPayment(ctx, payment, demo);
}

async function settleDemoPayment(
  ctx: MutationCtx,
  { _id: paymentId, checkoutSuccessUrl }: Doc<'payments'>,
  { sessionId, paymentIntentId }: Pick<DemoTeamPayment, 'sessionId' | 'paymentIntentId'>,
): Promise<Doc<'payments'>> {
  await storeSession(ctx, paymentId, { sessionId, url: checkoutSuccessUrl });
  const payment = await ctx.db.get('payments', paymentId);
  if (payment === null) throw new Error('No payment has this id');
  await applyCheckoutSession(ctx, payment, {
    organizationId: payment.organizationId,
    stripeAccountId: payment.stripeAccountId,
    sessionId,
    amountTotal: payment.amount,
    currency: payment.currency,
    paymentIntentId,
    result: 'paid',
  });
  const paid = await ctx.db.get('payments', paymentId);
  if (paid === null) throw new Error('No payment has this id');
  return paid;
}

/** What Stripe would report about the charge of a demo payment, now. */
function demoChargeReport({
  organizationId,
  stripeAccountId,
  amount,
  currency,
}: Doc<'payments'>): StripeObjectReport {
  return { organizationId, stripeAccountId, amount, currency, at: Date.now() };
}

export const insertDemoTeamPayment = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    assertPreviewDeployment();
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    const team = found && (await teamWithSortName(ctx, found.season._id, DEMO_MINOR.teamName));
    return (await payForDemoTeam(ctx, team, DEMO_TEAM_PAYMENT)) !== null;
  },
});

/** The partner comes in the run that pays, so a removed one is not put back. */
export const insertDemoTournamentPayment = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.boolean(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const tournament = await demoTournament(ctx, DEMO_TOURNAMENT);
    if (!tournament) return false;
    const { teamName, partnerEmail } = DEMO_TOURNAMENT_PAYMENT;
    const unpaid = await ctx.db
      .query('teams')
      .withIndex('by_tournamentId_and_sortName', (q) =>
        q.eq('tournamentId', tournament._id).eq('sortName', teamSortName(teamName)),
      )
      .first();
    const team = await payForDemoTeam(ctx, unpaid, DEMO_TOURNAMENT_PAYMENT);
    if (!team) return false;
    const authUserId = people.find((person) => person.email === partnerEmail)?.authUserId;
    const partner =
      authUserId === undefined
        ? null
        : await ctx.db
            .query('users')
            .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
            .unique();
    if (partner && !(await adultEntryInTournament(ctx, tournament._id, partner._id))) {
      await addRosterEntry(ctx, team, {
        userId: partner._id,
        source: 'invite',
        addedByUserId: team.captainUserId,
      });
    }
    return true;
  },
});

export const insertDemoOfflinePayment = internalMutation({
  args: { organizerAuthUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { organizerAuthUserId }) => {
    assertPreviewDeployment();
    const { teamName, rosterCount } = DEMO_OFFLINE_PAYMENT;
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    const team = found ? await teamWithSortName(ctx, found.season._id, teamName) : null;
    const organizer = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', organizerAuthUserId))
      .unique();
    if (team?.rosterCount !== rosterCount || !organizer) return false;
    const target = { kind: 'team', team } as const;
    if ((await quoteOffline(ctx, target)).refusal !== null) return false;
    await recordOfflinePayment(ctx, target, organizer._id);
    return true;
  },
});

/** Answers the teams inserted. */
export const insertDemoFeeLimit = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const { season, teams, marked, organizerEmail } = DEMO_FEE_LIMIT;
    const found = await findSeasonBySlugs(ctx, season);
    if (!found) return 0;
    const inserted = await insertSeasonTeams(ctx, found.season._id, teams, people);
    const authUserId = people.find(({ email }) => email === organizerEmail)?.authUserId;
    if (authUserId === undefined) return inserted;
    const organizer = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!organizer) return inserted;
    for (const name of marked) {
      const team = await teamWithSortName(ctx, found.season._id, name);
      if (!team) continue;
      const target = { kind: 'team', team } as const;
      if ((await quoteOffline(ctx, target)).refusal !== null) continue;
      await recordOfflinePayment(ctx, target, organizer._id);
    }
    return inserted;
  },
});

/** The players join in the run that pays, so a removed one is not put back. Answers the teams inserted. */
export const insertDemoPaidTeam = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
    if (!found) return 0;
    const inserted = await insertSeasonTeams(ctx, found.season._id, [DEMO_PAID_TEAM], people);
    const unpaid = await teamWithSortName(ctx, found.season._id, DEMO_PAID_TEAM.payment.teamName);
    const team = await payForDemoTeam(ctx, unpaid, DEMO_PAID_TEAM.payment);
    if (!team) return inserted;
    const payment = await newestTeamPayment(ctx, team._id, 'paid');
    if (payment === null) throw new Error('The demo team has no paid payment');
    const charge = demoChargeReport(payment);
    await applyDispute(ctx, payment, {
      ...charge,
      disputeId: DEMO_PAID_TEAM.disputeId,
      status: 'open',
      needsResponse: true,
      evidenceDueBy: charge.at + DEMO_DISPUTE_RESPONSE_MS,
    });
    for (const email of DEMO_PAID_TEAM.playerEmails) {
      const authUserId = people.find((person) => person.email === email)?.authUserId;
      if (authUserId === undefined) continue;
      const user = await ctx.db
        .query('users')
        .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
        .unique();
      if (!user || (await adultEntryInSeason(ctx, found.season._id, user._id))) continue;
      await addRosterEntry(ctx, team, {
        userId: user._id,
        source: 'invite',
        addedByUserId: team.captainUserId,
      });
    }
    return inserted;
  },
});

async function insertDemoStatLines(
  ctx: MutationCtx,
  game: Doc<'leagueGames'>,
  teamId: Id<'teams'>,
  players: readonly (readonly number[])[],
): Promise<void> {
  const team = (await ctx.db.get('teams', teamId))!;
  const active = await activeRosterEntryIds(ctx, team);
  const entries = (await rosteredEntriesOf(ctx, teamId)).filter(({ _id }) => active.has(_id));
  await saveStatLines(ctx, game, {
    teamId,
    enteredByUserId: team.captainUserId,
    lines: entries.slice(0, players.length).map(({ _id: rosterEntryId }, player) => ({
      rosterEntryId,
      values: Object.fromEntries(
        statFieldsOf('beachVolleyball').map(({ key }, stat) => [key, players[player][stat] ?? 0]),
      ),
    })),
  });
}

/** Only while no game of the season has a report or a result, so a second run changes nothing. */
async function insertDemoLeagueScores(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
  season: Doc<'seasons'>,
  teamIds: ReadonlyMap<string, Id<'teams'>>,
): Promise<void> {
  const authUserId = people.find(({ email }) => email === DEMO_ACCOUNTS.admin.email)?.authUserId;
  const admin =
    authUserId !== undefined &&
    (await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique());
  const games = await ctx.db
    .query('leagueGames')
    .withIndex('by_seasonId_and_status_and_date_and_startTime', (q) =>
      q.eq('seasonId', season._id).eq('status', 'published'),
    )
    .collect();
  const report = await ctx.db
    .query('leagueScoreReports')
    .withIndex('by_seasonId', (q) => q.eq('seasonId', season._id))
    .first();
  if (!admin || report || games.some(({ score }) => score !== undefined)) return;
  for (const demo of DEMO_SCHEDULE.reports) {
    const { teams, reporter, a, b, confirmed } = demo;
    const [teamAId, teamBId] = teams.map((name) => teamIds.get(name));
    const game = games.find((row) => row.teamAId === teamAId && row.teamBId === teamBId);
    const team = await ctx.db.get('teams', teamIds.get(reporter)!);
    if (!game || !team) continue;
    const score: Score = { kind: 'sets', sets: [{ a, b }] };
    await saveScoreReport(ctx, game, {
      teamId: team._id,
      reportedByUserId: team.captainUserId,
      score,
    });
    if (confirmed) {
      const outcome = outcomeOfScore([game.teamAId, game.teamBId], score);
      await saveGameResult(ctx, game, outcome, admin._id);
    }
    if (!('statLines' in demo)) continue;
    for (const [name, players] of Object.entries(demo.statLines)) {
      await insertDemoStatLines(ctx, game, teamIds.get(name)!, players);
    }
  }
}

/** Players join in the run that inserts their team, and games come only while the season has none, so nothing removed is put back. Answers the teams inserted. */
export const insertDemoSchedule = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const demo = DEMO_SCHEDULE;
    const found = await findSeasonBySlugs(ctx, demo.season);
    if (!found) return 0;
    const { league, season } = found;
    let inserted = 0;
    for (const team of demo.teams) {
      if ((await insertSeasonTeams(ctx, season._id, [team], people)) === 0) continue;
      inserted++;
      for (const email of team.playerEmails) {
        await addDemoPlayerOnce(ctx, season._id, { email, teamName: team.name }, people);
      }
    }

    const game = await ctx.db
      .query('leagueGames')
      .withIndex('by_seasonId_and_date_and_startTime', (q) => q.eq('seasonId', season._id))
      .first();
    const teamIds = new Map<string, Id<'teams'>>();
    for (const { name } of demo.teams) {
      const team = await teamWithSortName(ctx, season._id, name);
      if (team) teamIds.set(name, team._id);
    }
    if (teamIds.size < demo.teams.length) return inserted;
    if (game) {
      await insertDemoLeagueScores(ctx, people, season, teamIds);
      return inserted;
    }
    const insertGame = async ({
      daysFromStart,
      startTime,
      teams: [teamA, teamB],
    }: (typeof demo)['published'][number] | (typeof demo)['draft']) => {
      const date = addCalendarDays(season.startDate, daysFromStart);
      const gameId = await insertDraftGame(ctx, season, {
        teamAId: teamIds.get(teamA)!,
        teamBId: teamIds.get(teamB)!,
        date,
        startTime,
        locationId: league.locationIds[0],
      });
      return { gameId, date };
    };
    const published = [];
    for (const each of demo.published) published.push(await insertGame(each));
    await publishGames(ctx, season._id, published);
    await insertGame(demo.draft);
    await insertDemoLeagueScores(ctx, people, season, teamIds);
    return inserted;
  },
});

/** The players and the payment come in the run that inserts the team, so nothing removed is put back. */
export const insertDemoPlayerPricedTeam = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    const demo = DEMO_PLAYER_PRICED_TEAM;
    const found = await findSeasonBySlugs(ctx, demo.season);
    if (!found) return 0;
    const seasonId = found.season._id;
    const inserted = await insertSeasonTeams(ctx, seasonId, [demo], people);
    const team = await teamWithSortName(ctx, seasonId, demo.name);
    if (inserted === 0 || !team) return inserted;

    const userOf = async (email: string) => {
      const authUserId = people.find((person) => person.email === email)?.authUserId;
      if (authUserId === undefined) return null;
      return ctx.db
        .query('users')
        .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
        .unique();
    };
    const added = { source: 'invite', addedByUserId: team.captainUserId } as const;
    const player = await userOf(demo.playerEmail);
    if (player) await addRosterEntry(ctx, team, { ...added, userId: player._id });
    const guardian = await userOf(demo.guardianEmail);
    if (guardian) {
      await addMinorEntry(ctx, team, {
        ...added,
        guardianUserId: guardian._id,
        minorName: demo.minorName,
      });
    }

    const entry = await adultEntryInSeason(ctx, seasonId, team.captainUserId);
    const account = await connectedAccountOf(ctx, team.organizationId);
    const priced = await pricedPlayers(ctx, team);
    if (!entry || account?.stripeAccountId === undefined || priced === null) return inserted;
    const payer = { userId: team.captainUserId, email: null };
    const payment = await reservePlayerPayment(ctx, priced, entry, payer, {
      stripeAccountId: account.stripeAccountId,
      siteUrl: STAGING_ORIGIN,
    });
    const paid = await settleDemoPayment(ctx, payment, demo);
    await applyRefund(ctx, paid, {
      ...demoChargeReport(paid),
      refundedAmount: demo.refundedAmount,
    });
    return inserted;
  },
});

export const insertDemoCampRegistration = internalMutation({
  args: { authUserId: v.string(), account: demoCampRegistrationValidator },
  returns: v.boolean(),
  handler: async (ctx, { authUserId, account }) => {
    assertPreviewDeployment();
    const demo = DEMO_CAMP_REGISTRATIONS[account];
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findCampBySlugs(ctx, organization, demo.campSlug));
    if (!found) return false;
    const session = (
      await ctx.db
        .query('campSessions')
        .withIndex('by_campId_and_startDate', (q) => q.eq('campId', found.camp._id))
        .take(CAMP_SESSIONS_LIMIT)
    ).find((row) => row.name === demo.sessionName);
    if (!session || session.registeredCount >= session.places) return false;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return false;
    const held = await ctx.db
      .query('campRegistrations')
      .withIndex('by_sessionId_and_userId_and_participantKey', (q) =>
        q.eq('sessionId', session._id).eq('userId', user._id),
      )
      .first();
    if (held) return false;
    const registrationId = await insertCampRegistration(ctx, session, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, demo.participant),
      ageConfirmedAt: Date.now(),
    });
    if (account === DEMO_REGISTRATION_PAYMENT.account) {
      const registration = await ctx.db.get('campRegistrations', registrationId);
      await payForDemoRegistration(ctx, registration, DEMO_REGISTRATION_PAYMENT);
    }
    return true;
  },
});

export const insertDemoTrainingRegistration = internalMutation({
  args: { authUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const demo = DEMO_TRAINING_REGISTRATION;
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findTrainingBySlugs(ctx, organization, demo.trainingSlug));
    if (found?.program.status !== 'published') return false;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return false;
    const held = await ctx.db
      .query('trainingRegistrations')
      .withIndex('by_trainingId_and_userId_and_participantKey', (q) =>
        q.eq('trainingId', found.training._id).eq('userId', user._id),
      )
      .first();
    if (held) return false;
    const classes = await classesToAttend(ctx, found.training._id, dateAtUtcMinus12(Date.now()));
    if (classes.length === 0 || classes.some((row) => row.registeredCount >= row.places)) {
      return false;
    }
    await insertTrainingSeriesRegistration(ctx, found.training, classes, {
      userId: user._id,
      participant: demo.participant,
    });
    return true;
  },
});

export const insertDemoPaidClass = internalMutation({
  args: { authUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const demo = DEMO_PAID_CLASS;
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findTrainingBySlugs(ctx, organization, demo.trainingSlug));
    if (found?.program.status !== 'published') return false;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return false;
    const held = await ctx.db
      .query('trainingRegistrations')
      .withIndex('by_trainingId_and_userId_and_participantKey', (q) =>
        q.eq('trainingId', found.training._id).eq('userId', user._id),
      )
      .first();
    if (held) return false;
    const [first] = await classesToAttend(ctx, found.training._id, dateAtUtcMinus12(Date.now()));
    if (first === undefined || first.registeredCount >= first.places) return false;
    const registrationId = await insertTrainingClassRegistration(ctx, found.training, first, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, demo.participant),
    });
    const registration = await ctx.db.get('trainingRegistrations', registrationId);
    await payForDemoRegistration(ctx, registration, demo);
    return true;
  },
});

export const insertDemoTrainingWaitlist = internalMutation({
  args: { holderAuthUserId: v.string(), waitingAuthUserId: v.string() },
  returns: v.object({ registrations: v.number(), entries: v.number() }),
  handler: async (ctx, { holderAuthUserId, waitingAuthUserId }) => {
    assertPreviewDeployment();
    const none = { registrations: 0, entries: 0 };
    const demo = DEMO_TRAINING_WAITLIST;
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findTrainingBySlugs(ctx, organization, demo.trainingSlug));
    if (found?.program.status !== 'published') return none;
    const userOf = (authUserId: string) =>
      ctx.db
        .query('users')
        .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
        .unique();
    const holder = await userOf(holderAuthUserId);
    const waiting = await userOf(waitingAuthUserId);
    if (!holder || !waiting) return none;
    const held = await ctx.db
      .query('trainingRegistrations')
      .withIndex('by_trainingId_and_userId_and_participantKey', (q) =>
        q.eq('trainingId', found.training._id).eq('userId', holder._id),
      )
      .first();
    const entered = await ctx.db
      .query('trainingWaitlistEntries')
      .withIndex('by_trainingId_and_userId_and_participantKey', (q) =>
        q.eq('trainingId', found.training._id).eq('userId', waiting._id),
      )
      .first();
    if (held || entered) return none;
    const classes = await classesToAttend(ctx, found.training._id, dateAtUtcMinus12(Date.now()));
    if (classes.length === 0 || classes.some((row) => row.registeredCount >= row.places)) {
      return none;
    }
    await insertTrainingSeriesRegistration(ctx, found.training, classes, {
      userId: holder._id,
      participant: demo.holding,
    });
    await insertTrainingWaitlistEntry(ctx, found.training, {
      userId: waiting._id,
      participant: await participantNamed(ctx, waiting._id, demo.waiting),
    });
    return { registrations: 1, entries: 1 };
  },
});

export const insertDemoTrainingClassWaitlist = internalMutation({
  args: { waitingAuthUserId: v.string() },
  returns: v.number(),
  handler: async (ctx, { waitingAuthUserId }) => {
    assertPreviewDeployment();
    const demo = DEMO_TRAINING_CLASS_WAITLIST;
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findTrainingBySlugs(ctx, organization, demo.trainingSlug));
    if (found?.program.status !== 'published') return 0;
    const waiting = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', waitingAuthUserId))
      .unique();
    if (!waiting) return 0;
    if ((await waitingClassEntriesOfUser(ctx, found.training._id, waiting._id)).length > 0) {
      return 0;
    }
    const classes = await classesToAttend(ctx, found.training._id, dateAtUtcMinus12(Date.now()));
    const trainingClass = classes[demo.classIndex];
    if (trainingClass === undefined || trainingClass.registeredCount < trainingClass.places) {
      return 0;
    }
    await insertTrainingWaitlistEntry(ctx, found.training, {
      userId: waiting._id,
      participant: await participantNamed(ctx, waiting._id, demo.waiting),
      classId: trainingClass._id,
    });
    return 1;
  },
});

export const insertDemoCampWaitlist = internalMutation({
  args: { authUserId: v.string() },
  returns: v.number(),
  handler: async (ctx, { authUserId }) => {
    assertPreviewDeployment();
    const demo = DEMO_CAMP_WAITLIST;
    const organization = await organizationBySlug(ctx, demo.organizationSlug);
    const found = organization && (await findCampBySlugs(ctx, organization, demo.campSlug));
    if (!found) return 0;
    const session = (
      await ctx.db
        .query('campSessions')
        .withIndex('by_campId_and_startDate', (q) => q.eq('campId', found.camp._id))
        .take(CAMP_SESSIONS_LIMIT)
    ).find((row) => row.name === demo.sessionName);
    if (!session) return 0;
    const user = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
      .unique();
    if (!user) return 0;
    const heldPlace = await ctx.db
      .query('campRegistrations')
      .withIndex('by_sessionId_and_userId_and_participantKey', (q) =>
        q.eq('sessionId', session._id).eq('userId', user._id),
      )
      .first();
    const waiting = await ctx.db
      .query('campWaitlistEntries')
      .withIndex('by_sessionId_and_userId_and_participantKey', (q) =>
        q.eq('sessionId', session._id).eq('userId', user._id),
      )
      .first();
    if (heldPlace || waiting || session.registeredCount >= session.places) return 0;
    await insertCampRegistration(ctx, session, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, demo.holding),
      ageConfirmedAt: Date.now(),
    });
    await insertCampWaitlistEntry(ctx, session._id, {
      userId: user._id,
      participant: await participantNamed(ctx, user._id, demo.waiting),
      ageConfirmedAt: Date.now(),
    });
    return 1;
  },
});

/**
 * Inserts each demo free agent whose account is in `people` (auth user ids by address) and who has no
 * free-agent row and no roster entry in its season yet, through the roster writer. Returns the free
 * agents inserted.
 */
export const insertDemoFreeAgents = internalMutation({
  args: { people: v.array(v.object({ email: v.string(), authUserId: v.string() })) },
  returns: v.number(),
  handler: async (ctx, { people }) => {
    assertPreviewDeployment();
    let inserted = 0;
    for (const freeAgent of DEMO_FREE_AGENTS) {
      const authUserId = people.find((person) => person.email === freeAgent.email)?.authUserId;
      if (authUserId === undefined) continue;
      const found = await findSeasonBySlugs(ctx, freeAgent.season);
      if (!found) continue;
      const user = await ctx.db
        .query('users')
        .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
        .unique();
      if (!user) continue;
      if (await freeAgentInSeason(ctx, found.season._id, user._id)) continue;
      if (await adultEntryInSeason(ctx, found.season._id, user._id)) continue;
      const { _id } = await insertFreeAgent(ctx, found.season, user._id);
      const paid = DEMO_PAID_FREE_AGENTS.find(({ email }) => email === freeAgent.email);
      if (paid) {
        await payForDemoFreeAgent(ctx, found, { freeAgentId: _id, userId: user._id }, paid);
      }
      inserted++;
    }
    if (await insertDemoPlacedFreeAgent(ctx, people)) inserted++;
    return inserted;
  },
});

async function insertDemoPlacedFreeAgent(
  ctx: MutationCtx,
  people: readonly { email: string; authUserId: string }[],
): Promise<boolean> {
  const authUserId = people.find(
    (person) => person.email === DEMO_PLACED_FREE_AGENT.email,
  )?.authUserId;
  if (authUserId === undefined) return false;
  const found = await findSeasonBySlugs(ctx, DEMO_TEAM_SEASON);
  if (!found) return false;
  const seasonId = found.season._id;
  const team = await teamWithSortName(ctx, seasonId, DEMO_PLACED_FREE_AGENT.teamName);
  if (!team) return false;
  const user = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  if (!user) return false;
  if (await freeAgentInSeason(ctx, seasonId, user._id)) return false;
  if (await adultEntryInSeason(ctx, seasonId, user._id)) return false;
  await insertPlacedFreeAgent(ctx, team, user._id);
  return true;
}

interface AccountOutcome {
  code: AccountCode;
  authUserId?: string;
}

// With verification on, Better Auth answers a sign-up for an existing address with a made-up user,
// so the answered id is only compared with the id a lookup by email finds.
type SignUpOutcome =
  | { kind: 'answered'; answeredId: string }
  | { kind: 'rejected'; code: AccountCode }
  | { kind: 'present' };

function authErrorOf(error: unknown): { code?: string; status?: unknown } | null {
  if (typeof error !== 'object' || error === null) return null;
  if ((error as { name?: unknown }).name !== 'APIError') return null;
  const { body, status, statusCode } = error as {
    body?: { code?: unknown };
    status?: unknown;
    statusCode?: unknown;
  };
  const code = typeof body?.code === 'string' ? body.code : undefined;
  return { code, status: status ?? statusCode };
}

/**
 * Signs the account up through Better Auth, with the 18+ confirmation, and maps a failure by its
 * error code or status, never by message text (`better-auth` 1.7.18, `sign-up.mjs` and the
 * `haveIBeenPwned` plugin): the length and breach codes are `rejected`, a breach check that could
 * not run (status 500, no code) is `check_unavailable`, an address that already exists, or that a
 * concurrent run took during the create, is `present`, and anything else throws a message that
 * holds neither the password nor Better Auth's text.
 */
async function signUp(
  auth: ReturnType<typeof createAuth>,
  { email, name }: { email: string; name: string },
  password: string,
  label: string,
): Promise<SignUpOutcome> {
  try {
    // The 18+ field is this app's (convex/auth.ts), so Better Auth's body type does not list it.
    const body = { name, email, password, [ADULT_CONFIRMATION_FIELD]: true };
    const { user } = await auth.api.signUpEmail({ body });
    return { kind: 'answered', answeredId: user.id };
  } catch (error) {
    const failure = authErrorOf(error);
    const code = failure?.code;
    if (code === 'PASSWORD_TOO_SHORT') return { kind: 'rejected', code: 'rejected:too_short' };
    if (code === 'PASSWORD_TOO_LONG') return { kind: 'rejected', code: 'rejected:too_long' };
    if (code === 'PASSWORD_COMPROMISED') return { kind: 'rejected', code: 'rejected:breached' };
    if (code === undefined && failure !== null) {
      if (failure.status === 'INTERNAL_SERVER_ERROR' || failure.status === 500) {
        return { kind: 'rejected', code: 'rejected:check_unavailable' };
      }
    }
    if (code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' || code === 'FAILED_TO_CREATE_USER') {
      return { kind: 'present' };
    }
    const named = code !== undefined && /^[A-Z_]{1,60}$/.test(code) ? ` (${code})` : '';
    // eslint-disable-next-line preserve-caught-error -- the cause is dropped on purpose: only its constant code is named, so no message from Better Auth reaches the build log.
    throw new Error(`seed:demo could not create the ${label} demo account${named}`);
  }
}

/** Demo accounts sign in on a backend with sending on too, such as a tester's local backend. */
async function markEmailVerified(ctx: ActionCtx, email: string): Promise<void> {
  await ctx.runMutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: 'user',
      where: [{ field: 'email', value: email.toLowerCase() }],
      update: { emailVerified: true },
    },
  });
}

async function verifyExistingAccount(
  found: { status: 'noCredential' } | { status: 'found'; authUserId: string; hash: string },
  password: string,
): Promise<AccountOutcome> {
  if (found.status === 'noCredential') return { code: 'conflict' };
  const verified = await verifyPassword({ hash: found.hash, password });
  return verified ? { code: 'exists', authUserId: found.authUserId } : { code: 'conflict' };
}

/**
 * An existing account is verified against its stored hash, never by a sign-in, because a failed
 * sign-in counts toward the per-address throttle. It is never rewritten: a mismatch is `conflict`
 * and gets no role.
 */
async function ensureAccount(
  ctx: ActionCtx,
  auth: ReturnType<typeof createAuth>,
  key: AccountKey,
  password: string,
): Promise<AccountOutcome> {
  const { email } = DEMO_ACCOUNTS[key];
  const found = await ctx.runQuery(internal.seed.findDemoCredential, { account: key });
  if (found.status !== 'absent') return verifiedIfExists(ctx, email, found, password);

  const signedUp = await signUp(auth, DEMO_ACCOUNTS[key], password, key);
  if (signedUp.kind === 'rejected') return { code: signedUp.code };

  const again = await ctx.runQuery(internal.seed.findDemoCredential, { account: key });
  if (again.status === 'absent') {
    throw new Error(`seed:demo could not create the ${key} demo account and found none`);
  }
  if (
    signedUp.kind === 'answered' &&
    again.status === 'found' &&
    again.authUserId === signedUp.answeredId
  ) {
    await markEmailVerified(ctx, email);
    return { code: 'created', authUserId: again.authUserId };
  }
  // Another run took the address between the lookup and the create.
  return verifiedIfExists(ctx, email, again, password);
}

async function verifiedIfExists(
  ctx: ActionCtx,
  email: string,
  found: { status: 'noCredential' } | { status: 'found'; authUserId: string; hash: string },
  password: string,
): Promise<AccountOutcome> {
  const outcome = await verifyExistingAccount(found, password);
  if (outcome.code === 'exists') await markEmailVerified(ctx, email);
  return outcome;
}

/** Answers the person's auth user id, or `null` when sign-up refused it this run (a later run tries again). */
async function ensureFictionalUser(
  ctx: ActionCtx,
  auth: ReturnType<typeof createAuth>,
  person: { email: string; name: string },
): Promise<string | null> {
  const existing = await ctx.runQuery(internal.seed.findFictionalDemoUser, { email: person.email });
  if (existing !== null) return existing;
  // Made here and discarded, so the account has no usable password.
  const signedUp = await signUp(auth, person, generateInviteToken(), 'fictional user');
  if (signedUp.kind === 'rejected') return null;
  const authUserId = await ctx.runQuery(internal.seed.findFictionalDemoUser, {
    email: person.email,
  });
  if (signedUp.kind === 'answered' && authUserId === signedUp.answeredId) {
    await markEmailVerified(ctx, person.email);
  }
  return authUserId;
}

/**
 * An action because Better Auth's sign-up needs one. A missing, too short, too long, or breached
 * password, or an unreachable breach check, creates no account and does not fail the build; the
 * data is still seeded. The password is read once, here, and goes only to Better Auth and
 * `verifyPassword`: never to another Convex function, a result, an error, or a log.
 */
export const demo = internalAction({
  args: {},
  returns: demoResultValidator,
  handler: async (ctx): Promise<DemoResult> => {
    assertPreviewDeployment();
    const data = await ctx.runMutation(internal.seed.insertDemoData, {});
    const logos = await ensureDemoLogos(ctx);
    const invites =
      (await ctx.runMutation(internal.seed.insertDemoInvite, {
        tokenHash: await hashInviteToken(generateInviteToken()),
      })) +
      (await ctx.runMutation(internal.seed.insertDemoCoachInvite, {
        tokenHash: await hashInviteToken(generateInviteToken()),
      }));

    const password = env.DEMO_ACCOUNT_PASSWORD;
    const accounts: Record<AccountKey, AccountCode> = {
      owner: 'skipped:unset',
      admin: 'skipped:unset',
      organizer: 'skipped:unset',
      coach: 'skipped:unset',
      player: 'skipped:unset',
      captain: 'skipped:unset',
      guardian: 'skipped:unset',
    };
    let memberships = 0;
    let teams = 0;
    let teamInvites = 0;
    let freeAgents = 0;
    let campRegistrations = 0;
    let campWaitlistEntries = 0;
    let trainingRegistrations = 0;
    let trainingWaitlistEntries = 0;
    if (password !== undefined && password !== '') {
      const auth = createAuth(ctx);
      const people: { email: string; authUserId: string }[] = [];
      for (const key of ACCOUNT_KEYS) {
        const outcome = await ensureAccount(ctx, auth, key, password);
        accounts[key] = outcome.code;
        if (outcome.authUserId !== undefined) {
          people.push({ email: DEMO_ACCOUNTS[key].email, authUserId: outcome.authUserId });
          memberships += await ctx.runMutation(internal.seed.grantDemoMemberships, {
            authUserId: outcome.authUserId,
            account: key,
          });
        }
      }
      // The demo teams are data for the demo accounts to see, so none is seeded while no account exists.
      if (people.length > 0) {
        for (const person of FICTIONAL_PEOPLE) {
          const authUserId = await ensureFictionalUser(ctx, auth, person);
          if (authUserId !== null) people.push({ email: person.email, authUserId });
        }
        teams = await ctx.runMutation(internal.seed.insertDemoTeams, { captains: people });
        teamInvites = await ctx.runMutation(internal.seed.insertDemoTeamInvites, {});
        const player = people.find((account) => account.email === DEMO_TEAM_PLAYER.email);
        if (player) {
          await ctx.runMutation(internal.seed.insertDemoTeamPlayer, {
            authUserId: player.authUserId,
          });
        }
        teamInvites += await ctx.runMutation(internal.seed.insertDemoTournamentInvites, { people });
        freeAgents = await ctx.runMutation(internal.seed.insertDemoFreeAgents, { people });
        const guardian = people.find((account) => account.email === DEMO_MINOR.guardianEmail);
        if (guardian) {
          await ctx.runMutation(internal.seed.insertDemoSavedMinors, {
            authUserId: guardian.authUserId,
          });
          await ctx.runMutation(internal.seed.insertDemoMinor, {
            authUserId: guardian.authUserId,
          });
        }
        await ctx.runMutation(internal.seed.insertDemoTeamPayment, {});
        await ctx.runMutation(internal.seed.insertDemoTournamentPayment, { people });
        const organizer = people.find(({ email }) => email === DEMO_OFFLINE_PAYMENT.organizerEmail);
        if (organizer) {
          await ctx.runMutation(internal.seed.insertDemoOfflinePayment, {
            organizerAuthUserId: organizer.authUserId,
          });
        }
        teams += await ctx.runMutation(internal.seed.insertDemoFeeLimit, { people });
        teams += await ctx.runMutation(internal.seed.insertDemoPaidTeam, { people });
        teams += await ctx.runMutation(internal.seed.insertDemoPlayerPricedTeam, { people });
        teams += await ctx.runMutation(internal.seed.insertDemoSchedule, { people });
        for (const account of CAMP_REGISTRATION_ACCOUNTS) {
          const holder = people.find(
            (person) => person.email === DEMO_CAMP_REGISTRATIONS[account].email,
          );
          if (!holder) continue;
          const inserted = await ctx.runMutation(internal.seed.insertDemoCampRegistration, {
            authUserId: holder.authUserId,
            account,
          });
          if (inserted) campRegistrations++;
        }
        const trainee = people.find((person) => person.email === DEMO_TRAINING_REGISTRATION.email);
        if (trainee) {
          const inserted = await ctx.runMutation(internal.seed.insertDemoTrainingRegistration, {
            authUserId: trainee.authUserId,
          });
          if (inserted) trainingRegistrations++;
        }
        const classPayer = people.find((person) => person.email === DEMO_PAID_CLASS.email);
        if (classPayer) {
          const inserted = await ctx.runMutation(internal.seed.insertDemoPaidClass, {
            authUserId: classPayer.authUserId,
          });
          if (inserted) trainingRegistrations++;
        }
        const waitingGuardian = people.find(
          (person) => person.email === DEMO_CAMP_REGISTRATIONS.guardian.email,
        );
        if (waitingGuardian) {
          campWaitlistEntries = await ctx.runMutation(internal.seed.insertDemoCampWaitlist, {
            authUserId: waitingGuardian.authUserId,
          });
        }
        const holder = people.find((person) => person.email === DEMO_TRAINING_WAITLIST.holderEmail);
        const waiter = people.find(
          (person) => person.email === DEMO_TRAINING_WAITLIST.waitingEmail,
        );
        if (holder && waiter) {
          const waitlist = await ctx.runMutation(internal.seed.insertDemoTrainingWaitlist, {
            holderAuthUserId: holder.authUserId,
            waitingAuthUserId: waiter.authUserId,
          });
          trainingRegistrations += waitlist.registrations;
          trainingWaitlistEntries = waitlist.entries;
        }
        const classWaiter = people.find(
          (person) => person.email === DEMO_TRAINING_CLASS_WAITLIST.waitingEmail,
        );
        if (classWaiter) {
          trainingWaitlistEntries += await ctx.runMutation(
            internal.seed.insertDemoTrainingClassWaitlist,
            { waitingAuthUserId: classWaiter.authUserId },
          );
        }
      }
    }
    return {
      ...data,
      logos,
      memberships,
      invites,
      teams,
      teamInvites,
      freeAgents,
      campRegistrations,
      campWaitlistEntries,
      trainingRegistrations,
      trainingWaitlistEntries,
      accounts,
    };
  },
});
