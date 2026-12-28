import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import type { api } from '../../../convex/_generated/api';
import { campSessionTimes } from '../../../convex/lib/campSessionInput';
import { dateAtUtcMinus12 } from '../../../convex/lib/registration';
import { trainingClassDate } from '../../../convex/lib/trainingPattern';
import { publicProgramPath } from '../organizations/public-program/public-program-path';
import type { Payment } from '../payments/checkout-panel';
import { seasonRange } from './season-range';

export type HomeCampRow = FunctionReturnType<typeof api.campRegistrations.listMine>[number];
export type HomeTrainingRow = FunctionReturnType<typeof api.trainingRegistrations.listMine>[number];

export interface RegistrationPayment {
  registrationId: string;
  target: FunctionArgs<typeof api.payments.start>;
  payment: Payment;
  /** What paid classes took off the price of a series. */
  creditCents?: number | undefined;
  organizationName: string;
  /** What is paid for, as Checkout names it. */
  subject: string;
  /** The child it is for; `null` for the account holder. */
  who: string | null;
}

export interface HomeProgramCard {
  key: string;
  title: string;
  path: string;
  detail: string;
  whenLabel: string;
  when: string;
  times: string | null;
  where: string | null;
  who: string;
  waitlist: string | null;
  /** `null` with no price, and while the person waits. */
  payment: RegistrationPayment | null;
  date: string;
}

const TRAINING_KINDS = {
  series: { detail: 'Series', whenLabel: 'Next class' },
  class: { detail: 'Single class', whenLabel: 'Class' },
} as const;

const whoOf = (participant: HomeCampRow['participant']) =>
  participant.kind === 'self' ? 'You' : participant.minorName;

const whereOf = (locations: readonly string[]) =>
  locations.length > 0 ? locations.join(', ') : null;

const waitlistOf = ({ status, position }: { status: string; position?: number | undefined }) =>
  status === 'waiting' && position !== undefined ? `Waitlist, position ${position}` : null;

type Paid = Pick<HomeCampRow, 'organizationName' | 'participant'>;

const paymentOf = (
  { organizationName, participant }: Paid,
  shown: Omit<RegistrationPayment, 'organizationName' | 'who'>,
): RegistrationPayment => ({
  ...shown,
  organizationName,
  who: participant.kind === 'self' ? null : participant.minorName,
});

function campPayment(row: HomeCampRow): RegistrationPayment | null {
  if (!row.payment) return null;
  const { registrationId, ...payment } = row.payment;
  return paymentOf(row, {
    registrationId,
    target: { kind: 'registration', campRegistrationId: registrationId },
    payment,
    subject: `${row.campName}: ${row.sessionName}`,
  });
}

function trainingPayment(row: HomeTrainingRow): RegistrationPayment | null {
  if (!row.payment) return null;
  const { registrationId, creditCents, ...payment } = row.payment;
  const place = row.kind === 'series' ? 'series' : `class on ${trainingClassDate(row.classDate)}`;
  return paymentOf(row, {
    registrationId,
    target: { kind: 'registration', trainingRegistrationId: registrationId },
    payment,
    creditCents,
    subject: `${row.trainingName}: ${place}`,
  });
}

function campCard(row: HomeCampRow): HomeProgramCard {
  return {
    key: `camp:${row.rowId}`,
    title: row.campName,
    path: publicProgramPath('camp', row.organizationSlug, row.campSlug),
    detail: `${row.organizationName} · ${row.sessionName}`,
    whenLabel: 'Dates',
    when: seasonRange(row.startDate, row.endDate),
    times: campSessionTimes(row.dailyStartTime, row.dailyEndTime),
    where: whereOf(row.locations),
    who: whoOf(row.participant),
    waitlist: waitlistOf(row),
    payment: campPayment(row),
    date: row.startDate,
  };
}

function trainingCard(row: HomeTrainingRow, next: UpcomingClass): HomeProgramCard {
  const { detail, whenLabel } = TRAINING_KINDS[row.kind];
  return {
    key: `training:${row.rowId}`,
    title: row.trainingName,
    path: publicProgramPath('training', row.organizationSlug, row.trainingSlug),
    detail: `${row.organizationName} · ${detail}`,
    whenLabel,
    when: seasonRange(next.date, next.date),
    times: campSessionTimes(next.startTime, next.endTime),
    where: whereOf(row.locations),
    who: whoOf(row.participant),
    waitlist: waitlistOf(row),
    payment: trainingPayment(row),
    date: next.date,
  };
}

interface UpcomingClass {
  date: string;
  startTime: string;
  endTime: string;
}

/** A series' next class from the day it is today, not the day the server answered, which a query does not move on as time passes. */
function nextClassOf(row: HomeTrainingRow, today: string): UpcomingClass | undefined {
  const classes = row.upcomingClasses ?? [
    { date: row.classDate, startTime: row.startTime, endTime: row.endTime },
  ];
  return classes.find(({ date }) => date >= today);
}

export function homeProgramCards(
  camps: readonly HomeCampRow[],
  trainings: readonly HomeTrainingRow[],
  now: number,
): HomeProgramCard[] {
  const today = dateAtUtcMinus12(now);
  return [
    ...camps.filter((row) => row.endDate >= today).map(campCard),
    ...trainings.flatMap((row) => {
      const next = nextClassOf(row, today);
      return next ? [trainingCard(row, next)] : [];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date));
}
