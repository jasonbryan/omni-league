import { ConvexError } from 'convex/values';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { formatUsd } from '../../../convex/lib/price';
import type { api } from '../core/data/convex';
import type { AlertText } from '../organizations/admin/alert-text';
import { billPastDueLine } from '../organizations/admin/platform-bill-text';

export type OfflineQuote = FunctionReturnType<typeof api.payments.offlineQuote>;
export type OfflineRefusal = NonNullable<OfflineQuote['refusal']>;

export type OfflineProgram = 'season' | 'tournament';

/** `name` is the team's, or the player's. */
export type MarkOfflineTarget =
  | { kind: 'team'; teamId: Id<'teams'>; name: string }
  | { kind: 'player'; rosterEntryId: Id<'rosterEntries'>; name: string };

const REFUSAL_CODES: Record<OfflineRefusal['code'], true> = {
  not_rostered: true,
  not_priced: true,
  already_paid: true,
  payment_processing: true,
  payment_in_progress: true,
  billing_unavailable: true,
  platform_bill_past_due: true,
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
  { code, teamPayment }: OfflineRefusal,
  { kind, name }: Pick<MarkOfflineTarget, 'kind' | 'name'>,
  viewerIsOrgAdmin: boolean,
  program: OfflineProgram,
): string {
  switch (code) {
    case 'not_rostered':
      return `${name} is no longer on the roster.`;
    case 'not_priced':
      return `This ${program} has no ${kind} price.`;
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
      const next = viewerIsOrgAdmin ? '' : ' Ask an org admin to finish it on the Payments page.';
      return `Your organization can't be billed until its Stripe account is set up.${next}`;
    }
    case 'platform_bill_past_due':
      return billPastDueLine(viewerIsOrgAdmin);
    default:
      // A page left open can meet a code that is newer than it.
      return "It can't be marked paid offline right now.";
  }
}

/** `priceCents` is `null` until the price is known. */
export function offlineConditionText(
  { kind, name }: Pick<MarkOfflineTarget, 'kind' | 'name'>,
  priceCents: number | null,
): string {
  const price = priceCents === null ? '' : `${formatUsd(priceCents)} `;
  const payer = kind === 'team' ? 'the team' : name;
  return `Mark it only once ${payer} has paid the ${price}${kind} price outside Omni League.`;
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
