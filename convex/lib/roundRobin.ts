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
type Slot<LocationId extends string = string> = Pick<
  PlannedGame<string, LocationId>,
  'date' | 'startTime' | 'locationId'
>;

const DAY_MS = 24 * 60 * 60 * 1000;

const pairKey = (one: string, other: string) =>
  one < other ? `${one} ${other}` : `${other} ${one}`;

const teamsOf = <TeamId extends string>({
  teamAId,
  teamBId,
}: Pick<PlannedGame<TeamId>, 'teamAId' | 'teamBId'>) => [teamAId, teamBId] as const;

/** Published games count whatever their date. A draft whose date has passed can't be published, so it counts for nothing. */
const gamesThatCount = ({ games, today }: RoundRobinContext) =>
  games.filter(({ status, date }) => status === 'published' || date >= today);

function gamesByPair(context: RoundRobinContext): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { teamAId, teamBId } of gamesThatCount(context)) {
    const key = pairKey(teamAId, teamBId);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function rounds(teamCount: number): (readonly [number, number])[][] {
  const byRound: (readonly [number, number])[][] = [];
  for (const { round, entrants } of planPoolGames(teamCount)) {
    (byRound[round - 1] ??= []).push(entrants);
  }
  return byRound;
}

/** The games still missing, in the order they are to be played. Each round starts one game further along than the last, to vary who plays first. */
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

function* gameDates({
  weekdays,
  firstDate,
  lastDate,
}: Pick<RoundRobinSettings, 'weekdays' | 'firstDate' | 'lastDate'>): Generator<string> {
  const days = (Date.parse(lastDate) - Date.parse(firstDate)) / DAY_MS;
  for (let day = 0; day <= days; day++) {
    const date = addCalendarDays(firstDate, day);
    if (weekdays.includes(weekdayOf(date))) yield date;
  }
}

/** The games on the schedule, and whether one more fits beside them. */
class Board {
  /** The lowest limit that lets in a team this one kept out. */
  nextLimit = Infinity;
  private readonly busyAt = new Set<string>();
  private readonly gamesOnDay = new Map<string, number>();
  private readonly taken = new Map<string, number>();

  constructor(
    games: readonly PlannedGame[],
    private readonly gamesAtOnce: number,
    private readonly dayLimit: number,
  ) {
    for (const game of games) this.add(game);
  }

  add(game: PlannedGame): void {
    const { date, startTime, locationId } = game;
    const slot = `${date} ${startTime} ${locationId}`;
    this.taken.set(slot, (this.taken.get(slot) ?? 0) + 1);
    for (const team of teamsOf(game)) {
      const day = `${team} ${date}`;
      this.gamesOnDay.set(day, (this.gamesOnDay.get(day) ?? 0) + 1);
      this.busyAt.add(`${team} ${date} ${startTime}`);
    }
  }

  gamesFreeAt({ date, startTime, locationId }: Slot): number {
    const held = this.taken.get(`${date} ${startTime} ${locationId}`) ?? 0;
    return Math.max(0, this.gamesAtOnce - held);
  }

  canPlay(team: string, { date, startTime }: Pick<Slot, 'date' | 'startTime'>): boolean {
    if (this.busyAt.has(`${team} ${date} ${startTime}`)) return false;
    const held = this.gamesOnDay.get(`${team} ${date}`) ?? 0;
    if (held < this.dayLimit) return true;
    this.nextLimit = Math.min(this.nextLimit, held + 1);
    return false;
  }
}

function place<TeamId extends string, LocationId extends string>(
  missing: readonly Pair<TeamId>[],
  settings: RoundRobinSettings<TeamId, LocationId>,
  board: Board,
): PlannedGame<TeamId, LocationId>[] {
  const waiting = [...missing];
  const planned: PlannedGame<TeamId, LocationId>[] = [];
  const startTimes = [...settings.startTimes].sort();
  for (const date of gameDates(settings)) {
    for (const startTime of startTimes) {
      const canPlay = (team: TeamId) => board.canPlay(team, { date, startTime });
      const freeLocations = settings.locationIds.flatMap((locationId) =>
        Array.from(
          { length: board.gamesFreeAt({ date, startTime, locationId }) },
          () => locationId,
        ),
      );
      for (const locationId of freeLocations) {
        const next = waiting.findIndex((pair) => pair.every(canPlay));
        if (next === -1) break;
        const [[teamAId, teamBId]] = waiting.splice(next, 1);
        const game = { teamAId, teamBId, date, startTime, locationId };
        board.add(game);
        planned.push(game);
      }
    }
    if (waiting.length === 0) break;
  }
  return planned;
}

function inPlayingOrder<TeamId extends string, LocationId extends string>(
  games: Iterable<PlannedGame<TeamId, LocationId>>,
  locationIds: readonly LocationId[],
): PlannedGame<TeamId, LocationId>[] {
  const compare = (one: string, other: string) => (one < other ? -1 : one > other ? 1 : 0);
  return [...games].sort(
    (one, other) =>
      compare(one.date, other.date) ||
      compare(one.startTime, other.startTime) ||
      locationIds.indexOf(one.locationId) - locationIds.indexOf(other.locationId),
  );
}

/** A team on one game day. All its days share `timesPlayed`, its games at each start time over the season. */
interface TeamDay {
  timesPlayed: number[];
  busyAt: Set<number>;
}

interface TimedGame<TeamId extends string, LocationId extends string> {
  game: PlannedGame<TeamId, LocationId>;
  /** Its start time's place among the sorted ones. */
  time: number;
  teamDays: readonly TeamDay[];
}

/** Two games of a day. A team in both plays at both times whichever comes first, so it is in neither list. */
interface Exchange<TeamId extends string, LocationId extends string> {
  one: TimedGame<TeamId, LocationId>;
  other: TimedGame<TeamId, LocationId>;
  onlyInOne: readonly TeamDay[];
  onlyInOther: readonly TeamDay[];
}

/** Half of what moving one game does to the sum of the teams' squared counts, which is least when the times are shared evenly. */
function costOfMove(teamDays: readonly TeamDay[], from: number, to: number): number {
  let cost = 0;
  for (const { timesPlayed } of teamDays) cost += timesPlayed[to] - timesPlayed[from] + 1;
  return cost;
}

function moveTeams(teamDays: readonly TeamDay[], from: number, to: number): void {
  for (const { timesPlayed, busyAt } of teamDays) {
    timesPlayed[from]--;
    timesPlayed[to]++;
    busyAt.delete(from);
    busyAt.add(to);
  }
}

function exchangeIfWithin<TeamId extends string, LocationId extends string>(
  tolerance: number,
  { one, other, onlyInOne, onlyInOther }: Exchange<TeamId, LocationId>,
): void {
  const { time: from } = one;
  const { time: to } = other;
  if (from === to) return;
  if (costOfMove(onlyInOne, from, to) + costOfMove(onlyInOther, to, from) > tolerance) return;
  if (onlyInOne.some(({ busyAt }) => busyAt.has(to))) return;
  if (onlyInOther.some(({ busyAt }) => busyAt.has(from))) return;
  moveTeams(onlyInOne, from, to);
  moveTeams(onlyInOther, to, from);
  const { startTime, locationId } = one.game;
  one.game = {
    ...one.game,
    startTime: other.game.startTime,
    locationId: other.game.locationId,
  };
  other.game = { ...other.game, startTime, locationId };
  one.time = to;
  other.time = from;
}

/** Each round lets in slightly worse exchanges, to leave a dead end, and then only better ones. */
const TOLERANCES = [2, 0, -1];
const MAX_ROUNDS = 300;
/** Keeps the largest seasons quick, since the preview plans again on every change. */
const MAX_EXCHANGES_TRIED = 300_000;

/** Shares the start times among the teams by exchanging games of the same day, so each day keeps its games and its slots. */
function shareStartTimes<TeamId extends string, LocationId extends string>(
  placed: readonly PlannedGame<TeamId, LocationId>[],
  settings: RoundRobinSettings<TeamId, LocationId>,
  existing: readonly PlannedGame[],
): PlannedGame<TeamId, LocationId>[] {
  const startTimes = [...settings.startTimes].sort();
  const timesPlayedBy = new Map<string, number[]>();
  const teamDays = new Map<string, TeamDay>();
  const teamDayOf = (team: string, date: string): TeamDay => {
    const timesPlayed = timesPlayedBy.get(team) ?? startTimes.map(() => 0);
    timesPlayedBy.set(team, timesPlayed);
    const teamDay = teamDays.get(`${team} ${date}`) ?? { timesPlayed, busyAt: new Set() };
    teamDays.set(`${team} ${date}`, teamDay);
    return teamDay;
  };
  for (const game of [...existing, ...placed]) {
    const time = startTimes.indexOf(game.startTime);
    if (time === -1) continue;
    for (const team of teamsOf(game)) {
      const { timesPlayed, busyAt } = teamDayOf(team, game.date);
      timesPlayed[time]++;
      busyAt.add(time);
    }
  }

  const games = placed.map((game) => ({
    game,
    time: startTimes.indexOf(game.startTime),
    teamDays: teamsOf(game).map((team) => teamDayOf(team, game.date)),
  }));
  const exchanges = games.flatMap((one, index) =>
    games
      .slice(index + 1)
      .filter((other) => other.game.date === one.game.date)
      .map((other) => ({
        one,
        other,
        onlyInOne: one.teamDays.filter((teamDay) => !other.teamDays.includes(teamDay)),
        onlyInOther: other.teamDays.filter((teamDay) => !one.teamDays.includes(teamDay)),
      })),
  );
  const unevenness = () =>
    [...timesPlayedBy.values()].flat().reduce((sum, count) => sum + count ** 2, 0);

  /** No exchange can improve on this, since it leaves the number of games at each time as it is. */
  const isEven = () =>
    startTimes.every((_, time) => {
      const counts = settings.teamIds.map((team) => timesPlayedBy.get(team)?.[time] ?? 0);
      return Math.max(...counts) - Math.min(...counts) <= 1;
    });

  const triedInRound = exchanges.length * TOLERANCES.length;
  const rounds = Math.min(MAX_ROUNDS, Math.ceil(MAX_EXCHANGES_TRIED / triedInRound));
  let best = { unevenness: unevenness(), games: [...placed] };
  for (let round = 0; round < rounds && !isEven(); round++) {
    for (const tolerance of TOLERANCES) {
      for (const exchange of exchanges) exchangeIfWithin(tolerance, exchange);
    }
    const found = unevenness();
    if (found < best.unevenness) best = { unevenness: found, games: games.map(({ game }) => game) };
  }
  return inPlayingOrder(best.games, settings.locationIds);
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
  let dayLimit = 1;
  while (dayLimit < Infinity) {
    const board = new Board(context.games, settings.gamesAtOnce, dayLimit);
    const planned = place(missing, settings, board);
    if (planned.length === needed) {
      const games = shareStartTimes(planned, settings, gamesThatCount(context));
      return { kind: 'games', games, dayLimit };
    }
    if (planned.length > most.length) most = planned;
    dayLimit = board.nextLimit;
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
