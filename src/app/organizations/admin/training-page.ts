import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { mayInOrganization, mayInProgram } from '../../../../convex/lib/permissions';
import { NotSavedView } from '../../offline/not-saved-view';
import { LeagueSidebar } from '../league/league-sidebar';
import { Shell, ShellSidebar } from '../../shell';
import { AddCoachLanding, CoachesLanding } from './add-coach-landing';
import { AdminSidebar } from './admin-sidebar';
import { TrainingScheduleLanding } from './training-schedule-landing';
import { TrainingContext } from './training-context';
import { TrainingManagement } from './training-management';
import { trainingPath } from './training-path';
import { isArchived, provideProgramArchived } from './program-archived';

@Component({
  selector: 'app-training-page',
  imports: [AdminSidebar, LeagueSidebar, NotSavedView, Shell, ShellSidebar, TrainingManagement],
  providers: [
    provideProgramArchived(() => {
      const context = inject(TrainingContext);
      return computed(() => isArchived(context.training()));
    }),
    TrainingContext,
    TrainingScheduleLanding,
    AddCoachLanding,
    CoachesLanding,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell [sidebarPending]="context.state() === 'loading'">
      @if (context.training(); as training) {
        <ng-template appShellSidebar>
          @if (managesOrganization()) {
            <app-admin-sidebar
              [organization]="{
                organizationId: training.organizationId,
                name: training.organization.name,
                slug: training.organization.slug,
              }"
            />
          } @else {
            <app-league-sidebar
              [organization]="training.organization"
              [here]="training"
              hereKind="training"
              [yourRole]="yourRole()"
            />
          }
        </ng-template>
      }
      @if (context.offlineWithoutAnswer()) {
        <app-not-saved-view body="signedIn" [retryHref]="path()" />
      } @else {
        <app-training-management />
      }
    </app-shell>
  `,
})
export class TrainingPage {
  protected readonly context = inject(TrainingContext);
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.context.training()?.role, 'manageOrganization'),
  );

  protected readonly yourRole = computed(() =>
    mayInProgram(this.context.training()?.role, 'manage') ? 'Manager' : 'Coach',
  );

  protected readonly path = computed(() =>
    trainingPath(this.context.orgSlug(), this.context.trainingSlug()),
  );

  constructor() {
    // Providers are created on first use; the landings must listen from the arrival, not from when the management view renders.
    inject(TrainingScheduleLanding);
    inject(AddCoachLanding);
    inject(CoachesLanding);
  }
}
