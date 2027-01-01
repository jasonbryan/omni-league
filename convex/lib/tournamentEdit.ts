import { v, type Infer } from 'convex/values';
import { DEFAULT_SETS_PER_GAME, setsPerGameValidator, type SetsPerGame } from './sports';

export const structureValidator = v.union(v.literal('bracket'), v.literal('pools'));

export type Structure = Infer<typeof structureValidator>;

export const DEFAULT_STRUCTURE: Structure = 'bracket';

export const bracketTypeValidator = v.union(v.literal('single'), v.literal('double'));

export type BracketType = Infer<typeof bracketTypeValidator>;

export const DEFAULT_BRACKET_TYPE: BracketType = 'single';

export const grandFinalValidator = v.union(v.literal('ifNecessary'), v.literal('single'));

export type GrandFinal = Infer<typeof grandFinalValidator>;

export const DEFAULT_GRAND_FINAL: GrandFinal = 'ifNecessary';

export const playsDecidingGame = ({ grandFinal }: { grandFinal?: GrandFinal | undefined }) =>
  (grandFinal ?? DEFAULT_GRAND_FINAL) === 'ifNecessary';

export const tournamentEditableValidator = v.object({
  startDate: v.string(),
  endDate: v.string(),
  registrationDeadline: v.string(),
  maximumTeams: v.number(),
  setsPerGame: setsPerGameValidator,
  structure: v.optional(structureValidator),
  bracketType: v.optional(bracketTypeValidator),
  grandFinal: v.optional(grandFinalValidator),
});

export type TournamentEditable = Infer<typeof tournamentEditableValidator>;

export function editableOf(tournament: {
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  maximumTeams: number;
  setsPerGame?: SetsPerGame | undefined;
  structure?: Structure | undefined;
  bracketType?: BracketType | undefined;
  grandFinal?: GrandFinal | undefined;
}): TournamentEditable {
  return {
    startDate: tournament.startDate,
    endDate: tournament.endDate,
    registrationDeadline: tournament.registrationDeadline,
    maximumTeams: tournament.maximumTeams,
    setsPerGame: tournament.setsPerGame ?? DEFAULT_SETS_PER_GAME,
    structure: tournament.structure ?? DEFAULT_STRUCTURE,
    bracketType: tournament.bracketType ?? DEFAULT_BRACKET_TYPE,
    ...(tournament.grandFinal && { grandFinal: tournament.grandFinal }),
  };
}

export function sameStructure(a: TournamentEditable, b: TournamentEditable): boolean {
  return a.structure === undefined || b.structure === undefined || a.structure === b.structure;
}

function sameBracket(a: TournamentEditable, b: TournamentEditable): boolean {
  return (
    (a.bracketType === undefined ||
      b.bracketType === undefined ||
      a.bracketType === b.bracketType) &&
    (a.grandFinal === undefined || b.grandFinal === undefined || a.grandFinal === b.grandFinal)
  );
}

export function sameEditable(a: TournamentEditable, b: TournamentEditable): boolean {
  return (
    a.startDate === b.startDate &&
    a.endDate === b.endDate &&
    a.registrationDeadline === b.registrationDeadline &&
    a.maximumTeams === b.maximumTeams &&
    a.setsPerGame === b.setsPerGame &&
    sameStructure(a, b) &&
    sameBracket(a, b)
  );
}
