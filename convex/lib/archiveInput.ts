// Imports only `convex/values` and other such `convex/lib/` files, so the app can show the texts without the server code.
import { ConvexError } from 'convex/values';
import type { ProgramType } from './programs';

const ONE: Readonly<Record<ProgramType, string>> = {
  league: 'league',
  tournament: 'tournament',
  camp: 'camp',
  training: 'training program',
};

export type ArchiveRefusalCode = 'programInProgress' | 'programHasPeople';

export const ARCHIVE_REFUSALS: Readonly<Record<ArchiveRefusalCode, string>> = {
  programInProgress: 'It’s in progress. You can archive it after its last day.',
  programHasPeople:
    'People are registered or waiting for dates still to come. You can archive it after those dates.',
};

export function archiveRefused(
  code: ArchiveRefusalCode,
): ConvexError<{ code: ArchiveRefusalCode; message: string }> {
  return new ConvexError({ code, message: ARCHIVE_REFUSALS[code] });
}

export const PROGRAM_ARCHIVED_CODE = 'programArchived';

export function programArchivedMessage(type: ProgramType): string {
  return `This ${ONE[type]} is archived, so it can’t be changed.`;
}

export function programArchived(
  type: ProgramType,
): ConvexError<{ code: typeof PROGRAM_ARCHIVED_CODE; message: string }> {
  return new ConvexError({ code: PROGRAM_ARCHIVED_CODE, message: programArchivedMessage(type) });
}
