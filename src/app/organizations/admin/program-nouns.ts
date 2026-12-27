export type PlacesProgramType = 'camp' | 'training';

/** What the staff screens call a program of each type. */
export const PROGRAM_NOUNS: Readonly<Record<PlacesProgramType, { one: string; many: string }>> = {
  camp: { one: 'camp', many: 'camps' },
  training: { one: 'training program', many: 'training programs' },
};
