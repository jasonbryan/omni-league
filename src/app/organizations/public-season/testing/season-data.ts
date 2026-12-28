import { ORGANIZATION } from '../../public-league/testing/league-data';
import type {
  PublicLeagueStandings,
  PublicSeasonSchedule,
} from '../../../../../convex/lib/publicPage';
import { LEAGUE_STANDINGS_NOTES, standingsColumns } from '../../../../../convex/lib/standings';
import type { PublicSeasonData, PublicSeasonTeams, PublicSeasonView } from '../public-season-view';

export { ORGANIZATION };

export const SUMMER_2027: PublicSeasonData = {
  organization: { name: ORGANIZATION.name, slug: ORGANIZATION.slug },
  league: {
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sportName: 'Beach volleyball',
    locationNames: ['North Beach Sand Courts'],
    divisionLabel: 'Coed · 4v4 · Rec',
    locations: [
      { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' },
    ],
    upcomingSeasons: [
      {
        name: 'Summer 2027',
        slug: 'summer-2027',
        startDate: '2027-06-06',
        registrationDeadline: '2027-05-23',
      },
    ],
  },
  name: 'Summer 2027',
  slug: 'summer-2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  formatName: '4v4',
  minimumRosterSize: 4,
  teamPriceCents: 40000,
  playerPriceCents: 0,
  feeShownToPayer: false,
};

/** Invented names, in the order `sortName` gives. */
export const TEAM_NAMES = [
  'Block Party',
  'Bump Set Sunburn',
  'Dig Deep',
  'Net Gains',
  'Pier Pressure',
  'Sand Sharks',
  'Spike Lee',
];

export function teamsPage(page: number, names: readonly string[] = TEAM_NAMES): PublicSeasonTeams {
  const total = names.length;
  return {
    rows: names.slice((page - 1) * 5, page * 5).map((name) => ({ name })),
    page,
    pageCount: Math.ceil(total / 5),
    total,
  };
}

export const NO_TEAMS: PublicSeasonTeams = { rows: [], page: 1, pageCount: 0, total: 0 };

const LOCATION = 'North Beach Sand Courts';

export const SCHEDULE: PublicSeasonSchedule = [
  {
    date: '2027-06-06',
    startTime: '18:00',
    teamAName: 'Dig Deep',
    teamBName: 'Net Gains',
    locationName: LOCATION,
  },
  {
    date: '2027-06-06',
    startTime: '19:00',
    teamAName: 'Block Party',
    teamBName: 'Spike Lee',
    locationName: LOCATION,
  },
  {
    date: '2027-06-13',
    startTime: '18:00',
    teamAName: 'Spike Lee',
    teamBName: 'Dig Deep',
    locationName: LOCATION,
  },
];

/** A played game, a tie, a forfeit, and a game with no result yet. */
export const PLAYED_SCHEDULE: PublicSeasonSchedule = [
  { ...SCHEDULE[0], score: { kind: 'sets', sets: [{ a: 21, b: 17 }] }, winner: 0 },
  { ...SCHEDULE[1], score: { kind: 'goals', a: 1, b: 1 } },
  { ...SCHEDULE[2], winner: 1, forfeit: 0 },
  { ...SCHEDULE[2], startTime: '19:00' },
];

export const PLAYED_RESULTS = [
  '21–17. Dig Deep won.',
  '1–1. The game ended in a tie.',
  'Spike Lee forfeited. Dig Deep won.',
  null,
];

/** A season with no published game, which hides the section. */
export const NO_STANDINGS: PublicLeagueStandings = {
  columns: standingsColumns('beachVolleyball'),
  rows: [],
  hasResult: false,
  note: LEAGUE_STANDINGS_NOTES.beachVolleyball,
};

/** Two teams share second place. */
export const STANDINGS: PublicLeagueStandings = {
  ...NO_STANDINGS,
  rows: [
    { place: 1, name: 'Dig Deep', cells: ['1', '1', '0', '100%', '+4'] },
    { place: 2, name: 'Block Party', cells: ['0', '0', '0', '0%', '0'] },
    { place: 2, name: 'Spike Lee', cells: ['0', '0', '0', '0%', '0'] },
    { place: 4, name: 'Net Gains', cells: ['1', '0', '1', '0%', '-4'] },
  ],
  hasResult: true,
};

export function seasonQueryResults(
  options: {
    season?: PublicSeasonData | null;
    teams?: PublicSeasonTeams;
    schedule?: PublicSeasonSchedule;
    standings?: PublicLeagueStandings | null;
  } = {},
): Record<string, unknown> {
  return {
    'seasons:getPublicPage': options.season === undefined ? SUMMER_2027 : options.season,
    'teams:listPublic': options.teams ?? teamsPage(1),
    'leagueGames:listPublic': options.schedule ?? SCHEDULE,
    'leagueStandings:forSeason': options.standings === undefined ? NO_STANDINGS : options.standings,
  };
}

export const SUMMER_2027_VIEW: PublicSeasonView = {
  season: SUMMER_2027,
  teams: teamsPage(1),
};

/** A saved copy made before the field existed lacks it. */
export function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key)) as Omit<T, K>;
}
