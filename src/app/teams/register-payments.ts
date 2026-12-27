import { computed, linkedSignal, type Signal, type WritableSignal } from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import { formatUsd } from '../../../convex/lib/price';
import { api, injectQuery, skipToken } from '../core/data/convex';

type SeasonAnswer = NonNullable<FunctionReturnType<typeof api.seasons.getForRegistration>>;
type Payments = SeasonAnswer['payments'] | undefined;
export type ShownCharge = NonNullable<SeasonAnswer['teamPayment']>;

export function waitlistPriceLine({ amountCents, platformFeeCents }: ShownCharge): string {
  return platformFeeCents === undefined
    ? `If your team gets a place, the team price of ${formatUsd(amountCents)} is due.`
    : `If your team gets a place, ${formatUsd(amountCents)} is due: the team price and a ${formatUsd(platformFeeCents)} platform fee.`;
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
