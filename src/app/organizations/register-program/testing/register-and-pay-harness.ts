import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import { onTestFinished, vi } from 'vitest';
import type { api } from '../../../core/data/convex';
import { REPLACE_PAGE } from '../../../payments/checkout-after-form';
import { Elsewhere, openAdmin } from '../../admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS, type Payments } from '../../admin/testing/payments-harness';
import { RegisterCampPage } from '../../register-camp/register-camp-page';
import { RegisterTrainingPage } from '../../register-training/register-training-page';

type CampAnswer = NonNullable<FunctionReturnType<typeof api.campRegistrations.getForRegistration>>;
type TrainingAnswer = NonNullable<
  FunctionReturnType<typeof api.trainingRegistrations.getForRegistration>
>;
/** What every offer's answer shares, so one test can change any. */
type Shared = Pick<
  CampAnswer & TrainingAnswer,
  'minimumAge' | 'maximumAge' | 'registered' | 'waitlisted' | 'payment' | 'payments'
>;

export const START = 'payments:start';
export const CHECKOUT = 'https://checkout.example.test/cs_1';
export const ORGANIZATION = 'Gulf Coast Sport & Social';

export const UNAVAILABLE = { payments: 'unavailable' } satisfies Partial<Shared>;
export const NOT_CONFIGURED = { payments: 'not_configured' } satisfies Partial<Shared>;
export const ADULTS_ONLY = { minimumAge: 18, maximumAge: 99 } satisfies Partial<Shared>;

const COMMON = {
  organizationName: ORGANIZATION,
  minimumAge: 9,
  maximumAge: 99,
  registered: false,
  waitlisted: false,
  payments: 'available',
} as const;

const PRICED_CAMP: CampAnswer = {
  ...COMMON,
  name: 'Gulf Skills Camp',
  session: {
    sessionId: 'session_week1' as never,
    name: 'Week 1',
    startDate: '2027-07-05',
    endDate: '2027-07-09',
    dailyStartTime: '09:00',
    dailyEndTime: '12:00',
    registrationDeadline: '2027-06-28',
    placesLeft: 12,
  },
  payment: { priceCents: 15_000, amountCents: 15_000 },
};

const PRICED_SERIES: TrainingAnswer = {
  ...COMMON,
  trainingId: 'training_1' as never,
  name: 'Tuesday Serving Clinic',
  pattern: {
    weekday: 2,
    startTime: '18:00',
    endTime: '19:00',
    firstDate: '2027-06-08',
    weeks: 8,
    registrationDeadline: '2027-06-01',
  },
  classCount: 8,
  placesLeft: 12,
  payment: { priceCents: 12_000, amountCents: 12_000 },
};

const SINGLE_CLASS = {
  classId: 'class_1' as never,
  date: '2027-06-08',
  startTime: '18:00',
  endTime: '19:00',
  placesLeft: 12,
  allowed: true,
};

const PRICED_CLASS: TrainingAnswer = {
  ...PRICED_SERIES,
  singleClass: SINGLE_CLASS,
  payment: { priceCents: 2_000, amountCents: 2_000 },
};

export interface RegisterOffer {
  kind: string;
  /** As the button and the facts write it. */
  price: string;
  answer: CampAnswer | TrainingAnswer;
  /** The answer once the last place went, which offers the waitlist. */
  full: Partial<CampAnswer> | Partial<TrainingAnswer>;
  /** What the server says to a press for the last place, which went to someone else. */
  fullCode: string;
  feeShown: Partial<Shared>;
  /** As the button and the note under it write them. */
  amountWithFee: string;
  fee: string;
  get: string;
  register: string;
  join: string;
  /** What `payments.start` is told. */
  target: object;
  route: string;
  component: Type<unknown>;
  url: string;
  programPath: string;
}

export const REGISTRATION_ID = 'registration_1';
export const NOT_OPENED_HOME = `/app?registrationPayment=not_opened&registration=${REGISTRATION_ID}`;

const CAMP_PATH = 'organizations/gulf-coast-sport-social/camps/gulf-skills-camp';
export const CAMP: RegisterOffer = {
  kind: 'camp session',
  price: '$150.00',
  answer: PRICED_CAMP,
  full: { session: { ...PRICED_CAMP.session!, placesLeft: 0 } },
  fullCode: 'sessionFull',
  feeShown: { payment: { priceCents: 15_000, amountCents: 15_750, platformFeeCents: 750 } },
  amountWithFee: '$157.50',
  fee: '$7.50',
  get: 'campRegistrations:getForRegistration',
  register: 'campRegistrations:register',
  join: 'campWaitlist:join',
  target: { kind: 'registration', campRegistrationId: REGISTRATION_ID },
  route: 'app/organizations/:orgSlug/camps/:campSlug/register',
  component: RegisterCampPage,
  url: `/app/${CAMP_PATH}/register?session=session_week1`,
  programPath: `/${CAMP_PATH}`,
};

const TRAINING_PATH = 'organizations/gulf-coast-sport-social/training/tuesday-serving-clinic';
export const SERIES: RegisterOffer = {
  kind: 'training series',
  price: '$120.00',
  answer: PRICED_SERIES,
  full: { placesLeft: 0, fullClassDate: '2027-06-08' },
  fullCode: 'classFull',
  feeShown: { payment: { priceCents: 12_000, amountCents: 12_600, platformFeeCents: 600 } },
  amountWithFee: '$126.00',
  fee: '$6.00',
  get: 'trainingRegistrations:getForRegistration',
  register: 'trainingRegistrations:register',
  join: 'trainingWaitlist:join',
  target: { kind: 'registration', trainingRegistrationId: REGISTRATION_ID },
  route: 'app/organizations/:orgSlug/training/:trainingSlug/register',
  component: RegisterTrainingPage,
  url: `/app/${TRAINING_PATH}/register`,
  programPath: `/${TRAINING_PATH}`,
};

