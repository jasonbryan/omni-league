import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** What an org admin can do about a past-due platform bill, after the text that names it. */
@Component({
  selector: 'app-pay-bill-line',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    Pay it on the
    <a [routerLink]="href()" class="underline underline-offset-4 hover:text-foreground"
      >Payments page</a
    >
    to continue.
  `,
})
export class PayBillLine {
  readonly href = input.required<string>();
}
