import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import {
  CAMP_SESSION_PRICE_FIELDS,
  CAMP_SESSION_PRICE_LOCKED_MESSAGE,
  type CampSessionPrice,
} from './campSessionPricing';
import { isFree } from './priceFields';
import {
  copiedFees,
  requirePriceChange,
  requirePublishableFees,
  type CopiedFees,
  type PriceChange,
} from './priceWrites';

type EveryPrice = Required<CampSessionPrice>;

export function requirePublishableCamp(sessions: readonly Doc<'campSessions'>[]): CopiedFees {
  const fees = requirePublishableFees({}, CAMP_SESSION_PRICE_FIELDS);
  for (const session of sessions) {
    requirePublishableFees(session, CAMP_SESSION_PRICE_FIELDS, { sessionName: session.name });
  }
  return fees;
}

export function sessionPriceLocked({
  registeredCount,
  waitlistCount,
}: Doc<'campSessions'>): boolean {
  return registeredCount > 0 || waitlistCount > 0;
}

export async function takeNewSessionPrice(
  ctx: MutationCtx,
  camp: Doc<'camps'>,
  prices: CampSessionPrice,
): Promise<void> {
  if (isFree(prices, CAMP_SESSION_PRICE_FIELDS)) return;
  await takePrice(ctx, camp, {}, { prices, locked: false });
}

export async function setSessionPrice(
  ctx: MutationCtx,
  camp: Doc<'camps'>,
  session: Doc<'campSessions'>,
  prices: EveryPrice,
  expected: EveryPrice,
): Promise<void> {
  await takePrice(ctx, camp, session, { prices, expected, locked: sessionPriceLocked(session) });
  await ctx.db.patch('campSessions', session._id, { priceCents: prices.priceCents || undefined });
}

async function takePrice(
  ctx: MutationCtx,
  camp: Doc<'camps'>,
  { priceCents }: CampSessionPrice,
  change: Pick<PriceChange, 'prices' | 'expected' | 'locked'>,
): Promise<void> {
  const held = copiedFees(camp);
  const fees = requirePriceChange(
    { ...held, priceCents },
    {
      ...change,
      fields: CAMP_SESSION_PRICE_FIELDS,
      lockedMessage: CAMP_SESSION_PRICE_LOCKED_MESSAGE,
    },
  );
  if (camp.status === 'published' && held === null) await ctx.db.patch('camps', camp._id, fees);
}