type ClassCredit = NonNullable<TrainingAnswer['credits']>[number];

type SavedMinor = FunctionReturnType<typeof api.minors.listMine>[number];

export const LIST_MINORS = 'minors:listMine';
export const ADD_MINOR = 'minors:add';

export const savedMinor = (name: string): SavedMinor => ({
  minorId: `minor_${name.toLowerCase().replace(/\W+/g, '_')}` as never,
  name,
});
/** As the account's list answers them. */
export const SAM_SAVED = savedMinor('Sam R.');
export const SAM = { kind: 'minor', minorId: SAM_SAVED.minorId, minorName: 'Sam R.' } as const;

/** One $20.00 class of the series, paid for the account holder. */
export const PART_CREDIT: ClassCredit = {
  participant: { kind: 'self' },
  creditCents: 2_000,
  payment: { priceCents: 12_000, amountCents: 10_000 },
};
export const PART_CREDIT_WITH_FEE: ClassCredit = {
  ...PART_CREDIT,
  payment: { priceCents: 12_000, amountCents: 10_500, platformFeeCents: 500 },
};
/** Classes that cost as much as the series. */
export const FULL_CREDIT: ClassCredit = { participant: { kind: 'self' }, creditCents: 12_000 };

export const SINGLE: RegisterOffer = {
  ...SERIES,
  kind: 'class',
  price: '$20.00',
  answer: PRICED_CLASS,
  full: { singleClass: { ...SINGLE_CLASS, placesLeft: 0 } },
  feeShown: { payment: { priceCents: 2_000, amountCents: 2_200, platformFeeCents: 200 } },
  amountWithFee: '$22.00',
  fee: '$2.00',
  url: `/app/${TRAINING_PATH}/register?class=class_1`,
};

export const OFFERS = [CAMP, SERIES, SINGLE];

/** What the page's query answers once the press has registered the account holder, while Checkout opens. */
const registeredAnswer = (answer: RegisterOffer['answer']) =>
  'singleClass' in answer
    ? { ...answer, singleClass: { ...answer.singleClass, held: 'class' } }
    : { ...answer, registered: true, credits: undefined };

/** `minors` are the saved ones, `null` while the list has not answered. `chosen` is the radio the form opens with. */
interface Who {
  minors?: readonly SavedMinor[] | null;
  chosen?: string | null;
}

/** The page with its first answer. `replaced` collects the addresses that take its place. */
export async function openRegisterProgram(
  offer: RegisterOffer,
  first: object = {},
  payments: Partial<Payments> | null = {},
  who: Who = {},
) {
  const { minors = [SAM_SAVED], chosen = 'self' } = who;
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-05-01T18:00:00Z') });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const replaced: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: REPLACE_PAGE, useValue: (url: string) => replaced.push(url) }],
  });
  const o = await openAdmin(
    [
      { path: offer.route, component: offer.component },
      { path: '**', component: Elsewhere },
    ],
    offer.url,
  );
  await o.flush();
  o.acceptToken();
  await o.flush();
  /** The page's query answers with the priced place, changed as given. */
  const answer = async (changes: object = {}) => {
    o.subscription(offer.get)!.emit({ ...offer.answer, ...changes });
    await o.flush();
  };
  if (payments !== null) o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...payments });
  if (minors !== null) o.convex.answerEvery(LIST_MINORS, minors);
  await answer(first);

  const submitButton = () => o.page.querySelector<HTMLButtonElement>('button[type="submit"]');
  const ageBox = () => o.page.querySelector<HTMLButtonElement>('#age-confirmed');
  const callsOf = (name: string) => o.convex.calls.filter((call) => call.name === name);
  const radio = (key: string) => o.page.querySelector<HTMLInputElement>(`#participant-${key}`);
  /** By the key of the option, such as the id of a saved minor. */
  const choose = async (key: string) => {
    radio(key)!.click();
    await o.flush();
  };
  const nameMinor = async (name: string) => {
    await choose('new');
    const input = o.page.querySelector<HTMLInputElement>('#minor-name')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await o.flush();
  };
  const confirmAge = async () => {
    if (ageBox()?.getAttribute('aria-checked') !== 'true') ageBox()?.click();
    await o.flush();
  };
  const press = async () => {
    await confirmAge();
    submitButton()!.focus();
    submitButton()!.click();
    await o.flush();
  };
  const refuse = async (error: Error, name = offer.register) => {
    callsOf(name).at(-1)!.reject(error);
    await o.flush();
  };
  /** The server saves the minor whom the form adds. */
  const savesMinor = async () => {
    const add = callsOf(ADD_MINOR).at(-1)!;
    const minor = savedMinor((add.args as { name: string }).name);
    add.resolve(minor);
    await o.flush();
    return minor;
  };
  const answerRegistered = async () => {
    o.subscription(offer.get)?.emit(registeredAnswer({ ...offer.answer, ...first }));
    await o.flush();
  };
  /** The server registers the person; the page's own answer comes with it. */
  const registered = async () => {
    await answerRegistered();
    callsOf(offer.register).at(-1)!.resolve({ registrationId: REGISTRATION_ID });
    await o.flush();
  };
  if (chosen !== null && radio(chosen)) await choose(chosen);
  return {
    ...o,
    replaced,
    answer,
    submitButton,
    confirmAge,
    radio,
    choose,
    nameMinor,
    savesMinor,
    press,
    callsOf,
    refuse,
    registered,
    answerRegistered,
  };
}

export type OpenedRegisterProgram = Awaited<ReturnType<typeof openRegisterProgram>>;
