import { v, type Infer, type Validator } from 'convex/values';
import { programTypeValidator } from './programs';
import { scoreValidator, sportValidator } from './sports';
import { tournamentDetailsValidator } from './tournamentDetails';

export const publicSportValidator = v.object({
  key: sportValidator,
  segment: v.string(),
  name: v.string(),
  leagueCount: v.number(),
  locationCount: v.number(),
});

export const publicPageValidator = v.object({
  name: v.string(),
  slug: v.string(),
  cityState: v.optional(v.string()),
  logoUrl: v.optional(v.string()),
  leagueCount: v.number(),
  locationCount: v.number(),
  sportCount: v.number(),
  sports: v.array(publicSportValidator),
});

export type PublicPage = Infer<typeof publicPageValidator>;

export const getPublicPageReturns = v.union(v.null(), publicPageValidator);

const publicLocationValidator = v.object({
  name: v.string(),
  address: v.string(),
  sportNames: v.optional(v.array(v.string())),
});

const publicLeagueSeasonValidator = v.object({
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  isFull: v.optional(v.boolean()),
});

const publicLeagueValidator = v.object({
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  locationNames: v.array(v.string()),
  divisionLabel: v.optional(v.string()),
  seasons: v.optional(v.array(publicLeagueSeasonValidator)),
});

function publicListValidator<Row extends Validator<unknown, 'required', string>>(row: Row) {
  return v.object({
    rows: v.array(row),
    page: v.number(),
    pageCount: v.number(),
    total: v.number(),
  });
}

const publicLeagueOrganizationValidator = v.object({
  name: v.string(),
  slug: v.string(),
  logoUrl: v.optional(v.string()),
});

export const publicLeagueFacetsValidator = v.array(
  v.object({
    gender: v.optional(v.string()),
    playersPerSide: v.optional(v.number()),
    level: v.optional(v.string()),
    ageGroup: v.optional(v.string()),
  }),
);

export type PublicLeagueFacets = Infer<typeof publicLeagueFacetsValidator>;

const searchLeagueValidator = v.object({
  organization: publicLeagueOrganizationValidator,
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  locationNames: v.array(v.string()),
  divisionLabel: v.optional(v.string()),
  seasons: v.array(publicLeagueSeasonValidator),
});

export const searchLeaguesValidator = v.object({
  rows: v.array(searchLeagueValidator),
  more: v.boolean(),
  suggestions: v.optional(v.array(v.string())),
  facets: v.optional(publicLeagueFacetsValidator),
});

export type SearchLeagues = Infer<typeof searchLeaguesValidator>;

export const searchLeaguesBySportValidator = v.object({
  ...publicListValidator(searchLeagueValidator).fields,
  facets: publicLeagueFacetsValidator,
});

export type SearchLeaguesBySport = Infer<typeof searchLeaguesBySportValidator>;

const publicCampRowFields = {
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  minimumAge: v.number(),
  maximumAge: v.number(),
  locationNames: v.array(v.string()),
};

const publicCampSessionFields = {
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  placesLeft: v.number(),
};

const publicCampListRowFields = {
  ...publicCampRowFields,
  coachNames: v.array(v.string()),
  lastSessionEndDate: v.string(),
  sessions: v.array(v.object({ name: v.string(), ...publicCampSessionFields })),
};

const publicTrainingPatternFields = {
  weekday: v.number(),
  startTime: v.string(),
  endTime: v.string(),
  firstDate: v.string(),
  registrationDeadline: v.string(),
};

const publicTrainingListRowFields = {
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  coachNames: v.array(v.string()),
  minimumAge: v.optional(v.number()),
  maximumAge: v.optional(v.number()),
  locationNames: v.array(v.string()),
  ...publicTrainingPatternFields,
  weeks: v.number(),
  lastClassDate: v.string(),
};

const searchProgramLeagueValidator = v.object({
  type: v.literal('league'),
  ...searchLeagueValidator.fields,
});

