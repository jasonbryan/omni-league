import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { NotFoundView } from '../../not-found/not-found-view';
import { NotSavedView } from '../../offline/not-saved-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { Shell, ShellSidebar } from '../../shell';
import { AdminSidebar } from '../admin/admin-sidebar';
import { LeagueContext } from './league-context';
import { LeagueLanding } from './league-landing';
import { LeagueLoading } from './league-loading';
import { LeagueManagement } from './league-management';
import { leaguePath } from './league-path';
import { LeagueSidebar } from './league-sidebar';
import { ProgramNoAccess } from '../admin/program-no-access';
import { isArchived, provideProgramArchived } from '../admin/program-archived';

@Component({
  selector: 'app-league-page',
  imports: [
    ProgramNoAccess,
    AdminSidebar,
    LeagueLoading,
    LeagueManagement,
    LeagueSidebar,
    NotFoundView,
    NotSavedView,
    ServerErrorView,
    Shell,
    ShellSidebar,
  ],
  providers: [
    provideProgramArchived(() => {
      const context = inject(LeagueContext);
      return computed(() => isArchived(context.league()));
    }),
    LeagueContext,
    LeagueLanding,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-shell [sidebarPending]="context.state() === 'loading'">
      @switch (context.state()) {
        @case ('ready') {
          @if (context.league(); as league) {
            <ng-template appShellSidebar>
              @if (managesOrganization()) {
                <app-admin-sidebar
                  [organization]="{
                    organizationId: league.organizationId,
                    name: league.organization.name,
                    slug: league.organization.slug,
                  }"
                />
              } @else {
                <app-league-sidebar
                  [organization]="league.organization"
                  [here]="league"
                  hereKind="league"
                />
              }
            </ng-template>
          }
          <app-league-management />
        }
        @case ('loading') {
          @if (context.offlineWithoutAnswer()) {
            <app-not-saved-view body="signedIn" [retryHref]="path()" />
          } @else {
            <app-league-loading />
          }
        }
        @case ('forbidden') {
          <app-program-no-access programType="league" />
        }
        @case ('not-found') {
          <app-not-found-view />
        }
        @default {
          <app-server-error-view [retryHref]="path()" />
        }
      }
    </app-shell>
  `,
})
export class LeaguePage {
  protected readonly context = inject(LeagueContext);
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.context.league()?.role, 'manageOrganization'),
  );

  constructor() {
    // Providers are created on first use; the landing must listen from the arrival, not from when the league loads.
    inject(LeagueLanding);
  }

  protected readonly path = computed(() =>
    leaguePath(this.context.orgSlug(), this.context.leagueSlug()),
  );
}
