import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import type { ConfirmAlertView } from './confirm-dialog';

/** Why a press failed, or that it was offline. */
@Component({
  selector: 'app-failure-alert',
  imports: [AdminAlert, AdminOfflineAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @let shown = alert();
    @if (shown.kind === 'offline') {
      <app-admin-offline-alert #box [description]="shown.description" />
    } @else {
      <app-admin-alert #box kind="error" [title]="shown.title" [description]="shown.description" />
    }
  `,
})
export class FailureAlert {
  readonly alert = input.required<ConfirmAlertView>();

  private readonly box = viewChild.required<AdminAlert | AdminOfflineAlert>('box');

  focus(): void {
    this.box().focus();
  }
}