const searchProgramTournamentValidator = v.object({
  type: v.literal('tournament'),
  organization: publicLeagueOrganizationValidator,
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  locationNames: v.array(v.string()),
  divisionLabel: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  isFull: v.optional(v.boolean()),
});

const searchProgramCampValidator = v.object({
  type: v.literal('camp'),
  organization: publicLeagueOrganizationValidator,
  ...publicCampListRowFields,
});

const searchProgramTrainingValidator = v.object({
  type: v.literal('training'),
  organization: publicLeagueOrganizationValidator,
  ...publicTrainingListRowFields,
});

const searchProgramValidator = v.union(
  searchProgramLeagueValidator,
  searchProgramTournamentValidator,
  searchProgramCampValidator,
  searchProgramTrainingValidator,
);

export type SearchProgramRow = Infer<typeof searchProgramValidator>;

const programTypeCountsValidator = v.array(
  v.object({ type: programTypeValidator, count: v.number() }),
);

export const searchProgramsValidator = v.object({
  rows: v.array(searchProgramValidator),
  more: v.boolean(),
  suggestions: v.optional(v.array(v.string())),
  facets: v.optional(publicLeagueFacetsValidator),
  typeCounts: programTypeCountsValidator,
});

export type SearchPrograms = Infer<typeof searchProgramsValidator>;

export const searchProgramsBrowseValidator = v.object({
  ...publicListValidator(searchProgramValidator).fields,
  facets: publicLeagueFacetsValidator,
  typeCounts: programTypeCountsValidator,
});

export type SearchProgramsBrowse = Infer<typeof searchProgramsBrowseValidator>;

const searchOrganizationValidator = v.object({
  name: v.string(),
  slug: v.string(),
  sportNames: v.array(v.string()),
  cityState: v.optional(v.string()),
  logoUrl: v.optional(v.string()),
});

export const searchOrganizationsValidator = publicListValidator(searchOrganizationValidator);

export type SearchOrganizations = Infer<typeof searchOrganizationsValidator>;

export const publicLocationsValidator = publicListValidator(publicLocationValidator);

export const publicLeaguesValidator = publicListValidator(publicLeagueValidator);

export type PublicLocations = Infer<typeof publicLocationsValidator>;
export type PublicLeagues = Infer<typeof publicLeaguesValidator>;

const publicLeaguePageSeasonValidator = v.object({
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  minimumRosterSize: v.number(),
  isFull: v.optional(v.boolean()),
});

export const publicLeaguePageValidator = v.object({
  organization: publicLeagueOrganizationValidator,
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  divisionLabel: v.optional(v.string()),
  locationNames: v.array(v.string()),
  locations: v.optional(v.array(v.object({ name: v.string(), address: v.string() }))),
  seasons: v.optional(v.array(publicLeaguePageSeasonValidator)),
});

export type PublicLeaguePage = Infer<typeof publicLeaguePageValidator>;

export const getLeaguePublicPageReturns = v.union(v.null(), publicLeaguePageValidator);

const publicSeasonValidator = v.object({
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.optional(v.string()),
  formatName: v.string(),
  isFull: v.optional(v.boolean()),
});

export const publicSeasonsValidator = publicListValidator(publicSeasonValidator);

export type PublicSeasons = Infer<typeof publicSeasonsValidator>;

const publicTeamPricesValidator = v.object({
  teamPriceCents: v.optional(v.number()),
  playerPriceCents: v.optional(v.number()),
  feeShownToPayer: v.optional(v.boolean()),
});

export type PublicTeamPrices = Infer<typeof publicTeamPricesValidator>;

const publicTrainingPricesValidator = v.object({
  seriesPriceCents: v.optional(v.number()),
  classPriceCents: v.optional(v.number()),
  feeShownToPayer: v.optional(v.boolean()),
});

export type PublicTrainingPrices = Infer<typeof publicTrainingPricesValidator>;

const publicSessionPriceFields = { priceCents: v.optional(v.number()) };
const publicFeePayerFields = { feeShownToPayer: v.optional(v.boolean()) };

