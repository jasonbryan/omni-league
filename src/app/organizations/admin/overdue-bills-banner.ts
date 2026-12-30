import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert } from '@ng-icons/lucide';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { HlmAlert, HlmAlertDescription, HlmAlertTitle } from '../../ui/alert';
import type { AdminOrganization } from './admin-context';
import { PayLink } from './pay-link';
import { overdueBillsText, pausedUntilPaidText } from './platform-bill-text';

/** Drawn from the admin context, which answers before any page of the area, so nothing under it moves. */
@Component({
  selector: 'app-overdue-bills-banner',
  imports: [HlmAlert, HlmAlertDescription, HlmAlertTitle, NgIcon, PayLink],
  providers: [provideIcons({ lucideCircleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mb-6 block max-w-xl' },
  template: `
    <div hlmAlert variant="destructive" role="status">
      <ng-icon name="lucideCircleAlert" aria-hidden="true" />
      <p hlmAlertTitle id="overdue-bills-text">{{ text() }}</p>
      <p hlmAlertDescription>{{ pausedText() }}</p>
      @if (bills().hostedInvoiceUrl; as url) {
        <app-pay-link
          class="col-start-2 mt-2"
          [href]="url"
          describedBy="overdue-bills-text"
          [focusAfter]="heading()"
        />
      }
    </div>
  `,
})
export class OverdueBillsBanner {
  readonly bills = input.required<NonNullable<AdminOrganization['overdueBills']>>();
  readonly role = input.required<AdminOrganization['role']>();
  /** The page's heading, which takes focus from the link when the bill is paid. */
  readonly heading = input.required<HTMLElement>();

  protected readonly text = computed(() => overdueBillsText(this.bills()));
  protected readonly pausedText = computed(() =>
    pausedUntilPaidText(this.bills().count, mayInOrganization(this.role(), 'payPlatformBill')),
  );
}
