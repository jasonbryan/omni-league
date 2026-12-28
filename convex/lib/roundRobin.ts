// Imports only `convex/lib` files that import nothing from the server, so the page's preview and the server plan with the same code.
import type { LeagueGameStatus } from './leagueGameInput';
import { planPoolGames } from './pools';
import { addCalendarDays } from './registration';
import { MAX_GAMES_AT_ONCE, MAX_MEETINGS, MAX_START_TIMES } from './roundRobinInput';
import type { RoundRobinSettings } from './roundRobinInput';
import { weekdayOf } from './trainingPattern';

export interface ScheduledGame {
  teamAId: string;
  teamBId: string;
  date: string;
  startTime: string;
  locationId: string;
  status: LeagueGameStatus;
}

export interface PlannedGame<TeamId extends string = string, LocationId extends string = string> {
  teamAId: TeamId;
  teamBId: TeamId;
  date: string;
  startTime: string;
  locationId: LocationId;
}

export interface RoundRobinContext {
  today: string;
  /** The season's games, drafts and published. */
  games: readonly ScheduledGame[];
  /** How many more games the season can hold. */
  room: number;
}

export type RoundRobinPlan<TeamId extends string = string, LocationId extends string = string> =
  | {
      kind: 'games';
      games: PlannedGame<TeamId, LocationId>[];
      /** The most games a team may play in a day: over 1 only when the games do not fit otherwise. */
      dayLimit: number;
    }
  | { kind: 'complete' }
  | { kind: 'overRoom'; needed: number; room: number }
  | { kind: 'doNotFit'; placed: number; needed: number; gameDays: number };

type Pair<TeamId> = readonly [TeamId, TeamId];

const DAY_MS = 24 * 60 * 60 * 1000;

const pairKey = (one: string, other: string) =>
  one < other ? `${one} ${other}` : `${other} ${one}`;