export const publicSeasonPageValidator = v.object({
  organization: v.object({ name: v.string(), slug: v.string() }),
  league: v.object({
    name: v.string(),
    slug: v.string(),
    sportName: v.string(),
    locationNames: v.array(v.string()),
    divisionLabel: v.optional(v.string()),
    locations: v.optional(v.array(v.object({ name: v.string(), address: v.string() }))),
    upcomingSeasons: v.optional(
      v.array(
        v.object({
          name: v.string(),
          slug: v.string(),
          startDate: v.string(),
          registrationDeadline: v.string(),
          isFull: v.optional(v.boolean()),
        }),
      ),
    ),
  }),
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.optional(v.string()),
  formatName: v.string(),
  minimumRosterSize: v.number(),
  isFull: v.optional(v.boolean()),
  maxTeams: v.optional(v.number()),
  ...publicTeamPricesValidator.fields,
});

export type PublicSeasonPage = Infer<typeof publicSeasonPageValidator>;

export const publicTeamsValidator = publicListValidator(v.object({ name: v.string() }));

export type PublicTeams = Infer<typeof publicTeamsValidator>;

const publicGameSideValidator = v.union(v.literal(0), v.literal(1));

export const publicSeasonScheduleValidator = v.array(
  v.object({
    date: v.string(),
    startTime: v.string(),
    teamAName: v.string(),
    teamBName: v.string(),
    locationName: v.string(),
    winner: v.optional(publicGameSideValidator),
    score: v.optional(scoreValidator),
    forfeit: v.optional(publicGameSideValidator),
  }),
);

export type PublicSeasonSchedule = Infer<typeof publicSeasonScheduleValidator>;

export const getSeasonPublicPageReturns = v.union(v.null(), publicSeasonPageValidator);

const publicOpenSeasonValidator = v.object({
  name: v.string(),
  slug: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  minimumRosterSize: v.number(),
  isFull: v.optional(v.boolean()),
  ...publicTeamPricesValidator.fields,
  league: v.object({
    name: v.string(),
    slug: v.string(),
    sportName: v.string(),
    divisionLabel: v.optional(v.string()),
    locationNames: v.array(v.string()),
  }),
});

export const publicOpenSeasonsValidator = v.array(publicOpenSeasonValidator);

export type PublicOpenSeasons = Infer<typeof publicOpenSeasonsValidator>;

const publicBracketPlaceValidator = v.union(
  v.null(),
  v.object({ name: v.string(), seed: v.optional(v.number()) }),
);

const publicBracketGameValidator = v.object({
  teams: v.array(publicBracketPlaceValidator),
  bye: v.boolean(),
  winner: v.optional(publicGameSideValidator),
  score: v.optional(scoreValidator),
  forfeit: v.optional(publicGameSideValidator),
});

const publicBracketRoundsValidator = v.array(
  v.object({ name: v.string(), games: v.array(publicBracketGameValidator) }),
);

export const publicBracketValidator = v.object({
  winner: v.optional(v.string()),
  rounds: publicBracketRoundsValidator,
  losers: v.optional(publicBracketRoundsValidator),
  grandFinal: v.optional(
    v.object({
      games: v.array(publicBracketGameValidator),
      decidingGameIfNeeded: v.boolean(),
    }),
  ),
});

export type PublicBracket = Infer<typeof publicBracketValidator>;

const standingsColumnsValidator = v.array(v.object({ short: v.string(), label: v.string() }));

const standingsRowsValidator = v.array(
  v.object({ place: v.number(), name: v.string(), cells: v.array(v.string()) }),
);

export const publicLeagueStandingsValidator = v.object({
  columns: standingsColumnsValidator,
  rows: standingsRowsValidator,
  hasResult: v.boolean(),
  note: v.string(),
});

export type PublicLeagueStandings = Infer<typeof publicLeagueStandingsValidator>;

export const getLeagueStandingsReturns = v.union(v.null(), publicLeagueStandingsValidator);

export const publicPoolValidator = v.object({
  pool: v.string(),
  columns: standingsColumnsValidator,
  standings: standingsRowsValidator,
  tiebreakers: v.string(),
  games: v.array(
    v.object({
      round: v.number(),
      teams: v.array(v.string()),
      winner: v.optional(publicGameSideValidator),
      score: v.optional(scoreValidator),
      forfeit: v.optional(publicGameSideValidator),
    }),
  ),
});

