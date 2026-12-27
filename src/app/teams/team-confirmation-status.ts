import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { TeamConfirmation } from '../../../convex/lib/teamConfirmation';
import { ConfirmationBadge } from './confirmation-badge';
import { ROW_LINK } from './team-links';

/** One live region for both states, so a change announces itself. */
@Component({
  selector: 'app-team-confirmation-status',
  imports: [ConfirmationBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'status',
    'data-testid': 'team-confirmation',
    class: 'flex flex-wrap items-center gap-x-3 gap-y-1',
  },
  template: `
    <app-confirmation-badge [confirmed]="confirmation().confirmed" />
    @if (confirmation().reasons.length > 0) {
      <ul role="list" class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        @for (reason of confirmation().reasons; track reason.kind) {
          <li>
            @if (reason.kind === 'players') {
              <a [href]="inviteHref()" [class]="rowLink" (click)="invite.emit($event)">{{
                reason.text
              }}</a>
            } @else {
              {{ reason.text }}
            }
          </li>
        }
      </ul>
    }
  `,
})
export class TeamConfirmationStatus {
  readonly confirmation = input.required<TeamConfirmation>();
  readonly inviteHref = input.required<string>();
  readonly invite = output<MouseEvent>();
  protected readonly rowLink = ROW_LINK;
}
