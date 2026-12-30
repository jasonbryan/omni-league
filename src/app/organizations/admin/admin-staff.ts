import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideUserPlus } from '@ng-icons/lucide';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { NotSavedView } from '../../offline/not-saved-view';
import { compareNames } from '../compare-names';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { PRIMARY_BUTTON } from './button-classes';
import { assignmentLoadFailure, type StaffPrograms } from './staff-assignment-picker';
import { StaffInvitePanel } from './staff-invite-panel';
import { StaffInvites } from './staff-invites';
import { StaffMembers } from './staff-members';

/** Every query here is for owners and admins only; the area's parent has already shown the no-access view to anyone else, so none is asked for them. */
@Component({
  selector: 'app-admin-staff',
  imports: [FormPanel, NgIcon, NotSavedView, StaffInvitePanel, StaffInvites, StaffMembers],
  providers: [provideIcons({ lucideUserPlus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'offline.hostClass()' },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="offline.retryHref()" />
    } @else if (organization(); as organization) {
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl">Staff</h1>
          <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
            Open a person to change what they can do, or to remove them.
          </p>
        </div>
        <button
          #inviteButton
          type="button"
          data-slot="button"
          aria-haspopup="dialog"
          [class]="primaryButton"
          (click)="invitePanel.open(inviteButton)"
        >
          <ng-icon name="lucideUserPlus" data-icon="inline-start" aria-hidden="true" />Invite staff
        </button>
      </div>
      <div class="mt-6 flex flex-col gap-4 md:gap-6">
        <app-staff-members
          [rows]="memberList.value()"
          [failed]="memberList.error() !== undefined"
          [capNote]="membersCapNote()"
          [organizationSlug]="organization.slug"
          [viewerRole]="organization.role"
          [programs]="programs()"
        />
        <app-staff-invites
          [rows]="pendingList.value()"
          [failed]="pendingList.error() !== undefined"
          [capNote]="pendingCapNote()"
          [organizationSlug]="organization.slug"
          [viewerRole]="organization.role"
        />
      </div>
      <app-form-panel
        #invitePanel
        panelId="invite"
        heading="Invite staff"
        [busy]="inviteForm()?.saving() ?? false"
      >
        <ng-template>
          <app-staff-invite-panel
            [organizationId]="organization.organizationId"
            [organizationSlug]="organization.slug"
            [mayManageAdmins]="mayManageAdmins()"
            [programs]="programs()"
            (done)="invitePanel.close()"
          />
        </ng-template>
      </app-form-panel>
    }
  `,
})
export class AdminStaff {
  private readonly context = inject(AdminContext);

  protected readonly organization = this.context.organization;
  protected readonly mayManageAdmins = computed(() =>
    mayInOrganization(this.organization()?.role, 'manageOwnersAndAdmins'),
  );
  protected readonly primaryButton = PRIMARY_BUTTON;

  private readonly ofOrganization = () => {
    const organization = this.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  };
  protected readonly memberList = injectQuery(
    api.memberships.listForOrganization,
    this.ofOrganization,
  );
  private readonly ofAllPrograms = () => {
    const organization = this.organization();
    return organization
      ? { organizationId: organization.organizationId, withArchived: true }
      : skipToken;
  };
  protected readonly pendingList = injectQuery(api.invites.listPending, this.ofOrganization);
  private readonly staffCount = injectQuery(api.memberships.staffCount, this.ofOrganization);
  private readonly pendingCount = injectQuery(api.invites.pendingCount, this.ofOrganization);
  private readonly leagueList = injectQuery(api.leagues.listForAdmin, this.ofAllPrograms);
  private readonly tournamentList = injectQuery(
    api.tournaments.listForOrganization,
    this.ofAllPrograms,
  );
  private readonly campList = injectQuery(api.camps.listForOrganization, this.ofAllPrograms);
  private readonly trainingList = injectQuery(
    api.trainings.listForOrganization,
    this.ofAllPrograms,
  );

  protected readonly membersCapNote = computed(() => {
    const shown = this.memberList.value()?.length ?? 0;
    const total = this.staffCount.value();
    // The list is the first 200 memberships by creation, sorted by name, so it cannot say "first" alone.
    return total !== undefined && shown > 0 && total > shown
      ? `Showing the ${shown} added first, of ${total} members.`
      : null;
  });

  protected readonly pendingCapNote = computed(() => {
    const shown = this.pendingList.value()?.length ?? 0;
    const total = this.pendingCount.value();
    return total !== undefined && shown > 0 && total > shown
      ? `Showing the first ${shown} of ${total} pending invites.`
      : null;
  });

  protected readonly programs = computed<StaffPrograms>(() => {
    const leagues = this.leagueList.value();
    const tournaments = this.tournamentList.value();
    const camps = this.campList.value();
    const training = this.trainingList.value();
    const failure = assignmentLoadFailure({
      leagues: this.leagueList.error() !== undefined,
      tournaments: this.tournamentList.error() !== undefined,
      camps: this.campList.error() !== undefined,
      training: this.trainingList.error() !== undefined,
    });
    if (!leagues || !tournaments || !camps || !training) return { lists: undefined, failure };
    const lists = {
      leagues,
      tournaments: [...tournaments].sort(byName),
      camps: [...camps].sort(byName),
      training: [...training].sort(byName),
    };
    return { lists, failure };
  });

  protected readonly inviteForm = viewChild(StaffInvitePanel);

  protected readonly offline = injectAdminTabOffline({
    section: 'staff',
    queries: () => [
      this.memberList,
      this.pendingList,
      this.staffCount,
      this.pendingCount,
      this.leagueList,
      this.tournamentList,
      this.campList,
      this.trainingList,
    ],
  });

  constructor() {
    bindAdminTitle('Staff', { offline: this.offline.shown });
  }
}

const byName = (x: { name: string }, y: { name: string }) => compareNames(x.name, y.name);
