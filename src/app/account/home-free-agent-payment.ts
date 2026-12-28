import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import { formatUsd } from '../../../convex/lib/price';
import type { api } from '../core/data/convex';
import { CheckoutFocusTarget } from '../payments/checkout-focus-target';
import { CheckoutPanel, PAID_ANOTHER_WAY, type CheckoutCopy } from '../payments/checkout-panel';
import { returnedTo } from '../payments/checkout-return';

export type HomeFreeAgent = FunctionReturnType<typeof api.freeAgents.listMine>[number];

type ShownPayment = NonNullable<HomeFreeAgent['payment']>;

/** Whether the organization owes them a refund of an online payment while they have no team. */
export const owesRefund = (payment: HomeFreeAgent['payment']): boolean =>
  payment?.refundableCents !== undefined;

/** What the address held when Checkout, or the form before it, sent the free agent Home. */
export type FreeAgentReturn = Record<'freeAgentPayment' | 'freeAgent', string | null>;

const UNTIL_PAID = "An organizer can place you on a team once you've paid.";

const copyOf = ({ leagueName, seasonName }: HomeFreeAgent): CheckoutCopy & { payFor: string } => ({
  price: 'Player price',
  loading: 'Loading the payment.',
  cancelled: "Payment not finished. You're registered; pay when you're ready.",
  expiring: 'Your last checkout is still closing. Try again later.',
  registeredNotOpened: "Checkout didn't open. You're registered. Press Pay to try again.",
  untilPaid: UNTIL_PAID,
  paidAnotherWay: PAID_ANOTHER_WAY,
  payFor: `yourself, ${leagueName}: ${seasonName}`,
});

/** The player price of a waiting free agent, on their Home card. */
@Component({
  selector: 'app-home-free-agent-payment',
  imports: [CheckoutPanel],
  providers: [{ provide: CheckoutFocusTarget, useExisting: HomeFreeAgentPayment }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid border-t border-border pt-4' },
  template: `
    <div
      #group
      role="group"
      tabindex="-1"
      class="col-start-1 row-start-1 min-w-0 focus:outline-none"
      [attr.aria-label]="'Payment for ' + copy().payFor"
    >
      <app-checkout-panel
        [target]="{ kind: 'free_agent', freeAgentId: registration().freeAgentId }"
        [payment]="payment()"
        [copy]="copy()"
        [organizationName]="registration().organizationName"
        [returnedWith]="returnedWith()"
      />
    </div>
    @if (openedUnpaid(); as opened) {
      <!-- As tall as the panel with its button, so the card keeps its height once the button goes. -->
      <div class="invisible col-start-1 row-start-1 min-w-0" aria-hidden="true">
        <p class="font-medium">{{ copy().price }}</p>
        <p class="mt-1 text-sm">Payment due</p>
        <p class="mt-1 text-sm">{{ copy().untilPaid }}</p>
        <p class="mt-1 text-sm">{{ copy().paidAnotherWay }}</p>
        <div class="mt-4 h-9 pointer-coarse:h-11"></div>
        @if (opened.platformFeeCents; as platformFeeCents) {
          <p class="mt-2 text-sm">Includes a {{ usd(platformFeeCents) }} platform fee.</p>
        }
      </div>
    }
  `,
})
export class HomeFreeAgentPayment extends CheckoutFocusTarget {
  readonly registration = input.required<HomeFreeAgent>();
  readonly payment = input.required<ShownPayment>();
  readonly returned = input.required<FreeAgentReturn>();

  protected readonly usd = formatUsd;
  protected readonly copy = computed(() => copyOf(this.registration()));
  protected readonly returnedWith = computed(() => {
    const { freeAgentPayment, freeAgent } = this.returned();
    return returnedTo(freeAgentPayment, freeAgent, this.registration().freeAgentId);
  });
  /** The payment the card opened with, when that was unpaid. */
  protected readonly openedUnpaid = linkedSignal<ShownPayment, ShownPayment | null>({
    source: this.payment,
    computation: (payment, previous) =>
      previous ? previous.value : payment.state === 'paid' ? null : payment,
  });

  private readonly group = viewChild.required<ElementRef<HTMLElement>>('group');

  focusTarget(): HTMLElement {
    return this.group().nativeElement;
  }
}
