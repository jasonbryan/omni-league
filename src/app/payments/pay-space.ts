import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo } from '@ng-icons/lucide';
import { formatUsd } from '../../../convex/lib/price';
import { HlmAlert, HlmAlertTitle } from '../ui/alert';

/**
 * Invisible, and as tall as the taller of Pay and the notice that takes its place, so nothing below moves when one replaces the other.
 * Its words are generated content, which keeps them out of the text of the page.
 */
@Component({
  selector: 'app-pay-space',
  imports: [HlmAlert, HlmAlertTitle, NgIcon],
  providers: [provideIcons({ lucideInfo })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'invisible grid items-start', 'aria-hidden': 'true' },
  template: `
    <div hlmAlert class="col-start-1 row-start-1 min-w-0">
      <ng-icon name="lucideInfo" />
      <div
        hlmAlertTitle
        class="before:content-[attr(data-text)]"
        [attr.data-text]="noPaymentsTitle()"
      ></div>
    </div>
    <div class="col-start-1 row-start-1 min-w-0">
      <div class="h-9 pointer-coarse:h-11"></div>
      @if (platformFeeCents(); as platformFeeCents) {
        <p
          class="mt-2 text-sm before:content-[attr(data-text)]"
          [attr.data-text]="'Includes a ' + usd(platformFeeCents) + ' platform fee.'"
        ></p>
      }
    </div>
  `,
})
export class PaySpace {
  readonly noPaymentsTitle = input.required<string>();
  readonly platformFeeCents = input.required<number | undefined>();

  protected readonly usd = formatUsd;
}
