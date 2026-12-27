import { ConvexError } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { requirePriceChange, requirePublishableFees, type CopiedFees } from './priceWrites';
import {
  SINGLE_CLASS_NOT_ALLOWED,
  takesSingleClasses,
  TRAINING_PRICE_FIELDS,
  TRAINING_PRICES_LOCKED_MESSAGE,
  type TrainingPrices,
} from './trainingPricing';

export function requirePublishableTraining(training: Doc<'trainings'>): CopiedFees {
  return requirePublishableFees(training, TRAINING_PRICE_FIELDS);
}

/** Locked by a place in the series or in one class, and by someone waiting for either. */
export async function trainingPricesLocked(
  ctx: Pick<QueryCtx, 'db'>,
  { _id: trainingId }: Doc<'trainings'>,
): Promise<boolean> {
  const registration = await ctx.db
    .query('trainingRegistrations')
    .withIndex('by_trainingId_and_classId', (q) => q.eq('trainingId', trainingId))
    .first();
  if (registration !== null) return true;
  const entries = ctx.db
    .query('trainingWaitlistEntries')
    .withIndex('by_trainingId_and_userId_and_participantKey', (q) =>
      q.eq('trainingId', trainingId),
    );
  for await (const { status } of entries) if (status === 'waiting') return true;
  return false;
}

export async function setTrainingPrices(
  ctx: MutationCtx,
  training: Doc<'trainings'>,
  prices: Required<TrainingPrices>,
  expected: Required<TrainingPrices>,
): Promise<void> {
  const fees = requirePriceChange(training, {
    fields: TRAINING_PRICE_FIELDS,
    prices,
    expected,
    locked: await trainingPricesLocked(ctx, training),
    lockedMessage: TRAINING_PRICES_LOCKED_MESSAGE,
  });
  if (prices.classPriceCents > 0 && !takesSingleClasses(training)) {
    throw new ConvexError(SINGLE_CLASS_NOT_ALLOWED);
  }
  await ctx.db.patch('trainings', training._id, {
    seriesPriceCents: prices.seriesPriceCents || undefined,
    classPriceCents: prices.classPriceCents || undefined,
    ...(training.status === 'published' && fees),
  });
}
