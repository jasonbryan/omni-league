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
    this.count(game, 1);
    for (const team of teamsOf(game)) this.busyAt.add(`${team} ${game.date} ${game.startTime}`);
  }

  remove(game: PlannedGame): void {
    this.count(game, -1);
    for (const team of teamsOf(game)) this.busyAt.delete(`${team} ${game.date} ${game.startTime}`);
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

  /** Puts `to` in the place of `from`, or changes nothing when a game does not fit. */
  replace(from: readonly PlannedGame[], to: readonly PlannedGame[]): boolean {
    for (const game of from) this.remove(game);
    const added: PlannedGame[] = [];
    for (const game of to) {
      const fits =
        this.gamesFreeAt(game) > 0 && teamsOf(game).every((team) => this.canPlay(team, game));
      if (!fits) {
        for (const undone of added) this.remove(undone);
        for (const kept of from) this.add(kept);
        return false;
      }
      this.add(game);
      added.push(game);
    }
    return true;
  }

  private count(game: PlannedGame, change: 1 | -1): void {
    const { date, startTime, locationId } = game;
    const slot = `${date} ${startTime} ${locationId}`;
    this.taken.set(slot, (this.taken.get(slot) ?? 0) + change);
    for (const team of teamsOf(game)) {
      const day = `${team} ${date}`;
      this.gamesOnDay.set(day, (this.gamesOnDay.get(day) ?? 0) + change);
    }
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

/**
 * Gives a later game to each team that has only the first start time, on as many game days as before.
 *
 * With an empty schedule, one game a day for each team, and three or more teams, a swap on one of the team's days always works.
 * To fail, each of those days needs a later game that is the only one of a team in it. The team has at least as many days as
 * rivals, so every rival would have exactly one later game, and there would be a game for each rival. But a game takes two.
 */
function shareFirstTime<TeamId extends string, LocationId extends string>(
  placed: readonly PlannedGame<TeamId, LocationId>[],
  settings: RoundRobinSettings<TeamId, LocationId>,
  existing: readonly PlannedGame[],
  board: Board,
): PlannedGame<TeamId, LocationId>[] {
  type Game = PlannedGame<TeamId, LocationId>;
  const { teamIds, locationIds } = settings;
  const [firstTime, ...laterTimes] = [...settings.startTimes].sort();
  if (laterTimes.length === 0) return [...placed];
  const planned = new Set(placed);
  const laterGames = new Map<string, number>();
  const laterGamesOf = (team: string) => laterGames.get(team) ?? 0;
  const countIfLater = (game: PlannedGame, change: 1 | -1) => {
    if (game.startTime === firstTime) return;
    for (const team of teamsOf(game)) laterGames.set(team, laterGamesOf(team) + change);
  };
  for (const game of [...existing, ...planned]) countIfLater(game, 1);

  const replace = (from: readonly Game[], to: readonly Game[]): boolean => {
    if (!board.replace(from, to)) return false;
    for (const game of from) {
      planned.delete(game);
      countIfLater(game, -1);
    }
    for (const game of to) {
      planned.add(game);
      countIfLater(game, 1);
    }
    return true;
  };
  const trade = (game: Game, late: Game): boolean => {
    const canSpare = (team: TeamId) => laterGamesOf(team) > 1 || teamsOf(game).includes(team);
    if (!teamsOf(late).every(canSpare)) return false;
    const { teamAId, teamBId } = game;
    return replace(
      [game, late],
      [
        { ...late, teamAId, teamBId },
        { ...game, teamAId: late.teamAId, teamBId: late.teamBId },
      ],
    );
  };
  const playLater = (game: Game, date: string): boolean =>
    [...planned].some(
      (late) => late.date === date && late.startTime !== firstTime && trade(game, late),
    ) ||
    laterTimes.some((startTime) =>
      locationIds.some((locationId) => replace([game], [{ ...game, date, startTime, locationId }])),
    );
  const playLaterOnAnotherDay = (game: Game): boolean => {
    const others = [...planned].filter((other) => other !== game);
    const leavesItsDayEmpty = others.every(({ date }) => date !== game.date);
    const dates = leavesItsDayEmpty ? gameDates(settings) : new Set(others.map(({ date }) => date));
    for (const date of dates) if (playLater(game, date)) return true;
    return false;
  };

  const giveLaterGame = (team: TeamId): boolean => {
    const atFirstTime = [...planned].filter(
      (game) => game.startTime === firstTime && teamsOf(game).includes(team),
    );
    return (
      atFirstTime.some((game) => playLater(game, game.date)) ||
      atFirstTime.some(playLaterOnAnotherDay)
    );
  };

  const teams = [...teamIds].sort();
  for (const team of teams) {
    if (laterGamesOf(team) > 0 || giveLaterGame(team)) continue;
    // A rival with a second later game can trade one of them away.
    teams.some((rival) => rival !== team && giveLaterGame(rival) && giveLaterGame(team));
  }
  return inPlayingOrder(planned, locationIds);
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
      const games = shareFirstTime(planned, settings, gamesThatCount(context), board);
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
