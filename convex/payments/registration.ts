import { type ObjectType, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { lookupOnce } from '../lib/myRegistrations';
import { adjustmentText } from '../lib/paymentAdjustments';
import { newestRegistrationPayment } from '../lib/payments';
import { checkoutFee, type ParentPrice } from '../lib/priced';
import { copiedFees } from '../lib/priceWrites';
import {
  isCampRegistration,
  registrationRef,
  type RegistrationDoc,
  type RegistrationRef,
} from '../lib/registrationRef';
import { shownCharge, shownChargeValidator, type ShownCharge } from '../lib/shownCharge';
import type { PricePaid } from '../lib/teamConfirmation';
import { trainingClassDate } from '../lib/trainingPattern';
import { paymentsAvailabilityValidator, type PaymentsAvailability } from './availability';
import type { CheckoutFee } from './fee';
import { paymentStateValidator, shownPayment, shownPaymentFields } from './shownPayment';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

/** What one place costs, with the fee settings its camp or training program copied. */
export type PlacePrice = Pick<ParentPrice, 'priceCents' | 'fees'>;

/** `null` where nothing is charged. */
function placePrice(
  program: Doc<'camps'> | Doc<'trainings'>,
  priceCents: number | undefined,
): PlacePrice | null {
  if (!priceCents) return null;
  const fees = copiedFees(program);
  if (fees === null) throw new Error('A price has no copied fee settings');
  return { priceCents, fees };
}

export const campPlacePrice = (
  camp: Doc<'camps'>,
  { priceCents }: Doc<'campSessions'>,
): PlacePrice | null => placePrice(camp, priceCents);

export const trainingPlacePrice = (
  training: Doc<'trainings'>,
  place: 'series' | 'class',
): PlacePrice | null =>
  placePrice(training, place === 'class' ? training.classPriceCents : training.seriesPriceCents);

/** One person is one place, whoever the account holder registers. */
const placeFee = (price: PlacePrice): CheckoutFee => checkoutFee(price, 1);

/** Every way a person takes a place calls this after its own checks and before its first write. Joining a waitlist takes no place and does not call it. */
export async function assertPlacePayable(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  price: PlacePrice | null,
): Promise<void> {
  if (price !== null) await assertTakesPayments(ctx, organizationId);
}

/** What a register page is told of the price. Both are absent signed out and with no price. */
export const placeOfferFields = {
  payment: v.optional(shownChargeValidator),
  payments: v.optional(paymentsAvailabilityValidator),
};

export async function placeOffer(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  price: PlacePrice | null,
): Promise<ObjectType<typeof placeOfferFields>> {
  if (price === null) return {};
  return {
    payment: chargeOf(price),
    payments: await availabilityOf(ctx, organizationId),
  };
}

const chargeOf = (price: PlacePrice): ShownCharge => shownCharge(price, placeFee(price));

export interface PricedRegistration extends PlacePrice {
  ref: RegistrationRef;
  organizationId: Id<'organizations'>;
  /** What Checkout calls it. It never names the participant, who may be a minor. */
  item: string;
  fee: CheckoutFee;
}

/** The one reader of what a registration owes; `null` where nothing is charged. */
export async function pricedRegistration(
  ctx: Ctx,
  registration: RegistrationDoc,
): Promise<PricedRegistration | null> {
  const place = isCampRegistration(registration)
    ? await campPlace(ctx, registration)
    : await trainingPlace(ctx, registration);
  if (place.price === null) return null;
  const program = await ctx.db.get('programs', place.programId);
  if (program === null) throw new Error('No program has this id');
  return {
    ...place.price,
    ref: registrationRef(registration),
    organizationId: registration.organizationId,
    item: `${program.name}: ${place.name}`,
    fee: placeFee(place.price),
  };
}

interface Place {
  price: PlacePrice | null;
  programId: Id<'programs'>;
  name: string;
}

async function campPlace(
  ctx: Ctx,
  { campId, sessionId }: Doc<'campRegistrations'>,
): Promise<Place> {
  const camp = await ctx.db.get('camps', campId);
  const session = await ctx.db.get('campSessions', sessionId);
  if (camp === null || session === null) throw new Error('No camp session has this id');
  return {
    price: campPlacePrice(camp, session),
    programId: camp.programId,
    name: session.name,
  };
}

async function trainingPlace(
  ctx: Ctx,
  { trainingId, classId }: Doc<'trainingRegistrations'>,
): Promise<Place> {
  const training = await ctx.db.get('trainings', trainingId);
  if (training === null) throw new Error('No training program has this id');
  const { programId } = training;
  if (classId === undefined) {
    return { price: trainingPlacePrice(training, 'series'), programId, name: 'series' };
  }
  const trainingClass = await ctx.db.get('trainingClasses', classId);
  if (trainingClass === null) throw new Error('No class has this id');
  return {
    price: trainingPlacePrice(training, 'class'),
    programId,
    name: `class on ${trainingClassDate(trainingClass.date)}`,
  };
}

/** What has settled a registration's price, a bank payment still in progress left out. */
export async function registrationPricePaid(
  ctx: Ctx,
  ref: RegistrationRef,
): Promise<PricePaid | null> {
  return (await newestRegistrationPayment(ctx, ref, 'paid')) === null ? null : 'checkout';
}

/** On the account holder's own registration, beside its id. */
export const registrationPaymentFields = {
  state: paymentStateValidator,
  ...shownPaymentFields,
  availability: paymentsAvailabilityValidator,
};

export type RegistrationPayment = ObjectType<typeof registrationPaymentFields>;

/** Reads the payments of the account holder's own registrations, and each organization's account once. */
export function registrationPayments(
  ctx: Ctx,
): (registration: RegistrationDoc) => Promise<RegistrationPayment | null> {
  const availability = lookupOnce((id: Id<'organizations'>) => availabilityOf(ctx, id));
  return async (registration) =>
    registrationPayment(
      ctx,
      registration,
      (await availability(registration.organizationId)) ?? 'unavailable',
    );
}

/** For the account holder only: the caller has checked that. `null` with no price. */
async function registrationPayment(
  ctx: Ctx,
  registration: RegistrationDoc,
  availability: PaymentsAvailability,
): Promise<RegistrationPayment | null> {
  const priced = await pricedRegistration(ctx, registration);
  if (priced === null) return null;
  const { ref } = priced;
  const shown = await shownPayment(
    await registrationPricePaid(ctx, ref),
    priced,
    (status) => newestRegistrationPayment(ctx, ref, status),
    () => shownCharge(priced, priced.fee),
  );
  const paid = await newestRegistrationPayment(ctx, ref, 'paid');
  const text = paid && adjustmentText(paid);
  return { ...shown, ...(text !== null && { adjustments: [text] }), availability };
}
