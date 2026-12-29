import type { NamedScreen } from './screen';
import { COED_RESULTS, OPEN_DAY } from '../../find/testing/find-data';
import { ORGANIZATIONS } from '../../find/testing/organizations-data';
import {
  CAMP_PATH,
  campQueryResults,
  JUNIOR_CAMP,
  WEEK_1,
} from '../../organizations/public-camp/testing/camp-data';
import { leagueQueryResults } from '../../organizations/public-league/testing/league-data';
import {
  seasonQueryResults,
  STANDINGS,
} from '../../organizations/public-season/testing/season-data';
import {
  BEACH_OPEN,
  BEACH_OPEN_BRACKET,
  BEACH_OPEN_POOLS,
  TOURNAMENT_PATH,
  tournamentQueryResults,
} from '../../organizations/public-tournament/testing/tournament-data';
import {
  TRAINING_PATH,
  trainingQueryResults,
  TUESDAY_CLINIC,
} from '../../organizations/public-training/testing/training-data';
import {
  GULF_COAST,
  PAGED,
  queryResults,
  SAND,
  sandResults,
  sportQueryResults,
} from '../../organizations/testing/pages';

const SENDING_ON = { 'authEmail:sendingStatus': { enabled: true } };
const GOOGLE_ON = { 'auth:googleSignInEnabled': true };
const ORG_PATH = `/organizations/${GULF_COAST.slug}`;
const LEAGUE_PATH = `${ORG_PATH}/leagues/sunday-reverse-coed-4s`;

export const PUBLIC_SCREENS: NamedScreen[] = [
  {
    name: 'the landing page',
    url: '/',
    today: OPEN_DAY,
    answers: {},
    stops: { phone: 5, desktop: 5 },
  },
  {
    name: 'the sign-in page',
    url: '/sign-in',
    today: OPEN_DAY,
    answers: { ...SENDING_ON, ...GOOGLE_ON },
    stops: { phone: 7, desktop: 7 },
  },
  {
    name: 'the sign-up page',
    url: '/sign-up',
    today: OPEN_DAY,
    answers: { ...SENDING_ON, ...GOOGLE_ON },
    stops: { phone: 8, desktop: 8 },
  },
  {
    name: 'the forgot password page',
    url: '/forgot-password',
    today: OPEN_DAY,
    answers: SENDING_ON,
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the program search results',
    url: '/programs?q=coed',
    today: OPEN_DAY,
    answers: { 'search:programs': COED_RESULTS },
    stops: { phone: 11, desktop: 11 },
  },
  {
    name: 'the organization search results',
    url: '/programs',
    today: OPEN_DAY,
    answers: { 'search:organizations': ORGANIZATIONS },
    stops: { phone: 14, desktop: 14 },
  },
  {
    name: 'the organization page',
    url: ORG_PATH,
    today: OPEN_DAY,
    answers: queryResults(GULF_COAST),
    stops: { phone: 10, desktop: 11 },
  },
  {
    name: 'the sport view of an organization',
    url: `${ORG_PATH}/sports/soccer`,
    today: OPEN_DAY,
    answers: sportQueryResults(GULF_COAST, 'soccer'),
    stops: { phone: 7, desktop: 10 },
  },
  {
    name: 'a paged organization page',
    url: `/organizations/${PAGED.slug}`,
    today: OPEN_DAY,
    answers: queryResults({
      ...PAGED,
      leagues: PAGED.leagues.slice(0, 5),
      locations: PAGED.locations.slice(0, 5),
    }),
    stops: { phone: 15, desktop: 16 },
  },
  {
    name: 'an organization page with filters',
    url: `/organizations/${SAND.slug}`,
    today: OPEN_DAY,
    answers: sandResults(),
    stops: { phone: 9, desktop: 12 },
  },
  {
    name: 'the league page',
    url: LEAGUE_PATH,
    today: OPEN_DAY,
    answers: leagueQueryResults(),
    stops: { phone: 13, desktop: 13 },
  },
  {
    name: 'the season page',
    url: `${LEAGUE_PATH}/seasons/summer-2027`,
    today: OPEN_DAY,
    answers: seasonQueryResults({ standings: STANDINGS }),
    stops: { phone: 9, desktop: 9 },
  },
  {
    name: 'the tournament page',
    url: TOURNAMENT_PATH,
    today: OPEN_DAY,
    answers: tournamentQueryResults({
      ...BEACH_OPEN,
      teamPriceCents: 8000,
      playerPriceCents: 4000,
    }),
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the tournament page with pools and a bracket',
    url: TOURNAMENT_PATH,
    today: '2027-06-12',
    answers: tournamentQueryResults({
      ...BEACH_OPEN,
      pools: BEACH_OPEN_POOLS,
      bracket: BEACH_OPEN_BRACKET,
    }),
    stops: { phone: 4, desktop: 4 },
  },
  {
    name: 'the camp page',
    url: CAMP_PATH,
    today: '2027-06-01',
    signedIn: true,
    answers: {
      ...campQueryResults({
        ...JUNIOR_CAMP,
        sessions: JUNIOR_CAMP.sessions.map((session) => ({ ...session, priceCents: 15000 })),
        feeShownToPayer: true,
      }),
      'users:me': { name: 'Maya Okafor' },
      'campRegistrations:listMineForCamp': [WEEK_1],
      'campRegistrations:listMyMinorsForCamp': [],
      'campWaitlist:listMineForCamp': [],
      'campRegistrations:listPaymentDueForCamp': [WEEK_1],
    },
    stops: { phone: 6, desktop: 6 },
  },
  {
    name: 'the training page',
    url: TRAINING_PATH,
    today: '2027-01-15',
    answers: trainingQueryResults({
      ...TUESDAY_CLINIC,
      seriesPriceCents: 12000,
      classPriceCents: 2000,
    }),
    stops: { phone: 3, desktop: 3 },
  },
  {
    name: 'the not-found page',
    url: '/no-such-page',
    today: OPEN_DAY,
    answers: {},
    stops: { phone: 2, desktop: 2 },
  },
];