export type PublicPool = Infer<typeof publicPoolValidator>;

export const publicTournamentPageValidator = v.object({
  ...tournamentDetailsValidator.fields,
  ...publicTeamPricesValidator.fields,
  isFull: v.optional(v.boolean()),
  bracket: v.optional(publicBracketValidator),
  pools: v.optional(v.array(publicPoolValidator)),
});

export type PublicTournamentPage = Infer<typeof publicTournamentPageValidator>;

export const getTournamentPublicPageReturns = v.union(v.null(), publicTournamentPageValidator);

const publicCampSessionValidator = v.object({
  sessionId: v.optional(v.id('campSessions')),
  name: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  dailyStartTime: v.optional(v.string()),
  dailyEndTime: v.optional(v.string()),
  placesLeft: v.number(),
  registrationDeadline: v.string(),
  ...publicSessionPriceFields,
});

export const publicCampPageValidator = v.object({
  organization: v.object({ name: v.string(), slug: v.string() }),
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  coachNames: v.array(v.string()),
  minimumAge: v.number(),
  maximumAge: v.number(),
  locations: v.array(v.object({ name: v.string(), address: v.string() })),
  ...publicFeePayerFields,
  sessions: v.array(publicCampSessionValidator),
});

export type PublicCampPage = Infer<typeof publicCampPageValidator>;

export const getCampPublicPageReturns = v.union(v.null(), publicCampPageValidator);

export const publicTrainingPageValidator = v.object({
  organization: v.object({ name: v.string(), slug: v.string() }),
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  coachNames: v.array(v.string()),
  minimumAge: v.optional(v.number()),
  maximumAge: v.optional(v.number()),
  locations: v.array(v.object({ name: v.string(), address: v.string() })),
  pattern: v.object({ ...publicTrainingPatternFields, weeks: v.number() }),
  everyClassCancelled: v.optional(v.boolean()),
  allowSingleRegistration: v.optional(v.boolean()),
  seriesWaitlist: v.optional(v.boolean()),
  ...publicTrainingPricesValidator.fields,
  classes: v.array(
    v.object({
      classId: v.optional(v.id('trainingClasses')),
      date: v.string(),
      startTime: v.string(),
      endTime: v.string(),
      placesLeft: v.number(),
    }),
  ),
});

export type PublicTrainingPage = Infer<typeof publicTrainingPageValidator>;

export const getTrainingPublicPageReturns = v.union(v.null(), publicTrainingPageValidator);

const publicTournamentRowFields = {
  isFull: v.optional(v.boolean()),
  name: v.string(),
  slug: v.string(),
  sportName: v.string(),
  divisionLabel: v.string(),
  locationNames: v.array(v.string()),
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
};

export const publicTournamentsValidator = publicListValidator(v.object(publicTournamentRowFields));

export type PublicTournaments = Infer<typeof publicTournamentsValidator>;

export const publicOpenTournamentsValidator = v.array(
  v.object({
    ...publicTournamentRowFields,
    minimumRosterSize: v.number(),
    ...publicTeamPricesValidator.fields,
  }),
);

export type PublicOpenTournaments = Infer<typeof publicOpenTournamentsValidator>;

export const publicCampsValidator = publicListValidator(v.object(publicCampListRowFields));

export type PublicCamps = Infer<typeof publicCampsValidator>;

export const publicOpenCampSessionsValidator = v.array(
  v.object({
    ...publicCampRowFields,
    sessionName: v.string(),
    ...publicCampSessionFields,
    ...publicSessionPriceFields,
    ...publicFeePayerFields,
  }),
);

export type PublicOpenCampSessions = Infer<typeof publicOpenCampSessionsValidator>;

export const publicTrainingsValidator = publicListValidator(v.object(publicTrainingListRowFields));

export type PublicTrainings = Infer<typeof publicTrainingsValidator>;
