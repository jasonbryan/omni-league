import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import type { Id } from '../../../convex/_generated/dataModel';
import { api, injectQuery } from '../core/data/convex';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { CheckoutPanel, PAID_ANOTHER_WAY, type CheckoutCopy } from '../payments/checkout-panel';
import { injectCheckoutReturn } from '../payments/checkout-return';
import { PaymentCard } from '../payments/payment-card';

const COPY: CheckoutCopy = {
  price: 'Team price',
  loading: 'Loading the team payment.',
  cancelled: "Payment not finished. Your team is registered; pay when you're ready.",
  registeredNotOpened: "Checkout didn't open. Your team is registered. Press Pay to try again.",
  expiring: "This team's last checkout is still closing. Try again later.",
  paidAnotherWay: PAID_ANOTHER_WAY,
};

/** For the captain of a team in a season or tournament with a team price. */
@Component({
  selector: 'app-team-payment-section',
  imports: [CheckoutPanel, PaymentCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (loaded() !== null) {
      <app-payment-card
        name="team-payment"
        heading="Team payment"
        offlineText="The team payment shows when you're connected."
        [failed]="query.error() !== undefined"
        [offline]="offlineWithoutAnswer()"
        [simulated]="simulated() && loaded() !== undefined"
        [retryHref]="retryHref"
      >
        <app-checkout-panel
          [target]="target()"
          [payment]="loaded() ?? undefined"
          [copy]="copy"
          [organizationName]="organizationName()"
          [returnedWith]="returned.payment"
        />
      </app-payment-card>
    }
  `,
})
export class TeamPaymentSection {
  readonly teamId = input.required<Id<'teams'>>();
  readonly organizationName = input.required<string>();

  protected readonly query = injectQuery(api.payments.teamPayment, () => ({
    teamId: this.teamId(),
  }));
  private readonly configured = injectQuery(api.payments.configured, {});
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [
    this.query,
    this.configured,
  ]);
  protected readonly simulated = computed(() => this.configured.value()?.simulated === true);
  /** Waits until the notice above the payment is known, so the payment never moves down for it. */
  protected readonly loaded = computed(() => {
    const payment = this.query.value();
    const noticeKnown =
      this.configured.value() !== undefined || this.configured.error() !== undefined;
    return payment === null || noticeKnown ? payment : undefined;
  });
  /** Nothing below the section moves any more. */
  readonly settled = computed(
    () =>
      this.loaded() !== undefined ||
      this.query.error() !== undefined ||
      this.offlineWithoutAnswer(),
  );

  protected readonly target = computed(() => ({ kind: 'team' as const, teamId: this.teamId() }));
  protected readonly copy = COPY;
  protected readonly retryHref = inject(Router).url;
  protected readonly returned = injectCheckoutReturn(['payment'], () => !!this.loaded());
}
