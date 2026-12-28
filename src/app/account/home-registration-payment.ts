import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { CheckoutFocusTarget } from '../payments/checkout-focus-target';
import { CheckoutPanel, PAID_ANOTHER_WAY, type CheckoutCopy } from '../payments/checkout-panel';
import { CANCELLED, NOT_OPENED } from '../payments/checkout-return';
import { CLASSES_COVER_SERIES, classCreditText } from '../payments/class-credit-text';
import type { RegistrationPayment } from './home-program-cards';

/** What the address held when Checkout, or the form before it, sent the payer Home. */
export type RegistrationReturn = Record<'registrationPayment' | 'registration', string | null>;

const creditText = (creditCents: number, amountCents: number): string =>
  amountCents === 0 ? CLASSES_COVER_SERIES : `Less a ${classCreditText(creditCents)}.`;

function copyOf({ who, subject, creditCents, payment }: RegistrationPayment): CheckoutCopy {
  const isRegistered = who === null ? "You're registered" : `${who} is registered`;
  return {
    price: 'Price',
    ...(creditCents && { credit: creditText(creditCents, payment.amountCents) }),
    loading: 'Loading the payment.',
    cancelled: `Payment not finished. ${isRegistered}; pay when you're ready.`,
    expiring: 'Your last checkout is still closing. Try again later.',
    registeredNotOpened: `Checkout didn't open. ${isRegistered}. Press Pay to try again.`,
    paidAnotherWay: PAID_ANOTHER_WAY,
    payFor: `${who ?? 'yourself'}, ${subject}`,
  };
}

/** The price of one camp or training registration, on its Home card. */
@Component({
  selector: 'app-home-registration-payment',
  imports: [CheckoutPanel],
  providers: [{ provide: CheckoutFocusTarget, useExisting: HomeRegistrationPayment }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block border-t border-border pt-4' },
  template: `
    <div
      #group
      role="group"
      tabindex="-1"
      class="focus:outline-none"
      [attr.aria-label]="'Payment for ' + copy().payFor"
    >
      <app-checkout-panel
        [target]="registration().target"
        [payment]="registration().payment"
        [copy]="copy()"
        [organizationName]="registration().organizationName"
        [returnedWith]="returnedWith()"
      />
    </div>
  `,
})
export class HomeRegistrationPayment extends CheckoutFocusTarget {
  readonly registration = input.required<RegistrationPayment>();
  readonly returned = input.required<RegistrationReturn>();

  protected readonly copy = computed(() => copyOf(this.registration()));
  /** The address names the registration whose Checkout was left or did not open; a payment's id names its own. */
  protected readonly returnedWith = computed(() => {
    const { registrationPayment, registration } = this.returned();
    const needsName = registrationPayment === CANCELLED || registrationPayment === NOT_OPENED;
    return needsName && registration !== this.registration().registrationId
      ? null
      : registrationPayment;
  });

  private readonly group = viewChild.required<ElementRef<HTMLElement>>('group');

  focusTarget(): HTMLElement {
    return this.group().nativeElement;
  }
}
