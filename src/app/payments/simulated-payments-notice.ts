import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AdminAlert } from '../organizations/admin/admin-alert';

/** For a screen that shows payments, while `payments.configured` returns `simulated`. */
@Component({
  selector: 'app-simulated-payments-notice',
  imports: [AdminAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <app-admin-alert
      kind="info"
      title="Simulated payments: no real Stripe account or money is used on this site."
    />
  `,
})
export class SimulatedPaymentsNotice {}
