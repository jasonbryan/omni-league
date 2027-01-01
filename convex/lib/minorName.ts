export const MAX_MINOR_NAME_LENGTH = 60;

export const MAX_MINORS_PER_GUARDIAN_IN_SEASON = 20;

export const MAX_SAVED_MINORS = 20;

export type MinorScope = 'season' | 'tournament';

export type MinorNameCode = 'minorNameEmpty' | 'minorNameTooLong' | 'minorNameInvisible';

export interface MinorNameError {
  field: 'minorName';
  code: MinorNameCode;
  message: string;
}

export interface MinorInSeasonRefusal {
  field: 'minorName';
  code: 'minorInSeason';
  minorName: string;
  teamName: string;
  inTournament?: true;
  message: string;
}

export interface MinorLimitRefusal {
  field: 'minorName';
  code: 'minorLimit';
  message: string;
}

export interface SavedMinorRefusal {
  field: 'minorName';
  code: 'minorSaved' | 'minorRemoved' | 'savedMinorLimit' | 'minorGone';
  message: string;
}

export interface NothingChosenRefusal {
  code: 'nothingChosen';
  message: string;
}

export const MINOR_MESSAGES = {
  minorNameEmpty: 'Enter the minor’s name.',
  minorNameTooLong: (length: number) =>
    `Use ${MAX_MINOR_NAME_LENGTH} characters or fewer. This name has ${length}.`,
  minorNameInvisible: 'Remove the hidden or control characters from the name.',
  minorInSeason: (minorName: string, teamName: string) =>
    `${minorName} is already on ${teamName} in this season.`,
  minorInTournament: (minorName: string, teamName: string) =>
    `${minorName} is already on ${teamName} in this tournament.`,
  minorLimit: `You’ve added ${MAX_MINORS_PER_GUARDIAN_IN_SEASON} minors in this season, removed ones included, which is the most one guardian can add.`,
  minorLimitInTournament: `You’ve added ${MAX_MINORS_PER_GUARDIAN_IN_SEASON} minors in this tournament, removed ones included, which is the most one guardian can add.`,
  minorSaved: (name: string) => `You’ve already saved ${name}.`,
  minorRemoved: (name: string) =>
    `You’ve removed ${name} from your account. To bring them back, add that name again instead.`,
  savedMinorLimit: `You’ve saved ${MAX_SAVED_MINORS} minors, which is the most one account can have. Remove one to add another.`,
  minorGone: 'This minor is no longer on your account.',
  nothingChosen: 'Choose at least one: join yourself, add a minor, or both.',
} as const;

export function minorInMessage(scope: MinorScope, minorName: string, teamName: string): string {
  return scope === 'tournament'
    ? MINOR_MESSAGES.minorInTournament(minorName, teamName)
    : MINOR_MESSAGES.minorInSeason(minorName, teamName);
}

export function minorLimitMessage(scope: MinorScope): string {
  return scope === 'tournament' ? MINOR_MESSAGES.minorLimitInTournament : MINOR_MESSAGES.minorLimit;
}

export function normalizeMinorName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function minorNameKey(name: string): string {
  return normalizeMinorName(name).toLowerCase();
}

const INVISIBLE_CHARACTER = /[\p{Cc}\p{Cf}]/u;

export function checkMinorName(
  name: string,
): { ok: true; name: string } | { ok: false; error: MinorNameError } {
  const normalized = normalizeMinorName(name);
  if (normalized === '') {
    return {
      ok: false,
      error: { field: 'minorName', code: 'minorNameEmpty', message: MINOR_MESSAGES.minorNameEmpty },
    };
  }
  if (normalized.length > MAX_MINOR_NAME_LENGTH) {
    return {
      ok: false,
      error: {
        field: 'minorName',
        code: 'minorNameTooLong',
        message: MINOR_MESSAGES.minorNameTooLong(normalized.length),
      },
    };
  }
  if (INVISIBLE_CHARACTER.test(normalized)) {
    return {
      ok: false,
      error: {
        field: 'minorName',
        code: 'minorNameInvisible',
        message: MINOR_MESSAGES.minorNameInvisible,
      },
    };
  }
  return { ok: true, name: normalized };
}

export function shortMinorName(name: string): string {
  const words = normalizeMinorName(name).split(' ');
  if (words.length < 2) return words[0] ?? '';
  const [initial = ''] = Array.from(words[words.length - 1]);
  return `${words[0]} ${initial.toUpperCase()}.`;
}
