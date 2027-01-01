import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-registered-text',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'wrap-anywhere' },
  template: `{{ line() }}
    @if (paymentDue()) {
      · <a routerLink="/app" class="rounded-md underline underline-offset-4">Payment due</a>
    }`,
})
export class RegisteredText {
  readonly line = input.required<string>();
  readonly paymentDue = input(false);
}
