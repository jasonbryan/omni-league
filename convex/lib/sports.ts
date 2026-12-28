import { v, type Infer } from 'convex/values';
import type { BracketSide } from './bracket';

export const SPORT_NAMES = {
  beachVolleyball: 'Beach volleyball',
  soccer: 'Soccer',
  softball: 'Softball',
} as const;

export const sportValidator = v.union(
  v.literal('beachVolleyball'),
  v.literal('soccer'),
  v.literal('softball'),
);

export type Sport = Infer<typeof sportValidator>;

export function sportName(sport: Sport): string {
  return SPORT_NAMES[sport];
}

export const SPORT_SEGMENTS: Readonly<Record<Sport, string>> = {
  beachVolleyball: 'beach-volleyball',
  soccer: 'soccer',
  softball: 'softball',
};

export function sportSegment(sport: Sport): string {
  return SPORT_SEGMENTS[sport];
}

export function sportFromSegment(segment: string): Sport | undefined {
  return (Object.keys(SPORT_SEGMENTS) as Sport[]).find(
    (sport) => SPORT_SEGMENTS[sport] === segment,
  );
}

export const sportCountsValidator = v.object({
  beachVolleyball: v.optional(v.number()),
  soccer: v.optional(v.number()),
  softball: v.optional(v.number()),
});

export type SportCounts = Infer<typeof sportCountsValidator>;

export const ROSTER_SIZE_INPUT_MAX = 99;

export const setsPerGameValidator = v.union(v.literal(1), v.literal(3));

export type SetsPerGame = Infer<typeof setsPerGameValidator>;

export const DEFAULT_SETS_PER_GAME: SetsPerGame = 1;

export function setsPerGameIsChosen(sport: Sport): boolean {
  return sport === 'beachVolleyball';
}

export const SETS_PER_GAME_MESSAGES = {
  setsPerGameLocked: 'Sets per game cannot change once a game has a score report or a result.',
  setsPerGameChanged: 'Another organizer changed sets per game. Check it and choose again.',
  setsPerGameNotChosen: 'Sets per game is chosen only for beach volleyball.',
} as const;

const setScoreValidator = v.object({ a: v.number(), b: v.number() });

/** `a` is the first team of the game and `b` the second. */
export const scoreValidator = v.union(
  v.object({ kind: v.literal('sets'), sets: v.array(setScoreValidator) }),
  v.object({ kind: v.literal('goals'), a: v.number(), b: v.number() }),
  v.object({ kind: v.literal('runs'), a: v.number(), b: v.number() }),
);

export type Score = Infer<typeof scoreValidator>;

export type ScoreKind = Score['kind'];

export type ScoreDraft =
  | { kind: 'sets'; sets: readonly { a: number | null; b: number | null }[] }
  | { kind: 'goals' | 'runs'; a: number | null; b: number | null };

const SCORE_KINDS: Readonly<Record<Sport, ScoreKind>> = {
  beachVolleyball: 'sets',
  soccer: 'goals',
  softball: 'runs',
};

export function scoreKindOf(sport: Sport): ScoreKind {
  return SCORE_KINDS[sport];
}

export const MAX_SCORE = 99;

/** Per-sport defaults from the requirements (Schedule, scores, and standings): the owner may change them without restructuring. */
export const FORFEIT_SCORES = {
  beachVolleyball: { winner: 21, loser: 0 },
  soccer: { winner: 3, loser: 0 },
  softball: { winner: 7, loser: 0 },
} as const satisfies Record<Sport, { winner: number; loser: number }>;

/** Whether a pool game may end level. A bracket game never may; beach volleyball cannot, because its sets each need a winner. */
export const POOL_PLAY_TIES = {
  beachVolleyball: false,
  soccer: true,
  softball: true,
} as const satisfies Record<Sport, boolean>;

/** A run differential counts at most this many runs a game in softball's tiebreakers. */
export const RUN_DIFFERENTIAL_CAP = 7;

export type StandingsTiebreaker =
  | 'headToHead'
  | 'setWinPercentage'
  | 'pointDifferential'
  | 'goalDifference'
  | 'goalsScored'
  | 'cappedRunDifferential'
  | 'fewestRunsAllowed';

