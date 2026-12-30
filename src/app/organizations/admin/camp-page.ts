import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { mayInOrganization, mayInProgram } from '../../../../convex/lib/permissions';
import { NotSavedView } from '../../offline/not-saved-view';
import { LeagueSidebar } from '../league/league-sidebar';
import { Shell, ShellSidebar } from '../../shell';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { AdminSidebar } from './admin-sidebar';
import { CampAddSessionLanding } from './camp-add-session-landing';
import { CampContext } from './camp-context';
import { CampManagement } from './camp-management';
import { campPath } from './camp-path';
import { isArchived, provideProgramArchived } from './program-archived';

@Component({
  selector: 'app-camp-page',
  imports: [AdminSidebar, LeagueSidebar, NotSavedView, Shell, ShellSidebar, CampManagement],
  providers: [
    provideProgramArchived(() => {
      const context = inject(CampContext);
      return computed(() => isArchived(context.camp()));
    }),
    CampContext,
    CampAddSessionLanding,
    AddCoachLanding,
    CoachesLanding,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell [sidebarPending]="context.state() === 'loading'">
      @if (context.camp(); as camp) {
        <ng-template appShellSidebar>
          @if (managesOrganization()) {
            <app-admin-sidebar
              [organization]="{
                organizationId: camp.organizationId,
                name: camp.organization.name,
                slug: camp.organization.slug,
              }"
            />
          } @else {
            <app-league-sidebar
              [organization]="camp.organization"
              [here]="camp"
              hereKind="camp"
              [yourRole]="yourRole()"
            />
          }
        </ng-template>
      }
      @if (context.offlineWithoutAnswer()) {
        <app-not-saved-view body="signedIn" [retryHref]="path()" />
      } @else {
        <app-camp-management />
      }
    </app-shell>
  `,
})
export class CampPage {
  protected readonly context = inject(CampContext);
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.context.camp()?.role, 'manageOrganization'),
  );

  protected readonly yourRole = computed(() =>
    mayInProgram(this.context.camp()?.role, 'manage') ? 'Manager' : 'Coach',
  );

  protected readonly path = computed(() =>
    campPath(this.context.orgSlug(), this.context.campSlug()),
  );

  constructor() {
    // Providers are created on first use; the landings must listen from the arrival, not from when the management view renders.
    inject(CampAddSessionLanding);
    inject(AddCoachLanding);
    inject(CoachesLanding);
  }
}
