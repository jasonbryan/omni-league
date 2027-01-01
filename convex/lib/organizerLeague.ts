import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export async function organizerLocations(
  ctx: Pick<QueryCtx, 'db'>,
  { organizationId, locationIds }: Doc<'leagues'>,
): Promise<{ locationId: Id<'locations'>; name: string }[]> {
  const locations = [];
  for (const locationId of locationIds) {
    const location = await ctx.db.get('locations', locationId);
    if (location?.organizationId === organizationId) {
      locations.push({ locationId, name: location.name });
    }
  }
  return locations;
}
