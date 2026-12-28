import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck, lucideTriangleAlert } from '@ng-icons/lucide';
import { HlmBadge } from '../ui/badge';

@Component({
  selector: 'app-confirmation-badge',
  imports: [HlmBadge, NgIcon],
  providers: [provideIcons({ lucideCircleCheck, lucideTriangleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `
    @if (confirmed()) {
      <span hlmBadge variant="secondary"
        ><ng-icon
          name="lucideCircleCheck"
          data-icon="inline-start"
          aria-hidden="true"
        />Confirmed</span
      >
    } @else {
      <span hlmBadge variant="outline-destructive"
        ><ng-icon name="lucideTriangleAlert" data-icon="inline-start" aria-hidden="true" />Not
        confirmed</span
      >
    }
  `,
})
export class ConfirmationBadge {
  readonly confirmed = input.required<boolean>();
}
