import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { LeagueStatus } from './leagueStatus';

export const programLocationsValidator = v.array(
  v.object({ locationId: v.id('locations'), name: v.string() }),
);

export function programLocationReader(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
) {
  const names = new Map<Id<'locations'>, string | null>();
  const nameOf = async (id: Id<'locations'>): Promise<string | null> => {
    if (!names.has(id)) {
      const location = await ctx.db.get('locations', id);
      names.set(id, location?.organizationId === organizationId ? location.name : null);
    }
    return names.get(id) ?? null;
  };
  return async (ids: readonly Id<'locations'>[]) => {
    const locations: { locationId: Id<'locations'>; name: string }[] = [];
    for (const locationId of ids) {
      const name = await nameOf(locationId);
      if (name !== null) locations.push({ locationId, name });
    }
    return locations;
  };
}

export const withArchivedArg = { withArchived: v.optional(v.boolean()) };

export async function adminListRows<Row>(
  { withArchived, limit }: { withArchived: boolean | undefined; limit: number },
  read: (status: LeagueStatus, limit: number) => Promise<Row[]>,
  order: (a: Row, b: Row) => number,
): Promise<Row[]> {
  const current = [...(await read('draft', limit)), ...(await read('published', limit))]
    .sort(order)
    .slice(0, limit);
  return withArchived ? [...current, ...(await read('archived', limit))].sort(order) : current;
}

export const newestFirst = (a: { _creationTime: number }, b: { _creationTime: number }): number =>
  b._creationTime - a._creationTime;
