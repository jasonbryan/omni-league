// Imports only `convex/values` and other such `convex/lib/` files, so the app can read the texts and
// tell the refusal from another failure without the server code.
import { ConvexError } from 'convex/values';
import { PREVIEW_ORIGIN_PATTERN } from './previewOrigin';
import { PROGRAM_TYPES, type ProgramType } from './programs';

export const PROGRAM_TYPE_NOT_OPEN_CODE = 'program_type_not_open';

// Production takes no registration that cannot carry the application fee.
export const PROGRAM_TYPES_WITH_PAYMENTS: readonly ProgramType[] = [
  'league',
  'tournament',
  'camp',
  'training',
];

export interface ProgramTypesEnv {
  readonly IS_TEST?: string | undefined;
  readonly PREVIEW_ORIGIN_PATTERN?: string | undefined;
}

export function publishableProgramTypes(env: ProgramTypesEnv): readonly ProgramType[] {
  const localE2eOrPreview =
    env.IS_TEST === 'true' || env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN;
  return localE2eOrPreview ? PROGRAM_TYPES : PROGRAM_TYPES_WITH_PAYMENTS;
}

const PLURAL_NAMES: Record<ProgramType, string> = {
  league: 'leagues',
  tournament: 'tournaments',
  camp: 'camps',
  training: 'training programs',
};

function capitalized(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function programTypeClosedTitle(type: ProgramType): string {
  return `${capitalized(PLURAL_NAMES[type])} can't be published yet.`;
}

export function programTypeClosedReason(type: ProgramType): string {
  return `Registration for ${PLURAL_NAMES[type]} opens once online payments for them are ready.`;
}

export const DRAFTS_STAY_OPEN = 'You can create and edit drafts now.';

export function programTypeNotOpenMessage(type: ProgramType): string {
  return `${programTypeClosedTitle(type)} ${programTypeClosedReason(type)}`;
}

export function programTypeClosedNote(type: ProgramType): string {
  return `${programTypeNotOpenMessage(type)} ${DRAFTS_STAY_OPEN}`;
}

export function programTypeNotOpen(
  type: ProgramType,
): ConvexError<{ code: typeof PROGRAM_TYPE_NOT_OPEN_CODE; message: string }> {
  return new ConvexError({
    code: PROGRAM_TYPE_NOT_OPEN_CODE,
    message: programTypeNotOpenMessage(type),
  });
}

export function assertProgramTypeOpen(env: ProgramTypesEnv, type: ProgramType): void {
  if (!publishableProgramTypes(env).includes(type)) throw programTypeNotOpen(type);
}

export function isProgramTypeNotOpen(failure: unknown): boolean {
  if (!(failure instanceof ConvexError)) return false;
  const data: unknown = failure.data;
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { code?: unknown }).code === PROGRAM_TYPE_NOT_OPEN_CODE
  );
}