export type StandingsColumn =
  | 'played'
  | 'won'
  | 'lost'
  | 'tied'
  | 'drawn'
  | 'winPercentage'
  | 'pointDifferential'
  | 'goalDifference'
  | 'points';

export type StandingsRanking =
  | { kind: 'winPercentage'; tieWorth: number }
  | { kind: 'points'; win: number; draw: number; loss: number };

export interface StandingsRules {
  ranking: StandingsRanking;
  tiebreakers: readonly StandingsTiebreaker[];
  columns: readonly StandingsColumn[];
}

/** Per-sport defaults from the requirements (Schedule, scores, and standings): the owner may change them without restructuring. */
export const STANDINGS_RULES = {
  beachVolleyball: {
    ranking: { kind: 'winPercentage', tieWorth: 0.5 },
    tiebreakers: ['headToHead', 'setWinPercentage', 'pointDifferential'],
    columns: ['played', 'won', 'lost', 'winPercentage', 'pointDifferential'],
  },
  soccer: {
    ranking: { kind: 'points', win: 3, draw: 1, loss: 0 },
    tiebreakers: ['goalDifference', 'goalsScored', 'headToHead'],
    columns: ['played', 'won', 'drawn', 'lost', 'goalDifference', 'points'],
  },
  softball: {
    ranking: { kind: 'winPercentage', tieWorth: 0.5 },
    tiebreakers: ['headToHead', 'cappedRunDifferential', 'fewestRunsAllowed'],
    columns: ['played', 'won', 'lost', 'tied', 'winPercentage'],
  },
} as const satisfies Record<Sport, StandingsRules>;

export interface StatField {
  key: string;
  label: string;
}

/** Per-sport defaults: the owner may change them without restructuring. With an empty list, a stat line says only who played. */
export const STAT_FIELDS: Readonly<Record<Sport, readonly StatField[]>> = {
  beachVolleyball: [
    { key: 'aces', label: 'Aces' },
    { key: 'kills', label: 'Kills' },
    { key: 'blocks', label: 'Blocks' },
    { key: 'digs', label: 'Digs' },
  ],
  soccer: [
    { key: 'goals', label: 'Goals' },
    { key: 'assists', label: 'Assists' },
    { key: 'saves', label: 'Saves' },
  ],
  softball: [
    { key: 'atBats', label: 'At bats' },
    { key: 'hits', label: 'Hits' },
    { key: 'runs', label: 'Runs' },
    { key: 'rbis', label: 'RBIs' },
  ],
};

export const SCORE_MESSAGES = {
  tied: 'A bracket game needs a winner, so the scores cannot be tied.',
  blank: 'Enter a score for both teams.',
  wholeNumber: `Use a whole number from 0 to ${MAX_SCORE}.`,
  wrongKind: 'This score does not fit the sport.',
  setTied: (set: number) => `Set ${set} is tied. A set needs a winner.`,
  setMissing: (set: number) => `Enter the score of set ${set}.`,
  extraSet: (set: number) => `Set ${set} is not played, because the game is already decided.`,
} as const;

export const SCORE_FIELDS = ['a', 'b', 'score', 'set1', 'set2', 'set3'] as const;

export type ScoreField = (typeof SCORE_FIELDS)[number];

export function isScoreField(value: unknown): value is ScoreField {
  return (SCORE_FIELDS as readonly unknown[]).includes(value);
}

export interface ScoreIssue {
  field: ScoreField;
  message: string;
}

const SET_FIELDS = ['set1', 'set2', 'set3'] as const;

type Points = number | null;

/** The rule for every number a person enters about a game. */
export function wholeNumberIssue(value: number): string | null {
  const whole = Number.isInteger(value) && value >= 0 && value <= MAX_SCORE;
  return whole ? null : SCORE_MESSAGES.wholeNumber;
}

function pointsIssue(points: Points): string | null {
  if (points === null) return SCORE_MESSAGES.blank;
  return wholeNumberIssue(points);
}

