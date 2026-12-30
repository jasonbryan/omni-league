import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { NotSavedView } from '../../offline/not-saved-view';
import { LeagueSidebar } from '../league/league-sidebar';
import { Shell, ShellSidebar } from '../../shell';
import { AdminSidebar } from './admin-sidebar';
import { TournamentContext } from './tournament-context';
import { TournamentEditLanding } from './tournament-edit-landing';
import { TournamentManagement } from './tournament-management';
import { tournamentPath } from './tournament-path';
import { isArchived, provideProgramArchived } from './program-archived';

@Component({
  selector: 'app-tournament-page',
  imports: [AdminSidebar, LeagueSidebar, NotSavedView, Shell, ShellSidebar, TournamentManagement],
  providers: [
    provideProgramArchived(() => {
      const context = inject(TournamentContext);
      return computed(() => isArchived(context.tournament()));
    }),
    TournamentContext,
    TournamentEditLanding,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell [sidebarPending]="context.state() === 'loading'">
      @if (context.tournament(); as tournament) {
        <ng-template appShellSidebar>
          @if (managesOrganization()) {
            <app-admin-sidebar
              [organization]="{
                organizationId: tournament.organizationId,
                name: tournament.organization.name,
                slug: tournament.organization.slug,
              }"
            />
          } @else {
            <app-league-sidebar
              [organization]="tournament.organization"
              [here]="tournament"
              hereKind="tournament"
            />
          }
        </ng-template>
      }
      @if (context.offlineWithoutAnswer()) {
        <app-not-saved-view body="signedIn" [retryHref]="path()" />
      } @else {
        <app-tournament-management />
      }
    </app-shell>
  `,
})
export class TournamentPage {
  protected readonly context = inject(TournamentContext);
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.context.tournament()?.role, 'manageOrganization'),
  );

  protected readonly path = computed(() =>
    tournamentPath(this.context.orgSlug(), this.context.tournamentSlug()),
  );

  constructor() {
    // Providers are created on first use; the landing must listen from the arrival, not from when the management view renders.
    inject(TournamentEditLanding);
  }
}
