import { TestBed } from '@angular/core/testing';
import { onTestFinished, vi } from 'vitest';
import type { Id } from '../../../../convex/_generated/dataModel';
import { Elsewhere, openAdmin } from '../../organizations/admin/testing/admin-harness';
import {
  CONFIGURED,
  PAYMENTS,
  type Payments,
} from '../../organizations/admin/testing/payments-harness';
import { LOAD_PAGE } from '../../shell/follow-link';
import { AccountPage } from '../account-page';
import type { HomeFreeAgent } from '../home-free-agent-payment';
import type { HomeCampRow, HomeTrainingRow } from '../home-program-cards';

export const CAMPS = 'campRegistrations:listMine';
const TRAININGS = 'trainingRegistrations:listMine';
export const START = 'payments:start';
export const CHECKOUT = 'https://checkout.example.test/cs_1';
export const PAYMENT_ID = 'payment_1' as Id<'payments'>;

type CampPayment = NonNullable<HomeCampRow['payment']>;

export const DUE = {
  registrationId: 'camp_reg_1' as Id<'campRegistrations'>,
  state: 'due',
  paymentId: null,
  priceCents: 15_000,
  amountCents: 15_000,
  availability: 'available',
} satisfies CampPayment;
export const FEE_SHOWN = { ...DUE, amountCents: 15_750, platformFeeCents: 750 };
export const PENDING = { ...DUE, state: 'pending', paymentId: PAYMENT_ID } satisfies CampPayment;
export const PROCESSING = { ...PENDING, state: 'processing' } satisfies CampPayment;
export const UNCONFIRMED = { ...PENDING, unconfirmed: true } satisfies CampPayment;
export const PAID = { ...PENDING, state: 'paid' } satisfies CampPayment;
export const PAID_OFFLINE = { ...DUE, state: 'paid', paidOffline: true } satisfies CampPayment;
export const FAILED = { ...DUE, state: 'failed' } satisfies CampPayment;

/** Sam R., the account holder's child, in Week 1 of a camp. */
export const CAMP_ROW: HomeCampRow = {
  rowId: 'camp_reg_1',
  status: 'registered',
  participant: { kind: 'minor', minorId: 'minor_sam' as never, minorName: 'Sam R.' },
  organizationName: 'Gulf Coast Sport & Social',
  organizationSlug: 'gulf-coast-sport-social',
  campName: 'Gulf Skills Camp',
  campSlug: 'gulf-skills-camp',
  sessionName: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  dailyStartTime: '09:00',
  dailyEndTime: '12:30',
  locations: ['Alpha Beach'],
};

/** The account holder, in a training series that has a price of its own. */
export const SERIES_ROW: HomeTrainingRow = {
  rowId: 'training_reg_1',
  kind: 'series',
  status: 'registered',
  participant: { kind: 'self' },
  organizationName: 'Gulf Coast Sport & Social',
  organizationSlug: 'gulf-coast-sport-social',
  trainingName: 'Tuesday Serving Clinic',
  trainingSlug: 'tuesday-serving-clinic',
  classDate: '2027-07-06',
  startTime: '18:00',
  endTime: '19:00',
  locations: ['Alpha Beach'],
  payment: {
    ...DUE,
    registrationId: 'training_reg_1' as Id<'trainingRegistrations'>,
    priceCents: 12_000,
    amountCents: 12_000,
  },
};

const seriesWith = (
  payment: Omit<NonNullable<HomeTrainingRow['payment']>, 'registrationId'>,
): HomeTrainingRow => ({
  ...SERIES_ROW,
  payment: { ...payment, registrationId: 'training_reg_1' as Id<'trainingRegistrations'> },
});
const CREDITED = { priceCents: 12_000, creditCents: 2_000, amountCents: 10_000 };

/** The series after one $20.00 class the account holder had paid for. */
export const CREDITED_DUE = seriesWith({ ...DUE, ...CREDITED });
export const CREDITED_PAID = seriesWith({ ...PAID, ...CREDITED });
/** The series after classes that cost as much as it does. */
export const COVERED = seriesWith({
  ...{ ...DUE, state: 'paid' },
  ...{ priceCents: 12_000, creditCents: 12_000, amountCents: 0 },
});

const FREE_AGENTS = 'freeAgents:listMine';

type FreeAgentPayment = NonNullable<HomeFreeAgent['payment']>;

export const FREE_AGENT_DUE = {
  state: 'due',
  paymentId: null,
  priceCents: 6_000,
  amountCents: 6_000,
  availability: 'available',
} satisfies FreeAgentPayment;

/** The account holder, waiting for a team in a season with a player price. */
export const freeAgentWith = (
  payment: Partial<FreeAgentPayment> = {},
  row: Partial<HomeFreeAgent> = {},
): HomeFreeAgent => ({
  freeAgentId: 'fa_1' as Id<'freeAgents'>,
  leagueName: 'Coed 7v7 Rec',
  seasonName: 'Summer 2027',
  organizationName: 'Gulf Coast Sport & Social',
  registrationDeadline: '2027-06-15',
  seasonStartDate: '2027-07-06',
  seasonEndDate: '2027-08-29',
  payment: { ...FREE_AGENT_DUE, ...payment },
  ...row,
});

export const campWith = (payment: CampPayment): HomeCampRow => ({ ...CAMP_ROW, payment });

interface HomeAnswers {
  freeAgents?: HomeFreeAgent[];
  camps?: HomeCampRow[];
  trainings?: HomeTrainingRow[];
  /** `null` leaves the question of simulated payments unanswered. */
  payments?: Partial<Payments> | null;
}

/** Home at `query`, answered. `opened` collects the addresses it leaves for. */
export async function openHomePayments(
  { freeAgents = [], camps = [campWith(DUE)], trainings = [], payments = {} }: HomeAnswers = {},
  query = '',
) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-06-01T18:00:00Z') });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const opened: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: LOAD_PAGE, useValue: (url: string) => opened.push(url) }],
  });
  const o = await openAdmin(
    [
      { path: 'app', component: AccountPage },
      { path: '**', component: Elsewhere },
    ],
    `/app${query}`,
  );
  o.convex.answerEvery('users:me', { name: 'Tasha Greene' });
  o.convex.answerEvery('teams:listMine', []);
  o.convex.answerEvery(FREE_AGENTS, freeAgents);
  o.convex.answerEvery('organizations:listMine', []);
  o.convex.answerEvery(CAMPS, camps);
  o.convex.answerEvery(TRAININGS, trainings);
  if (payments !== null) o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...payments });
  o.acceptToken();
  await o.flush();

  const cards = () => [
    ...o.page.querySelectorAll<HTMLElement>('section[aria-labelledby="programs-heading"] li'),
  ];
  const payButtons = () => [
    ...o.page.querySelectorAll<HTMLButtonElement>(
      'section[aria-labelledby="programs-heading"] button',
    ),
  ];
  const freeAgentCards = () => [
    ...o.page.querySelectorAll<HTMLElement>('section[aria-labelledby="free-agent-heading"] li'),
  ];
  const answerFreeAgents = async (rows: HomeFreeAgent[]) => {
    o.subscription(FREE_AGENTS)!.emit(rows);
    await o.flush();
  };
  const answerCamps = async (rows: HomeCampRow[]) => {
    o.subscription(CAMPS)!.emit(rows);
    await o.flush();
  };
  const pressPay = async (index = 0) => {
    payButtons()[index].focus();
    payButtons()[index].click();
    await o.flush();
  };
  return {
    ...o,
    opened,
    cards,
    freeAgentCards,
    payButtons,
    answerFreeAgents,
    answerCamps,
    pressPay,
  };
}
