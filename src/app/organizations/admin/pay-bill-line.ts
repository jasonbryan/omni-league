import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AlertText } from './alert-text';

/** What an org admin can do on the Payments page, after the text that names a platform bill or a Stripe account. Empty for a text with nothing to do there. */
@Component({
  selector: 'app-pay-bill-line',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `
    @if (step(); as step) {
      {{ step.verb }} it on the
      <a [routerLink]="step.href" class="underline underline-offset-4 hover:text-foreground"
        >Payments page</a
      >{{ step.end }}
    }
    @if (text().paymentsHref; as href) {
      <a
        [routerLink]="href"
        class="mt-1 flex w-fit items-center underline underline-offset-4 hover:text-foreground pointer-coarse:mt-0 pointer-coarse:min-h-11"
        >Go to Payments</a
      >
    }
  `,
})
export class PayBillLine {
  readonly text =
    input.required<Pick<AlertText, 'payBillHref' | 'setUpHref' | 'connectHref' | 'paymentsHref'>>();

  protected readonly step = computed(() => {
    const { payBillHref, setUpHref, connectHref } = this.text();
    if (payBillHref) return { href: payBillHref, verb: 'Pay', end: ' to continue.' };
    if (setUpHref) return { href: setUpHref, verb: 'Finish', end: '.' };
    if (connectHref) return { href: connectHref, verb: 'Connect', end: ' to continue.' };
    return null;
  });
}