function pairIssue(
  a: Points,
  b: Points,
  fieldOf: (side: 'a' | 'b') => ScoreField,
): ScoreIssue | null {
  const aIssue = pointsIssue(a);
  if (aIssue !== null) return { field: fieldOf('a'), message: aIssue };
  const bIssue = pointsIssue(b);
  return bIssue === null ? null : { field: fieldOf('b'), message: bIssue };
}

function wonSets(sets: readonly { a: number | null; b: number | null }[]): [number, number] {
  const won: [number, number] = [0, 0];
  for (const { a, b } of sets) {
    if (a !== null && b !== null && a !== b) won[a > b ? 0 : 1]++;
  }
  return won;
}

function setsIssue(
  setsPerGame: number,
  drafted: readonly { a: Points; b: Points }[],
): ScoreIssue | null {
  const sets = [...drafted];
  while (sets.length > 0 && sets.at(-1)!.a === null && sets.at(-1)!.b === null) sets.pop();
  const toWin = Math.floor(setsPerGame / 2) + 1;
  const wins: [number, number] = [0, 0];
  for (const [index, set] of sets.entries()) {
    const number = index + 1;
    // A set past the game's sets has no row on the page, so its refusal is about the whole score.
    const field = number > setsPerGame ? 'score' : (SET_FIELDS[number - 1] ?? 'score');
    if (wins[0] === toWin || wins[1] === toWin || number > setsPerGame) {
      return { field, message: SCORE_MESSAGES.extraSet(number) };
    }
    if (set.a === null && set.b === null) {
      return { field, message: SCORE_MESSAGES.setMissing(number) };
    }
    const bad = pairIssue(set.a, set.b, () => field);
    if (bad) return bad;
    if (set.a === set.b) return { field, message: SCORE_MESSAGES.setTied(number) };
    wins[set.a! > set.b! ? 0 : 1]++;
  }
  if (wins[0] < toWin && wins[1] < toWin) {
    const next = sets.length + 1;
    return { field: SET_FIELDS[next - 1] ?? 'score', message: SCORE_MESSAGES.setMissing(next) };
  }
  return null;
}

export function checkScore(
  sport: Sport,
  setsPerGame: number,
  score: ScoreDraft,
  { allowTie = false }: { allowTie?: boolean } = {},
): ScoreIssue | null {
  if (score.kind !== scoreKindOf(sport))
    return { field: 'score', message: SCORE_MESSAGES.wrongKind };
  if (score.kind === 'sets') return setsIssue(setsPerGame, score.sets);
  const bad = pairIssue(score.a, score.b, (side) => side);
  if (bad) return bad;
  return score.a === score.b && !allowTie ? { field: 'score', message: SCORE_MESSAGES.tied } : null;
}

export function scoreWinnerSide(score: Score): BracketSide | null {
  if (score.kind === 'sets') {
    const [a, b] = wonSets(score.sets);
    return a === b ? null : a > b ? 0 : 1;
  }
  return score.a === score.b ? null : score.a > score.b ? 0 : 1;
}

export function forfeitScore(
  sport: Sport,
  setsPerGame: number,
  forfeitingSide: BracketSide,
): Score {
  const { winner, loser } = FORFEIT_SCORES[sport];
  const points = forfeitingSide === 0 ? { a: loser, b: winner } : { a: winner, b: loser };
  const kind = scoreKindOf(sport);
  if (kind !== 'sets') return { kind, ...points };
  const toWin = Math.floor(setsPerGame / 2) + 1;
  return { kind, sets: Array.from({ length: toWin }, () => ({ ...points })) };
}

export const TIED_GAME_TEXT = 'The game ended in a tie.';

export function scoreText(score: Score): string {
  if (score.kind !== 'sets') return `${score.a}–${score.b}`;
  return score.sets.map(({ a, b }) => `${a}–${b}`).join(', ');
}

export function scoresEqual(first: Score, second: Score): boolean {
  if (first.kind === 'sets' || second.kind === 'sets') {
    return (
      first.kind === 'sets' &&
      second.kind === 'sets' &&
      first.sets.length === second.sets.length &&
      first.sets.every(
        (set, index) => set.a === second.sets[index].a && set.b === second.sets[index].b,
      )
    );
  }
  return first.kind === second.kind && first.a === second.a && first.b === second.b;
}
