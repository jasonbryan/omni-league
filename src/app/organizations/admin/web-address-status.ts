import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck } from '@ng-icons/lucide';
import { FIELD_NOTE } from './field-note';

/**
 * A polite status that is in the page from the first render, so a screen reader announces its text when it appears. It sits at the end of the
 * label's line in a `relative` field, so the form below does not move when it arrives.
 */
@Component({
  selector: 'app-web-address-status',
  imports: [NgIcon],
  providers: [provideIcons({ lucideCircleCheck })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'status',
    id: 'slug-availability',
    'data-slot': 'field-status',
    class: `${FIELD_NOTE} absolute end-0 top-0 w-auto!`,
  },
  template: `
    @if (available()) {
      <ng-icon name="lucideCircleCheck" class="mt-0.5 shrink-0 text-base" aria-hidden="true" />
      <span>Available</span>
    }
  `,
})
export class WebAddressStatus {
  readonly available = input.required<boolean>();
}
