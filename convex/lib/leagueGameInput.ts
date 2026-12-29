// Imports only `convex/values` and `convex/lib` files that import nothing from the server, so the app can import it.
import { v, type Infer } from 'convex/values';
import { isDailyTime } from './campSessionInput';
import { isCalendarDate } from './seasonInput';

export const SEASON_GAMES_LIMIT = 300;

export const leagueGameStatusValidator = v.union(v.literal('draft'), v.literal('published'));

export type LeagueGameStatus = Infer<typeof leagueGameStatusValidator>;

/** What an organizer enters for a game. */
export const leagueGameValuesFields = {
  teamAId: v.id('teams'),
  teamBId: v.id('teams'),
  date: v.string(),
  startTime: v.string(),
  locationId: v.id('locations'),
};

export const leagueGameValuesValidator = v.object(leagueGameValuesFields);

export type LeagueGameValues = Infer<typeof leagueGameValuesValidator>;

export type LeagueGameField = keyof LeagueGameValues;

// The order of the form, which is the order focus follows to the first invalid field.
export const LEAGUE_GAME_FIELDS: readonly LeagueGameField[] = [
  'teamAId',
  'teamBId',
  'date',
  'startTime',
  'locationId',
];

export type LeagueGameCode =
  | 'teamEmpty'
  | 'sameTeam'
  | 'teamBusy'
  | 'teamNotConfirmed'
  | 'dateEmpty'
  | 'dateInvalid'
  | 'dateInPast'
  | 'dateAfterSeason'
  | 'timeEmpty'
  | 'timeInvalid'
  | 'locationEmpty';

export interface LeagueGameError {
  field: LeagueGameField;
  code: LeagueGameCode;
  message: string;
}

