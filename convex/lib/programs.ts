import { v, type Infer } from 'convex/values';
import { leagueStatusValidator } from './leagueStatus';

export const programTypeValidator = v.union(
  v.literal('league'),
  v.literal('tournament'),
  v.literal('camp'),
  v.literal('training'),
);

export type ProgramType = Infer<typeof programTypeValidator>;

export const PROGRAM_TYPES: readonly ProgramType[] = ['league', 'tournament', 'camp', 'training'];

export const programStatusValidator = leagueStatusValidator;

export const SEARCHABLE_PROGRAM_TYPES: readonly ProgramType[] = [
  'league',
  'tournament',
  'camp',
  'training',
];

export const DIVISIONLESS_PROGRAM_TYPES: readonly ProgramType[] = ['camp', 'training'];

export function searchableProgramTypes(
  withCamps: boolean | undefined,
  withTraining: boolean | undefined,
): readonly ProgramType[] {
  return SEARCHABLE_PROGRAM_TYPES.filter(
    (type) =>
      (type !== 'camp' || withCamps === true) && (type !== 'training' || withTraining === true),
  );
}
