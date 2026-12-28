export const FOR_GAME = 'statLines:forGame';

export const BEACH_FIELDS = [
  { key: 'aces', label: 'Aces' },
  { key: 'kills', label: 'Kills' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'digs', label: 'Digs' },
];

export const LATER = Date.parse('2027-06-20T18:00:00Z');

const entry = (rosterEntryId: string, name: string, active = true) => ({
  rosterEntryId,
  name,
  active,
});

export const LENA = entry('re_lena', 'Lena Ortiz');
export const MARCO = entry('re_marco', 'Marco Diaz');
export const UNPAID = entry('re_leo', 'Leo Ramirez', false);
export const GONE = { rosterEntryId: 're_gone', name: 'Priya Shah', values: { aces: 2, digs: 7 } };

export const line = (rosterEntryId: string, name: string, values: Record<string, number> = {}) => ({
  rosterEntryId,
  name,
  values,
});

interface TeamChanges {
  enteredAt?: number | null;
  lines?: unknown[];
  editor?: { lockAt: number; entries: unknown[] };
}

export const shoreTeam = (changes: TeamChanges = {}) => ({
  teamId: 't_shore',
  name: 'Shore Thing',
  enteredAt: null,
  lines: [],
  ...changes,
});

export const sandTeam = (changes: TeamChanges = {}) => ({
  teamId: 't_sand',
  name: 'Sandstorm',
  enteredAt: null,
  lines: [],
  ...changes,
});

export const editorOf = (...entries: unknown[]) => ({ lockAt: LATER, entries });

export const answerOf = (
  shore: object = shoreTeam(),
  sand: object = sandTeam(),
  fields: object[] = BEACH_FIELDS,
) => ({ fields, teams: [shore, sand] });
