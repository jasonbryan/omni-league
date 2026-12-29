import {
  LEAGUE_GAME_MESSAGES,
  formatGameDate,
  formatGameTime,
} from '../../../../convex/lib/leagueGameInput';
import { scheduleDays } from '../league/schedule-days';
import type { PreviewPlan, RoundRobinGame, RoundRobinSource } from './season-generate-games-state';

const LIST = new Intl.ListFormat('en-US', { type: 'conjunction' });

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export interface PreviewGame {
  time: string;
  startTime: string;
  teams: string;
  location: string;
}

export interface PreviewDay {
  date: string;
  heading: string;
  games: PreviewGame[];
  /** The teams in the round robin with no game that day, as a sentence; `null` when all play. */
  byes: string | null;
}

export interface Preview {
  summary: string;
  notes: string[];
  days: PreviewDay[];
  /** How many games would be made; 0 when none can be. */
  count: number;
  /** Set when the settings are complete and still make no games. */
  blocked: boolean;
}

const ASKS = {
  weekdays: 'Choose a game day to see the games.',
  startTimes: 'Check the start times to see the games.',
  gamesAtOnce: 'Enter the games at the same time to see the games.',
  locationIds: 'Choose a location to see the games.',
  firstDate: 'Check the first game date to see the games.',
  lastDate: 'Check the last game date to see the games.',
  teamIds: 'Choose at least two teams to see the games.',
} as const;

function refusalText(plan: Exclude<PreviewPlan, { kind: 'games' }>): string {
  switch (plan.kind) {
    case 'invalid':
      return plan.message === LEAGUE_GAME_MESSAGES.timeEmpty
        ? 'Enter a start time to see the games.'
        : ASKS[plan.field];
    case 'complete':
      return 'Every pair of these teams already has its games.';
    case 'overRoom':
      return `That makes ${counted(plan.needed, 'game')}, and this season has room for ${plan.room}. Choose fewer teams, or fewer times for each pair to play.`;
    case 'doNotFit':
      return `${plan.placed} of ${counted(plan.needed, 'game')} ${plan.needed === 1 ? 'fits' : 'fit'} on ${counted(plan.gameDays, 'game day')}. Add a game day or a start time, raise games at the same time, or choose a later last game date.`;
  }
}

function summaryText(
  games: readonly RoundRobinGame[],
  dates: readonly string[],
  gamesPerTeam: number | null,
): string {
  const [first, last] = [formatGameDate(dates[0]), formatGameDate(dates.at(-1)!)];
  const span = dates.length === 1 ? first : `${first} to ${last}`;
  const perTeam = gamesPerTeam === null ? '' : ` Each team plays ${counted(gamesPerTeam, 'game')}.`;
  return `${counted(games.length, 'game')} on ${counted(dates.length, 'game day')}, ${span}.${perTeam}`;
}

function notConfirmedNote(names: readonly string[]): string {
  return names.length === 1
    ? `${names[0]} isn't confirmed yet. Its games stay drafts until it is.`
    : `${LIST.format(names)} aren't confirmed yet. Their games stay drafts until they are.`;
}

export function previewOf(
  plan: PreviewPlan,
  source: RoundRobinSource,
  { meetings, teamIds }: { meetings: number; teamIds: readonly string[] },
): Preview {
  if (plan.kind !== 'games') {
    const blocked = plan.kind !== 'invalid';
    return { summary: refusalText(plan), notes: [], days: [], count: 0, blocked };
  }
  const nameOf = new Map<string, string>(source.teams.map(({ teamId, name }) => [teamId, name]));
  const locationOf = new Map<string, string>(
    source.locations.map(({ locationId, name }) => [locationId, name]),
  );
  const included = source.teams.filter(({ teamId }) => teamIds.includes(teamId));
  const existing = source.games.map(({ date, teamA, teamB }) => ({
    date,
    teamIds: [teamA.teamId, teamB.teamId],
  }));
  const days = scheduleDays(plan.games).map(({ date, heading, games }) => {
    const playing = new Set<string>([
      ...games.flatMap(({ teamAId, teamBId }) => [teamAId, teamBId]),
      ...existing.filter((game) => game.date === date).flatMap((game) => game.teamIds),
    ]);
    const resting = included.filter(({ teamId }) => !playing.has(teamId)).map(({ name }) => name);
    return {
      date,
      heading,
      games: games.map(({ teamAId, teamBId, startTime, locationId }) => ({
        time: formatGameTime(startTime),
        startTime,
        teams: `${nameOf.get(teamAId) ?? ''} v ${nameOf.get(teamBId) ?? ''}`,
        location: locationOf.get(locationId) ?? '',
      })),
      byes: resting.length === 0 ? null : LIST.format(resting),
    };
  });

  const notes: string[] = [];
  if (plan.dayLimit > 1) notes.push(`To fit, some teams play ${plan.dayLimit} games on a day.`);
  const held = included.filter(
    (team) =>
      !team.confirmed &&
      plan.games.some(({ teamAId, teamBId }) => [teamAId, teamBId].includes(team.teamId)),
  );
  if (held.length > 0) notes.push(notConfirmedNote(held.map(({ name }) => name)));
  if (source.registrationOpen) {
    notes.push(
      `Registration is open until ${formatGameDate(source.registrationDeadline)}. If a team joins later, generate again to add its games.`,
    );
  }
  const gamesPerTeam = source.games.length === 0 ? (included.length - 1) * meetings : null;
  return {
    summary: summaryText(
      plan.games,
      days.map(({ date }) => date),
      gamesPerTeam,
    ),
    notes,
    days,
    count: plan.games.length,
    blocked: false,
  };
}
