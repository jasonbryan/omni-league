import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { OfflineLine } from '../offline/offline-line';
import { HlmAlert, HlmAlertTitle } from '../ui/alert';
import { OUTLINE_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { CheckoutFocusTarget } from './checkout-focus-target';
import { SimulatedPaymentsNotice } from './simulated-payments-notice';

/** The section around `CheckoutPanel`s, or what stands in for them when there is no answer. */
@Component({
  selector: 'app-payment-card',
  imports: [HlmAlert, HlmAlertTitle, HlmCard, NgIcon, OfflineLine, SimulatedPaymentsNotice],
  providers: [
    provideIcons({ lucideCircleAlert }),
    { provide: CheckoutFocusTarget, useExisting: PaymentCard },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      #section
      tabindex="-1"
      [attr.aria-labelledby]="name() + '-heading'"
      hlmCard
      size="bare"
      class="overflow-hidden focus:outline-none"
      [attr.data-testid]="name()"
    >
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <h2 [id]="name() + '-heading'" class="font-semibold">{{ heading() }}</h2>
      </div>
      <div class="flex flex-col gap-4 px-4 py-4 md:px-5">
        @if (failed()) {
          <div hlmAlert variant="destructive" role="alert">
            <ng-icon name="lucideCircleAlert" aria-hidden="true" />
            <p hlmAlertTitle>Payment details didn't load.</p>
          </div>
          <div>
            <a [href]="retryHref()" data-slot="button" [class]="outlineButton">Try again</a>
          </div>
        } @else if (offline()) {
          <app-offline-line [text]="offlineText()" />
        } @else {
          @if (simulated()) {
            <app-simulated-payments-notice />
          }
          <ng-content />
        }
      </div>
    </section>
  `,
})
export class PaymentCard extends CheckoutFocusTarget {
  /** Names the section's heading and test id. */
  readonly name = input.required<string>();
  readonly heading = input.required<string>();
  readonly offlineText = input.required<string>();
  readonly failed = input.required<boolean>();
  readonly offline = input.required<boolean>();
  readonly simulated = input.required<boolean>();
  readonly retryHref = input.required<string>();

  protected readonly outlineButton = OUTLINE_BUTTON;

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');

  focusTarget(): HTMLElement {
    return this.section().nativeElement;
  }
}
