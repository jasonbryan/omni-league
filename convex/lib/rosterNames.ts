// The one rule for how a roster entry is named to a reader.
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { TeamReader } from './access';
import { shortMinorName } from './minorName';

/** Requirements, Accounts: players on other teams see a minor's first name and last initial. */
export const seesFullMinorNames = (
  { organizes, rosteredTeamIds }: Pick<TeamReader, 'organizes' | 'rosteredTeamIds'>,
  teamId: Id<'teams'>,
): boolean => organizes || rosteredTeamIds.has(teamId);

export async function rosterEntryName(
  ctx: Pick<QueryCtx, 'db'>,
  { userId, minorName }: Pick<Doc<'rosterEntries'>, 'userId' | 'minorName'>,
  { fullMinorNames }: { fullMinorNames: boolean },
): Promise<string> {
  if (minorName !== undefined) return fullMinorNames ? minorName : shortMinorName(minorName);
  return (await ctx.db.get('users', userId))?.name ?? '';
}
