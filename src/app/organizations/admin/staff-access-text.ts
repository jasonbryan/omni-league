import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { isOrganizationWide } from '../../../../convex/lib/permissions';
import { ROLE_LABEL } from '../staff-roles';
import { hasNoAccess, managedNames, staffSummary, type StaffAccess } from './staff-access';

/** What a member or an invite gives, for a panel that does not change it. The coaching is apart, with its links. */
@Component({
  selector: 'app-staff-access-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-5 text-sm empty:hidden' },
  template: `
    @if (roleText(); as role) {
      <div>
        <h3 class="font-medium">Role</h3>
        <p class="mt-1 text-muted-foreground">{{ role }}</p>
      </div>
    }
    @if (runs().length > 0) {
      <div>
        <h3 class="font-medium">Runs</h3>
        <ul role="list" class="mt-1 text-muted-foreground">
          @for (name of runs(); track $index) {
            <li class="wrap-anywhere">{{ name }}</li>
          }
        </ul>
      </div>
    }
  `,
})
export class StaffAccessText {
  readonly access = input.required<StaffAccess>();

  protected readonly runs = computed(() => managedNames(this.access()));
  /** A coach alone has the coaching to show, and no role to name. */
  protected readonly roleText = computed(() => {
    const access = this.access();
    if (hasNoAccess(access)) return staffSummary(access);
    const hasRole = isOrganizationWide(access.role) || this.runs().length > 0;
    return hasRole ? ROLE_LABEL[access.role] : null;
  });
}
