import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { applicationFee, type ApplicationFee, type CheckoutFee } from '../payments/fee';
import { isTournament, parentOf, type ParentDoc, type ParentFields } from './parent';
import { placeReuseLimits, type PlaceReuseLimits } from './placeReuse';
import { copiedFees, type CopiedFees } from './priceWrites';

type Ctx = Pick<QueryCtx, 'db'>;
type PriceName = 'teamPriceCents' | 'playerPriceCents';

/** What a payment and its fee need of the season or the tournament that charges the price. */
export interface PricedParent extends PlaceReuseLimits {
  /** Names it on every payment and fee row. */
  fields: ParentFields;
  /** A tournament's is its program's. */
  name: string;
  organizationId: Id<'organizations'>;
  minimumRosterSize: number;
}

/** A price a season or a tournament charges, with the fee settings it copied at publish. */
export interface ParentPrice {
  parent: PricedParent;
  priceCents: number;
  fees: CopiedFees;
}

export interface Priced extends ParentPrice {
  team: Doc<'teams'>;
}

/** `null` where it does not charge this price. */
export async function parentPrice(
  ctx: Ctx,
  parent: ParentDoc,
  price: PriceName,
): Promise<ParentPrice | null> {
  const priceCents = parent[price];
  if (!priceCents) return null;
  const fees = copiedFees(parent);
  if (fees === null) throw new Error('A price has no copied fee settings');
  const { organizationId, minimumRosterSize } = parent;
  const [fields, name] = isTournament(parent)
    ? [{ tournamentId: parent._id }, await programName(ctx, parent.programId)]
    : [{ seasonId: parent._id }, parent.name];
  return {
    parent: { fields, name, organizationId, minimumRosterSize, ...placeReuseLimits(parent) },
    priceCents,
    fees,
  };
}

async function programName(ctx: Ctx, programId: Id<'programs'>): Promise<string> {
  const program = await ctx.db.get('programs', programId);
  if (program === null) throw new Error('No program has this id');
  return program.name;
}

/** `null` for a team whose season or tournament does not charge this price. */
export async function pricedAt(
  ctx: Ctx,
  team: Doc<'teams'>,
  price: PriceName,
): Promise<Priced | null> {
  const parent = await parentOf(ctx, team);
  const charged = parent && (await parentPrice(ctx, parent, price));
  return charged && { ...charged, team };
}

/** As `checkoutFee`, for a price paid outside the platform, where no charge carries any of the fee. */
export function billedFee(
  { priceCents, fees }: Pick<ParentPrice, 'priceCents' | 'fees'>,
  count: number,
): ApplicationFee {
  return applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: false,
  });
}

/** `count` is the places this payment is the first to pay for. */
export function checkoutFee(
  { priceCents, fees }: Pick<ParentPrice, 'priceCents' | 'fees'>,
  count: number,
): CheckoutFee {
  return applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: true,
  });
}
