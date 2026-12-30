import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export const programLocationsValidator = v.array(
  v.object({ locationId: v.id('locations'), name: v.string() }),
);

/** Names each location once across a list's rows, and drops an id of another organization. */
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
