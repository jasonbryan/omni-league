import type { Doc } from '../_generated/dataModel';
import type { StripeEventOutcome } from './stripeEvents';

export const OUTCOME_READ_CAP = 100;
const LISTED_EVENTS = 50;

export type DigestEvent = Pick<Doc<'stripeEvents'>, 'eventId' | 'type' | 'account' | 'receivedAt'>;

export type OwnerOutcome = Extract<StripeEventOutcome, 'owner_review' | 'rejected_mismatch'>;

export type OwnerEvents = Record<OwnerOutcome, readonly DigestEvent[]>;

const MEANINGS: Record<OwnerOutcome, string> = {
  owner_review:
    "Not applied. A fee was refunded from the platform's Stripe Dashboard, or someone paid on a checkout after the system had closed the payment, and the organization may need to refund them, or a refund or a dispute came for a payment that is not recorded as paid.",
  rejected_mismatch:
    'Not applied. The event was about a payment or a platform bill, but its account, currency, amount, or checkout did not match what the system had stored, for example a checkout the organization created itself, an event that came before the system stored the checkout, or a bill changed by hand in Stripe.',
};

function countLines(outcome: OwnerOutcome, events: readonly DigestEvent[]): string[] {
  const count =
    events.length >= OUTCOME_READ_CAP ? `${OUTCOME_READ_CAP} or more` : String(events.length);
  return [`${outcome}: ${count}`, MEANINGS[outcome], ''];
}

function eventLine({ receivedAt, type, eventId, account = 'platform' }: DigestEvent): string {
  const time = new Date(receivedAt).toISOString().slice(11, 16);
  return `${time} UTC, ${type}, ${eventId}, ${account}`;
}

export function stripeOwnerDigestContent(
  utcDate: string,
  { owner_review, rejected_mismatch }: OwnerEvents,
): { subject: string; text: string } {
  // An organization can cause any number of mismatches, so they come after what may be owed to a payer.
  const events = [...owner_review, ...rejected_mismatch];
  const lines = [
    `Stripe events of ${utcDate} (UTC) that the system did not apply, by outcome.`,
    '',
    ...countLines('owner_review', owner_review),
    ...countLines('rejected_mismatch', rejected_mismatch),
    ...events.slice(0, LISTED_EVENTS).map(eventLine),
    ...(events.length > LISTED_EVENTS ? ['More in the Convex dashboard, table stripeEvents'] : []),
  ];
  return { subject: `Stripe events to review: ${utcDate}`, text: `${lines.join('\n')}\n` };
}