const DATE = { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' } as const;
const GAME_DATE = new Intl.DateTimeFormat('en-US', DATE);
const GAME_DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', ...DATE });
const GAME_TIME = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

const midnight = (date: string) => new Date(`${date}T00:00:00Z`);

/** `Feb 20, 2027` */
export function formatGameDate(date: string): string {
  return GAME_DATE.format(midnight(date));
}

/** `Sat, Feb 20, 2027` */
export function formatGameDay(date: string): string {
  return GAME_DAY.format(midnight(date));
}

/** `6:00 PM`, as stored. Some engines write a narrow no-break space before PM, so the server and a browser would differ. */
export function formatGameTime(startTime: string): string {
  return GAME_TIME.format(new Date(`2000-01-01T${startTime}:00Z`)).replace(/\s/g, ' ');
}

export const LEAGUE_GAME_MESSAGES = {
  teamEmpty: 'Choose a team.',
  sameTeam: 'Choose two different teams.',
  teamBusy: (teamName: string, date: string, startTime: string) =>
    `${teamName} already plays at ${formatGameTime(startTime)} on ${formatGameDate(date)}.`,
  teamNotConfirmed: (teamName: string) => `${teamName} isn't confirmed yet.`,
  dateEmpty: 'Enter the date.',
  dateInvalid: 'Enter a real date.',
  dateInPast: 'Choose today or a later date.',
  dateAfterSeason: (endDate: string) => `Choose a date on or before ${formatGameDate(endDate)}.`,
  timeEmpty: 'Enter the start time.',
  timeInvalid: 'Enter a time such as 6:00 PM.',
  locationEmpty: 'Choose a location.',
  seasonGamesLimit: `This season has ${SEASON_GAMES_LIMIT} games, the most it can hold. Delete a game to add another.`,
  changedSince: 'The game changed since this save, so it cannot be undone.',
  changedBeforeDelete: 'This game changed, so it was not deleted.',
  seasonNotPublished: 'Publish the season first.',
  draftsChanged: 'The draft games changed, so none were deleted. Check them and try again.',
  scheduleChanged: 'The schedule changed since you opened this. Check the games and publish again.',
  scheduleMoved:
    'The schedule changed, so no games were made. Check the games below and try again.',
} as const;

export interface LeagueGameTeam {
  teamId: string;
  name: string;
  confirmed: boolean;
}

/** The form's text: an id is empty until one is chosen. */
export type LeagueGameEntry = Record<LeagueGameField, string>;

export interface OtherLeagueGame {
  gameId: string;
  teamAId: string;
  teamBId: string;
  date: string;
  startTime: string;
}

export interface LeagueGameContext {
  /** The caller's clock as a calendar date (`dateAtUtcMinus12`): the server's for a refusal, the form's for a message. */
  today: string;
  seasonEndDate: string;
  teams: readonly LeagueGameTeam[];
  locationIds: readonly string[];
  games: readonly OtherLeagueGame[];
  /** The game being changed; absent for a new one. */
  stored?: (OtherLeagueGame & { status: LeagueGameStatus }) | undefined;
  /** An undo: the values passed the today-or-later and confirmed-team rules when they were stored. */
  restoring?: boolean;
}

export type LeagueGameErrors = Partial<Record<LeagueGameField, LeagueGameError>>;

function teamError(
  field: 'teamAId' | 'teamBId',
  entry: LeagueGameEntry,
  { teams, games, stored, restoring }: LeagueGameContext,
): LeagueGameError | null {
  const teamId = entry[field];
  const team = teams.find((candidate) => candidate.teamId === teamId);
  if (!team) return { field, code: 'teamEmpty', message: LEAGUE_GAME_MESSAGES.teamEmpty };
  if (field === 'teamBId' && teamId === entry.teamAId) {
    return { field, code: 'sameTeam', message: LEAGUE_GAME_MESSAGES.sameTeam };
  }
  const busy = games.some(
    (game) =>
      game.gameId !== stored?.gameId &&
      game.date === entry.date &&
      game.startTime === entry.startTime &&
      (game.teamAId === teamId || game.teamBId === teamId),
  );
  if (busy) {
    return {
      field,
      code: 'teamBusy',
      message: LEAGUE_GAME_MESSAGES.teamBusy(team.name, entry.date, entry.startTime),
    };
  }
  const joinsPublishedGame =
    stored?.status === 'published' && teamId !== stored.teamAId && teamId !== stored.teamBId;
  if (joinsPublishedGame && !team.confirmed && !restoring) {
    return {
      field,
      code: 'teamNotConfirmed',
      message: LEAGUE_GAME_MESSAGES.teamNotConfirmed(team.name),
    };
  }
  return null;
}

export function checkGameDate(
  date: string,
  {
    today,
    seasonEndDate,
    stored,
    restoring,
  }: Pick<LeagueGameContext, 'today' | 'seasonEndDate' | 'stored' | 'restoring'>,
): LeagueGameError | null {
  const field = 'date';
  if (date === '') return { field, code: 'dateEmpty', message: LEAGUE_GAME_MESSAGES.dateEmpty };
  if (!isCalendarDate(date)) {
    return { field, code: 'dateInvalid', message: LEAGUE_GAME_MESSAGES.dateInvalid };
  }
  if (date < today && date !== stored?.date && !restoring) {
    return { field, code: 'dateInPast', message: LEAGUE_GAME_MESSAGES.dateInPast };
  }
  if (date > seasonEndDate) {
    return {
      field,
      code: 'dateAfterSeason',
      message: LEAGUE_GAME_MESSAGES.dateAfterSeason(seasonEndDate),
    };
  }
  return null;
}

export function checkGameTime(startTime: string): LeagueGameError | null {
  const field = 'startTime';
  if (startTime === '') {
    return { field, code: 'timeEmpty', message: LEAGUE_GAME_MESSAGES.timeEmpty };
  }
  return isDailyTime(startTime)
    ? null
    : { field, code: 'timeInvalid', message: LEAGUE_GAME_MESSAGES.timeInvalid };
}

export function checkLeagueGame(
  entry: LeagueGameEntry,
  context: LeagueGameContext,
): LeagueGameErrors {
  const errors: LeagueGameErrors = {};
  const found = [
    teamError('teamAId', entry, context),
    teamError('teamBId', entry, context),
    checkGameDate(entry.date, context),
    checkGameTime(entry.startTime),
    context.locationIds.includes(entry.locationId)
      ? null
      : {
          field: 'locationId' as const,
          code: 'locationEmpty' as const,
          message: LEAGUE_GAME_MESSAGES.locationEmpty,
        },
  ];
  for (const error of found) if (error) errors[error.field] = error;
  return errors;
}

export function firstLeagueGameError(errors: LeagueGameErrors): LeagueGameError | null {
  for (const field of LEAGUE_GAME_FIELDS) {
    const error = errors[field];
    if (error) return error;
  }
  return null;
}

export interface GameToPublish {
  status: LeagueGameStatus;
  date: string;
  teamA: Pick<LeagueGameTeam, 'name' | 'confirmed'>;
  teamB: Pick<LeagueGameTeam, 'name' | 'confirmed'>;
}

export interface PublishPlan<Game> {
  publish: Game[];
  /** Drafts still to be played, held only by a team that is not confirmed. */
  heldForTeams: Game[];
  heldTeamNames: string[];
  /** Drafts whose date has passed, whatever their teams. */
  heldPast: Game[];
}

/** What publishing the schedule does with each draft, for the server and for the dialog that asks first. */
export function planPublish<Game extends GameToPublish>(
  games: readonly Game[],
  today: string,
): PublishPlan<Game> {
  const plan: PublishPlan<Game> = {
    publish: [],
    heldForTeams: [],
    heldTeamNames: [],
    heldPast: [],
  };
  const names = new Set<string>();
  for (const game of games) {
    if (game.status !== 'draft') continue;
    const waitingFor = [game.teamA, game.teamB].filter(({ confirmed }) => !confirmed);
    if (game.date < today) {
      plan.heldPast.push(game);
    } else if (waitingFor.length > 0) {
      plan.heldForTeams.push(game);
      for (const { name } of waitingFor) names.add(name);
    } else {
      plan.publish.push(game);
    }
  }
  plan.heldTeamNames = [...names].sort((a, b) => a.localeCompare(b, 'en-US'));
  return plan;
}
