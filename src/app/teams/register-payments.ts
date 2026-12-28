import { computed, linkedSignal, type Signal, type WritableSignal } from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { formatUsd } from '../../../convex/lib/price';
import { api, injectQuery, skipToken } from '../core/data/convex';
import type { injectCheckoutAfterForm } from '../payments/checkout-after-form';
import { NOT_OPENED, REGISTER_NOT_OPENED } from '../payments/checkout-return';
import { teamPath } from './team-paths';

type SeasonAnswer = NonNullable<FunctionReturnType<typeof api.seasons.getForRegistration>>;
type Payments = SeasonAnswer['payments'] | undefined;
export type ShownCharge = NonNullable<SeasonAnswer['teamPayment']>;

export const waitlistPriceLine = (charge: ShownCharge): string =>
  priceOnceGiven('your team gets', 'the team price', charge);

export const ownWaitlistPriceLine = (charge: ShownCharge): string =>
  priceOnceGiven('you get', 'the price', charge);

function priceOnceGiven(
  whoGets: string,
  price: string,
  { amountCents, platformFeeCents }: ShownCharge,
): string {
  return platformFeeCents === undefined
    ? `If ${whoGets} a place, ${price} of ${formatUsd(amountCents)} is due.`
    : `If ${whoGets} a place, ${formatUsd(amountCents)} is due: ${price} and a ${formatUsd(platformFeeCents)} platform fee.`;
}

interface Registered {
  teamId: Id<'teams'>;
  rosterEntryId?: Id<'rosterEntries'>;
}

type Checkout = Parameters<ReturnType<typeof injectCheckoutAfterForm>>;

/** The Checkout of the team price, or of the captain's own player price; `null` with no entry to pay for. */
export function registerCheckout(
  { teamId, rosterEntryId }: Registered,
  price: 'team' | 'player',
): Checkout | null {
  if (price === 'team') {
    return [{ kind: 'team', teamId }, `${teamPath(teamId)}?payment=${NOT_OPENED}`];
  }
  if (rosterEntryId === undefined) return null;
  return [
    { kind: 'player', rosterEntryId },
    `${teamPath(teamId)}?playerPayment=${REGISTER_NOT_OPENED}&entry=${rosterEntryId}`,
  ];
}

export function injectRegisterPayments(payments: Signal<Payments>) {
  const available = computed(() => payments() === 'available');
  const configured = injectQuery(api.payments.configured, () => (available() ? {} : skipToken));
  return {
    available,
    configured,
    simulated: computed(() => configured.value()?.simulated === true),
    /** The form waits for the notice above its button, so the button never moves down for it. */
    noticePending: computed(
      () => available() && configured.value() === undefined && configured.error() === undefined,
    ),
  };
}

/** What a refused press shows, until the page is for another season or tournament, or its organization takes payments again. */
export function registerRefusal<Refusal extends string>(
  slugs: Signal<unknown>,
  payments: Signal<Payments>,
): WritableSignal<Refusal | 'paymentsUnavailable' | null> {
  return linkedSignal<
    { slugs: unknown; payments: Payments },
    Refusal | 'paymentsUnavailable' | null
  >({
    source: () => ({ slugs: slugs(), payments: payments() }),
    computation: (now, before) => {
      if (!before || before.source.slugs !== now.slugs) return null;
      const paymentsResumed =
        before.source.payments === 'unavailable' && now.payments !== 'unavailable';
      return before.value === 'paymentsUnavailable' && paymentsResumed ? null : before.value;
    },
  });
}
