import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { NotFoundView } from '../../not-found/not-found-view';
import { NotSavedView } from '../../offline/not-saved-view';
import { ServerErrorView } from '../../server-error/server-error-view';
import { Shell, ShellSidebar } from '../../shell';
import { AdminSidebar } from '../admin/admin-sidebar';
import { LeagueSidebar } from '../league/league-sidebar';
import { SeasonContext } from './season-context';
import { SeasonLoading } from './season-loading';
import { SeasonManagement } from './season-management';
import { SeasonScheduleLanding } from './season-schedule-landing';
import { seasonManagementPath } from './season-management-path';
import { ProgramNoAccess } from '../admin/program-no-access';

@Component({
  selector: 'app-season-page',
  imports: [
    ProgramNoAccess,
    AdminSidebar,
    LeagueSidebar,
    NotFoundView,
    NotSavedView,
    SeasonLoading,
    SeasonManagement,
    ServerErrorView,
    Shell,
    ShellSidebar,
  ],
  providers: [SeasonContext, SeasonScheduleLanding],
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
              } @else if (!league.viewerCanManage) {
                <app-league-sidebar
                  [organization]="league.organization"
                  [here]="{
                    name: context.season()!.name,
                    slug: context.seasonSlug(),
                    leagueName: league.name,
                    leagueSlug: league.slug,
                  }"
                  hereKind="season"
                />
              } @else {
                <app-league-sidebar
                  [organization]="league.organization"
                  [here]="league"
                  hereKind="league"
                  current="true"
                />
              }
            </ng-template>
          }
          <app-season-management />
        }
        @case ('loading') {
          @if (context.offlineWithoutAnswer()) {
            <app-not-saved-view body="signedIn" [retryHref]="path()" />
          } @else {
            <app-season-loading />
          }
        }
        @case ('forbidden') {
          <app-program-no-access programType="season" />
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
export class SeasonPage {
  protected readonly context = inject(SeasonContext);
  protected readonly managesOrganization = computed(() =>
    mayInOrganization(this.context.league()?.role, 'manageOrganization'),
  );

  constructor() {
    // Listens from the arrival, before the section to land on exists.
    inject(SeasonScheduleLanding);
  }

  protected readonly path = computed(() =>
    seasonManagementPath(
      this.context.orgSlug(),
      this.context.leagueSlug(),
      this.context.seasonSlug(),
    ),
  );
}
