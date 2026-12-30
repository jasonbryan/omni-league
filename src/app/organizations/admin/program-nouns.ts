import type { ProgramType } from '../../../../convex/lib/programs';

export type PlacesProgramType = 'camp' | 'training';

/** What the staff screens call a program of each type. */
export const PROGRAM_NOUNS: Readonly<Record<ProgramType, { one: string; many: string }>> = {
  league: { one: 'league', many: 'leagues' },
  tournament: { one: 'tournament', many: 'tournaments' },
  camp: { one: 'camp', many: 'camps' },
  training: { one: 'training program', many: 'training programs' },
};
