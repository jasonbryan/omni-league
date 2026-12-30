import {
  ChangeDetectionStrategy,
  Component,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { MainFocusRecord } from '../../core/replaced-focus';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON } from './button-classes';

/** In place of a panel whose person or invite someone else took away. */
@Component({
  selector: 'app-staff-gone',
  imports: [AdminAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block px-4 py-4 md:px-5 md:py-5' },
  template: `
    <app-admin-alert kind="error" [title]="heading()" [description]="description()" />
    <button type="button" data-slot="button" [class]="closeClass" (click)="dismissed.emit()">
      Close
    </button>
  `,
})
export class StaffGone {
  readonly heading = input.required<string>();
  readonly description = input.required<string>();
  readonly dismissed = output();

  protected readonly closeClass = `${OUTLINE_BUTTON} mt-4`;
  private readonly alert = viewChild.required(AdminAlert);

  constructor() {
    const record = inject(MainFocusRecord);
    afterNextRender(() => {
      if (record.focusFellWithRemovedElement()) this.focus();
    });
  }

  focus(): void {
    this.alert().focus();
  }
}
