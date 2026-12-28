import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** What an org admin can do on the Payments page, after the text that names a platform bill or a Stripe account. */
@Component({
  selector: 'app-pay-bill-line',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    {{ step() === 'pay' ? 'Pay' : 'Finish' }} it on the
    <a [routerLink]="href()" class="underline underline-offset-4 hover:text-foreground"
      >Payments page</a
    >{{ step() === 'pay' ? ' to continue.' : '.' }}
  `,
})
export class PayBillLine {
  readonly href = input.required<string>();
  readonly step = input<'pay' | 'setUp'>('pay');
}
