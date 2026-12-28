import { type Infer, type ObjectType, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { assertFreeRegistrationBillable } from '../lib/billingRestrictions';
import { replacedClassesOf } from '../lib/classCredit';
import { participantKey, participantValidator } from '../lib/individualRegistration';
import { lookupOnce } from '../lib/myRegistrations';
import { offlineRegistrationPayment } from '../lib/offlinePayments';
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
import { priceState, type PricePaid, type PriceState } from '../lib/teamConfirmation';
import { trainingClassDate } from '../lib/trainingPattern';
import { paymentsAvailabilityValidator, type PaymentsAvailability } from './availability';
import type { CheckoutFee } from './fee';
import {
  adjustmentsField,
  paidOfflineField,
  paymentStateValidator,
  shownPayment,
  shownPaymentFields,
} from './shownPayment';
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

/** Stripe's smallest charge is $0.50, and less than this might not leave room for the fee above it. */
const LEAST_DUE_CENTS = 100;

/** The price left to pay, with its fee. */
export interface PlaceDue extends PlacePrice {
  /** The people the fee's floor is taken for. */
  count: number;
  fee: CheckoutFee;
}

interface PlaceCharge {
  price: PlacePrice;
  /** Set on a series that takes the place of a paid class. */
  creditCents?: number;
  /** `null` where the paid classes cover the series. */
  due: PlaceDue | null;
}

/** What the classes that a series replaced have settled of it. */
interface Settled {
  creditCents?: number | undefined;
  floorCovered?: boolean | undefined;
}

/** One person is one place, whoever the account holder registers, and a class can have collected this person's floor already. */
function placeCharge(price: PlacePrice, { creditCents, floorCovered }: Settled): PlaceCharge {
  if (creditCents === undefined) return { price, due: dueOf(price, floorCovered ? 0 : 1) };
  const left = { ...price, priceCents: price.priceCents - creditCents };
  return { price, creditCents, due: left.priceCents < LEAST_DUE_CENTS ? null : dueOf(left, 0) };
}

const dueOf = (price: PlacePrice, count: number): PlaceDue => ({
  ...price,
  count,
  fee: checkoutFee(price, count),
});

const settledOf = (registration: RegistrationDoc): Settled =>
  isCampRegistration(registration) ? {} : registration;

/** Every way a person takes a place calls this after its own checks and before its first write. Joining a waitlist takes no place and does not call it. */
export async function assertPlacePayable(
  ctx: Ctx,
  program: Doc<'camps'> | Doc<'trainings'>,
  price: PlacePrice | null,
): Promise<void> {
  if (price === null) await assertFreeRegistrationBillable(ctx, program);
  else await assertTakesPayments(ctx, program.organizationId);
}

/** As `assertPlacePayable`, for a series that takes the place of the participant's `replaced` classes. */
export async function assertSeriesPayable(
  ctx: Ctx,
  training: Doc<'trainings'>,
  replaced: readonly Doc<'trainingRegistrations'>[],
): Promise<void> {
  const price = trainingPlacePrice(training, 'series');
  const { credit, floorCovered } = await replacedClassesOf(ctx, replaced);
  if (price === null) {
    if (!floorCovered) await assertFreeRegistrationBillable(ctx, training);
    return;
  }
  const { due } = placeCharge(price, { creditCents: credit?.creditCents, floorCovered });
  if (due !== null) await assertTakesPayments(ctx, training.organizationId);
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

const classCreditValidator = v.object({
  participant: participantValidator,
  /** 0 where the classes had no price. The series then costs its price, with no second floor in its fee. */
  creditCents: v.number(),
  /** Absent where nothing is left to pay. */
  payment: v.optional(shownChargeValidator),
});

/** The caller and each of their children whose classes change what the series would cost them. Absent with none. */
export const classCreditsField = { credits: v.optional(v.array(classCreditValidator)) };

/** `singles` are the caller's own single-class registrations: the caller has checked that. */
export async function classCreditsToOffer(
  ctx: Ctx,
  price: PlacePrice,
  singles: readonly Doc<'trainingRegistrations'>[],
): Promise<ObjectType<typeof classCreditsField>> {
  const byParticipant = new Map<string, Doc<'trainingRegistrations'>[]>();
  for (const row of singles) {
    const key = participantKey(row.participant);
    byParticipant.set(key, [...(byParticipant.get(key) ?? []), row]);
  }
  const credits: Infer<typeof classCreditValidator>[] = [];
  for (const classes of byParticipant.values()) {
    const { credit, floorCovered } = await replacedClassesOf(ctx, classes);
    if (!floorCovered) continue;
    const charge = placeCharge(price, { creditCents: credit?.creditCents, floorCovered });
    credits.push({
      participant: classes[0].participant,
      creditCents: credit?.creditCents ?? 0,
      ...(charge.due && { payment: shownDue(price, charge.due) }),
    });
  }
  return credits.length === 0 ? {} : { credits };
}

/** The price as listed, beside the amount that is left of it. */
const shownDue = (price: PlacePrice, { fee }: PlaceDue): ShownCharge => shownCharge(price, fee);

const chargeOf = (price: PlacePrice): ShownCharge => shownDue(price, dueOf(price, 1));

export interface PricedRegistration extends PlaceCharge {
  ref: RegistrationRef;
  organizationId: Id<'organizations'>;
  /** What Checkout calls it. It never names the participant, who may be a minor. */
  item: string;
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
    ...placeCharge(place.price, settledOf(registration)),
    ref: registrationRef(registration),
    organizationId: registration.organizationId,
    item: `${program.name}: ${place.name}`,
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
  if ((await newestRegistrationPayment(ctx, ref, 'paid')) !== null) return 'checkout';
  return (await offlineRegistrationPayment(ctx, ref)) === null ? null : 'offline';
}

/** On the account holder's own registration, beside its id. */
export const registrationPaymentFields = {
  state: paymentStateValidator,
  ...shownPaymentFields,
  /** What paid classes took off the price. */
  creditCents: v.optional(v.number()),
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
  const { ref, price, creditCents, due } = priced;
  const { priceCents } = price;
  // A stored payment and a mark hold only what was left of the price.
  const credited = creditCents === undefined ? {} : { priceCents, creditCents };
  if (due === null) {
    return {
      state: 'paid',
      paymentId: null,
      priceCents,
      amountCents: 0,
      ...credited,
      availability,
    };
  }
  const shown = await shownPayment(
    ctx,
    await registrationPricePaid(ctx, ref),
    due,
    (status) => newestRegistrationPayment(ctx, ref, status),
    () => shownDue(price, due),
  );
  return { ...shown, ...credited, ...(await adjustmentsOf(ctx, ref)), availability };
}

async function adjustmentsOf(
  ctx: Ctx,
  ref: RegistrationRef,
): Promise<ObjectType<typeof adjustmentsField>> {
  const paid = await newestRegistrationPayment(ctx, ref, 'paid');
  const text = paid && adjustmentText(paid);
  return text === null ? {} : { adjustments: [text] };
}

async function registrationPriceState(
  ctx: Ctx,
  registration: RegistrationDoc,
  price: PlacePrice,
): Promise<PriceState> {
  if (placeCharge(price, settledOf(registration)).due === null) return 'paid';
  const ref = registrationRef(registration);
  const pricePaid = await registrationPricePaid(ctx, ref);
  // A full session is read whole, so a row reads no more than it needs.
  const pending = pricePaid === null ? await newestRegistrationPayment(ctx, ref, 'pending') : null;
  return priceState(pricePaid, pending);
}

/** On an organizer's list of registrants, where the place has a price. It holds no amount. */
export const registrantPaymentField = {
  payment: v.optional(
    v.object({
      state: v.union(v.literal('due'), v.literal('processing'), v.literal('paid')),
      ...paidOfflineField,
      ...adjustmentsField,
    }),
  ),
};

/** For the program's organizers only: the caller has checked that. `price` is that of the registration's own place. */
export async function registrantPayment(
  ctx: Ctx,
  registration: RegistrationDoc,
  price: PlacePrice | null,
): Promise<ObjectType<typeof registrantPaymentField>> {
  if (price === null) return {};
  const state = await registrationPriceState(ctx, registration, price);
  if (state === 'due' || state === 'processing') return { payment: { state } };
  if (state === 'paid_offline') return { payment: { state: 'paid', paidOffline: true } };
  const adjustments = await adjustmentsOf(ctx, registrationRef(registration));
  return { payment: { state: 'paid', ...adjustments } };
}

/** Whether any of these registrations, each of a place at `price`, has its payment due. */
export async function anyPaymentDue(
  ctx: Ctx,
  registrations: readonly RegistrationDoc[],
  price: PlacePrice | null,
): Promise<boolean> {
  if (price === null) return false;
  for (const registration of registrations) {
    if ((await registrationPriceState(ctx, registration, price)) === 'due') return true;
  }
  return false;
}
