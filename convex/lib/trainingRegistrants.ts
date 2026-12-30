import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { registrantPayment, trainingPlacePrice } from '../payments/registration';
import {
  byName,
  namedParticipants,
  type May,
  type NamedParticipant,
  type RegistrantPayment,
} from './campRegistrants';
import { REGISTRATIONS_OF_ONE_KIND_LIMIT } from './trainingRegistrationReads';

export interface TrainingRegistrant extends NamedParticipant, RegistrantPayment {
  registrationId: Id<'trainingRegistrations'>;
  kind: 'series' | 'class';
  registeredAt: number;
}

const kindOf = ({ classId }: Doc<'trainingRegistrations'>) =>
  classId === undefined ? 'series' : 'class';

/** A cancelled class has no registrants: the series takes no place in it, and cancelling needs none registered. */
export async function trainingClassRegistrantsOf(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  training: Doc<'trainings'>,
  trainingClass: Doc<'trainingClasses'>,
  may: May,
): Promise<TrainingRegistrant[]> {
  if (trainingClass.status === 'cancelled') return [];
  const { trainingId } = trainingClass;
  const series = await ctx.db
    .query('trainingRegistrations')
    .withIndex('by_trainingId_and_classId', (q) =>
      q.eq('trainingId', trainingId).eq('classId', undefined),
    )
    .take(REGISTRATIONS_OF_ONE_KIND_LIMIT);
  const singles = await ctx.db
    .query('trainingRegistrations')
    .withIndex('by_trainingId_and_classId', (q) =>
      q.eq('trainingId', trainingId).eq('classId', trainingClass._id),
    )
    .take(REGISTRATIONS_OF_ONE_KIND_LIMIT);
  const rows = [...series, ...singles];
  const named = await namedParticipants(ctx, rows, may);
  const prices = {
    series: trainingPlacePrice(training, 'series'),
    class: trainingPlacePrice(training, 'class'),
  };
  const payments = may('viewPaymentState')
    ? await Promise.all(
        rows.map((registration) =>
          registrantPayment(ctx, registration, prices[kindOf(registration)]),
        ),
      )
    : [];
  return rows
    .map((registration, index): TrainingRegistrant => ({
      registrationId: registration._id,
      kind: kindOf(registration),
      registeredAt: registration.createdAt,
      ...named[index],
      ...payments[index],
    }))
    .sort(byName);
}
