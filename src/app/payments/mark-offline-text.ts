import { ConvexError } from 'convex/values';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { formatUsd } from '../../../convex/lib/price';
import type { RegistrationRef } from '../../../convex/lib/registrationRef';
import type { api } from '../core/data/convex';
import type { AlertText } from '../organizations/admin/alert-text';
import { overFeeLimitLine } from '../organizations/admin/billed-fee-limit-text';
import type { PaymentsViewer } from '../organizations/admin/payments-viewer';
import { billPastDueLine } from '../organizations/admin/platform-bill-text';

export type OfflineQuote = FunctionReturnType<typeof api.payments.offlineQuote>;
export type OfflineRefusal = NonNullable<OfflineQuote['refusal']>;

export type OfflineProgram = 'season' | 'tournament' | 'camp' | 'training';

/** What a registrant's price is for. */
export type RegisteredPlace = 'session' | 'series' | 'class';

/** `name` is the team's, the player's, the free agent's, or the registrant's. */
export type OfflineSubject =
  | { kind: 'team' | 'player' | 'free_agent'; name: string }
  | { kind: 'registration'; place: RegisteredPlace; name: string };

export type MarkOfflineTarget = OfflineSubject &
  (
    | { kind: 'team'; teamId: Id<'teams'> }
    | { kind: 'player'; rosterEntryId: Id<'rosterEntries'> }
    | { kind: 'free_agent'; freeAgentId: Id<'freeAgents'> }
    | { kind: 'registration'; registration: RegistrationRef }
  );

const REFUSAL_CODES: Record<OfflineRefusal['code'], true> = {
  not_rostered: true,
  not_waiting: true,
  not_priced: true,
  already_paid: true,
  payment_processing: true,
  payment_in_progress: true,
  billing_unavailable: true,
  platform_bill_past_due: true,
  billed_fee_cap: true,
};

/** `null` for any failure but a refusal: its message is server detail the page never shows. */
export function offlineRefusalOf(error: unknown): OfflineRefusal | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return null;
  const { code } = data as { code?: unknown };
  return typeof code === 'string' && Object.hasOwn(REFUSAL_CODES, code)
    ? (data as OfflineRefusal)
    : null;
}

export function offlineRefusalText(
  { code, teamPayment, unconfirmed, feeLimit }: OfflineRefusal,
  subject: OfflineSubject,
  viewer: Pick<PaymentsViewer, 'mayConnect' | 'mayPay'>,
  program: OfflineProgram,
): string {
  const { name } = subject;
  if (unconfirmed) {
    const payment = teamPayment === undefined ? `A payment for ${name}` : "The team's payment";
    return `${payment} can't be confirmed, because its Stripe account is disconnected. Contact support to settle it.`;
  }
  switch (code) {
    case 'not_rostered':
      return `${name} is no longer on the roster.`;
    case 'not_waiting':
      return `${name} is already on a team.`;
    case 'not_priced':
      return subject.kind === 'registration'
        ? `This ${subject.place} has no price.`
        : `This ${program} has no ${pricedThing(subject)} price.`;
    case 'already_paid':
      return `${name} has already paid.`;
    case 'payment_processing':
      return `A bank payment for ${name} is processing, so there's nothing to mark.`;
    case 'payment_in_progress':
      if (teamPayment === 'processing') {
        return "The team's bank payment is processing. Try again once it finishes, which can take a few days.";
      }
      return `${teamPayment === 'open' ? "The team's checkout" : `A checkout for ${name}`} is open. Try again once it closes, within an hour.`;
    case 'billing_unavailable': {
      const next = viewer.mayConnect ? '' : ' Ask an owner to finish it on the Payments page.';
      return `Your organization can't be billed until its Stripe account is set up.${next}`;
    }
    case 'platform_bill_past_due':
      return billPastDueLine(viewer);
    case 'billed_fee_cap':
      return overFeeLimitLine(feeLimit ?? null, viewer, 'The price can still be paid online.');
    default:
      // A page left open can meet a code that is newer than it.
      return "It can't be marked paid offline right now.";
  }
}

/** For someone the page's list no longer holds as it did when the dialog opened. */
export function changedText(subject: OfflineSubject): string {
  return `${changedThing(subject)} has changed. Check the list.`;
}

function changedThing({ kind }: OfflineSubject): string {
  switch (kind) {
    case 'team':
      return 'This team';
    case 'player':
      return "This player's place";
    case 'free_agent':
    case 'registration':
      return 'This registration';
  }
}

/** `priceCents` is `null` until the price is known. */
export function offlineConditionText(subject: OfflineSubject, priceCents: number | null): string {
  const payer = subject.kind === 'team' ? 'the team' : subject.name;
  return `Mark it only once ${payer} has paid the ${owedText(subject, priceCents)} outside Omni League.`;
}

function pricedThing(subject: OfflineSubject): 'team' | 'player' | RegisteredPlace {
  if (subject.kind === 'registration') return subject.place;
  return subject.kind === 'team' ? 'team' : 'player';
}

/** A series can cost less than its price, so its text names what is due. */
function owedText(subject: OfflineSubject, priceCents: number | null): string {
  const what = pricedThing(subject);
  if (what === 'series') {
    return `${priceCents === null ? 'amount' : formatUsd(priceCents)} due for the series`;
  }
  return `${priceCents === null ? '' : `${formatUsd(priceCents)} `}${what} price`;
}

export function offlineFeeText(feeCents: number): string {
  const fee =
    feeCents === 0
      ? 'No platform fee is due.'
      : `${formatUsd(feeCents)} is added to your organization's next platform bill.`;
  return `${fee} This can't be undone.`;
}

export function markedOfflineText(name: string, feeCents: number): AlertText {
  return {
    title: `${name} marked paid offline.`,
    description:
      feeCents === 0
        ? 'No platform fee was due.'
        : `${formatUsd(feeCents)} added to the next platform bill.`,
  };
}