/** Published games count whatever their date. A draft whose date has passed can't be published, so it counts for nothing. */
function gamesByPair({ games, today }: RoundRobinContext): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { teamAId, teamBId, date, status } of games) {
    if (status !== 'published' && date < today) continue;
    const key = pairKey(teamAId, teamBId);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Each round starts one game further along than the last, so no team always has the first time. */
function rounds(teamCount: number): (readonly [number, number])[][] {
  const byRound: (readonly [number, number])[][] = [];
  for (const { round, entrants } of planPoolGames(teamCount)) {
    (byRound[round - 1] ??= []).push(entrants);
  }
  return byRound;
}

/** The games still missing, in the order they are to be played. */
function missingPairs<TeamId extends string>(
  teamIds: readonly TeamId[],
  meetings: number,
  context: RoundRobinContext,
): Pair<TeamId>[] {
  const sorted = [...teamIds].sort();
  const have = gamesByPair(context);
  const circle = rounds(sorted.length);
  const missing: Pair<TeamId>[] = [];
  for (let turn = 0; turn < circle.length * meetings; turn++) {
    const round = circle[turn % circle.length];
    const from = turn % round.length;
    for (const [one, other] of [...round.slice(from), ...round.slice(0, from)]) {
      const pair = [sorted[one - 1], sorted[other - 1]] as const;
      const key = pairKey(...pair);
      const counted = have.get(key) ?? 0;
      if (counted > 0) have.set(key, counted - 1);
      else missing.push(pair);
    }
  }
  return missing;
}

function place<TeamId extends string, LocationId extends string>(
  missing: readonly Pair<TeamId>[],
  settings: RoundRobinSettings<TeamId, LocationId>,
  games: readonly ScheduledGame[],
  dayLimit: number,
): PlannedGame<TeamId, LocationId>[] {
  const busyAt = new Set<string>();
  const gamesOnDay = new Map<string, number>();
  const taken = new Map<string, number>();
  const hold = (teamAId: string, teamBId: string, date: string, startTime: string) => {
    for (const team of [teamAId, teamBId]) {
      busyAt.add(`${team} ${date} ${startTime}`);
      gamesOnDay.set(`${team} ${date}`, (gamesOnDay.get(`${team} ${date}`) ?? 0) + 1);
    }
  };
  for (const { teamAId, teamBId, date, startTime, locationId } of games) {
    hold(teamAId, teamBId, date, startTime);
    const slot = `${date} ${startTime} ${locationId}`;
    taken.set(slot, (taken.get(slot) ?? 0) + 1);
  }

  const waiting = [...missing];
  const planned: PlannedGame<TeamId, LocationId>[] = [];
  const startTimes = [...settings.startTimes].sort();
  const weekdays = new Set(settings.weekdays);
  const days = (Date.parse(settings.lastDate) - Date.parse(settings.firstDate)) / DAY_MS;
  for (let day = 0; day <= days && waiting.length > 0; day++) {
    const date = addCalendarDays(settings.firstDate, day);
    if (!weekdays.has(weekdayOf(date))) continue;
    for (const startTime of startTimes) {
      const canPlay = (team: TeamId) =>
        !busyAt.has(`${team} ${date} ${startTime}`) &&
        (gamesOnDay.get(`${team} ${date}`) ?? 0) < dayLimit;
      for (const locationId of settings.locationIds) {
        const held = taken.get(`${date} ${startTime} ${locationId}`) ?? 0;
        for (let free = settings.gamesAtOnce - held; free > 0; free--) {
          const next = waiting.findIndex(([one, other]) => canPlay(one) && canPlay(other));
          if (next === -1) break;
          const [[teamAId, teamBId]] = waiting.splice(next, 1);
          hold(teamAId, teamBId, date, startTime);
          planned.push({ teamAId, teamBId, date, startTime, locationId });
        }
      }
    }
  }
  return planned;
}

/** The settings must have passed `checkRoundRobinSettings`. */
export function planRoundRobin<TeamId extends string, LocationId extends string>(
  settings: RoundRobinSettings<TeamId, LocationId>,
  context: RoundRobinContext,
): RoundRobinPlan<TeamId, LocationId> {
  const missing = missingPairs(settings.teamIds, settings.meetings, context);
  const needed = missing.length;
  if (needed === 0) return { kind: 'complete' };
  if (needed > context.room) return { kind: 'overRoom', needed, room: context.room };
  let most: PlannedGame<TeamId, LocationId>[] = [];
  for (let dayLimit = 1; dayLimit <= settings.startTimes.length; dayLimit++) {
    const planned = place(missing, settings, context.games, dayLimit);
    if (planned.length === needed) return { kind: 'games', games: planned, dayLimit };
    if (planned.length > most.length) most = planned;
  }
  return {
    kind: 'doNotFit',
    placed: most.length,
    needed,
    gameDays: new Set(most.map(({ date }) => date)).size,
  };
}

export interface RoundRobinStart {
  today: string;
  startDate: string;
  endDate: string;
  /** The league's, in the order the form lists them. */
  locationIds: readonly string[];
  games: readonly ScheduledGame[];
}

const distinctSorted = <Value>(values: readonly Value[]) => [...new Set(values)].sort();

function mostGamesAtOnce(games: readonly ScheduledGame[]): number {
  const counts = new Map<string, number>();
  for (const { date, startTime, locationId } of games) {
    const slot = `${date} ${startTime} ${locationId}`;
    counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }
  return Math.min(MAX_GAMES_AT_ONCE, Math.max(1, ...counts.values()));
}

function fewestMeetings(games: readonly ScheduledGame[]): number {
  const teams = distinctSorted(games.flatMap(({ teamAId, teamBId }) => [teamAId, teamBId]));
  const counts = new Map<string, number>();
  for (const { teamAId, teamBId } of games) {
    const key = pairKey(teamAId, teamBId);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let fewest: number = MAX_MEETINGS;
  for (const [index, one] of teams.entries()) {
    for (const other of teams.slice(index + 1)) {
      fewest = Math.min(fewest, counts.get(pairKey(one, other)) ?? 0);
    }
  }
  return games.length === 0 ? 1 : Math.max(1, fewest);
}

/** What the form opens with: what the season's games already use, or what is left to choose. */
export function startingRoundRobin({
  today,
  startDate,
  endDate,
  locationIds,
  games,
}: RoundRobinStart) {
  const used = locationIds.filter((id) => games.some(({ locationId }) => locationId === id));
  return {
    weekdays:
      games.length === 0
        ? [weekdayOf(startDate)]
        : distinctSorted(games.map(({ date }) => weekdayOf(date))),
    startTimes:
      games.length === 0
        ? ['']
        : distinctSorted(games.map(({ startTime }) => startTime)).slice(0, MAX_START_TIMES),
    gamesAtOnce: mostGamesAtOnce(games),
    locationIds: used.length > 0 ? used : [...locationIds],
    meetings: fewestMeetings(games),
    firstDate: startDate > today ? startDate : today,
    lastDate: endDate,
  };
}
