import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { ConvexError } from 'convex/values';
import {
  lucideBan,
  lucideClock,
  lucideClockAlert,
  lucideMail,
  lucideUndo2,
  lucideUserPlus,
  lucideUsers,
} from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { INVITE_MESSAGES, INVITE_RESTORE_WINDOW_MS } from '../../../../convex/lib/inviteInput';
import type { Role } from '../../../../convex/lib/roles';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../../core/data/convex';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { MainFocusRecord } from '../../core/replaced-focus';
import { compareNames } from '../compare-names';
import { initials } from '../initials';
import { isPlainClick } from '../../shell/follow-link';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { AdminContext, bindAdminTitle } from './admin-context';
import { injectAdminTabOffline } from './admin-tab-offline';
import { NotSavedView } from '../../offline/not-saved-view';
import { adminPath } from './admin-path';
import { DESTRUCTIVE_BUTTON, OUTLINE_BUTTON } from './button-classes';
import { HlmBadge } from '../../ui/badge';
import { formatDay } from './format-day';
import { CAP_NOTE } from './note-classes';
import { injectSectionJump } from './section-jump';
import { StaffInvitePanel } from './staff-invite-panel';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';

const EMAIL_THEN_LINK_THEN_ALERT = ['#email', '#invite-link-heading', '[data-slot="alert"]'];

type RestoreRefusal =
  'windowPassed' | 'expired' | 'alreadyInvited' | 'alreadyMember' | 'leaguesGone' | 'notRevoked';

const RESTORE_REFUSALS: readonly string[] = [
  'windowPassed',
  'expired',
  'alreadyInvited',
  'alreadyMember',
  'leaguesGone',
  'notRevoked',
] satisfies RestoreRefusal[];

type Notice =
  | { kind: 'revoked'; inviteId: Id<'invites'>; email: string }
  | { kind: 'failed' }
  | { kind: 'revokeRefused'; email: string }
  | { kind: 'offline' }
  | { kind: 'restored'; email: string }
  | { kind: 'refused'; email: string; reason: RestoreRefusal }
  | { kind: 'restoreFailed' }
  | { kind: 'restoreOffline'; inviteId: Id<'invites'>; email: string };

function codeOf(failure: unknown): string | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : null;
  return typeof code === 'string' ? code : null;
}

function refusalOf(failure: unknown): RestoreRefusal | null {
  const code = codeOf(failure);
  return code !== null && RESTORE_REFUSALS.includes(code) ? (code as RestoreRefusal) : null;
}

const ROLE_LABEL: Record<Role, string> = {
  orgAdmin: 'Org admin',
  leagueOrganizer: 'League organizer',
};

/**
 * Revoke acts at once, with no confirmation: a status above the list says so and takes focus, because the button that had it is gone. The status carries Undo, which `invites.restore` allows
 * for 10 minutes after the revoke (the server enforces it, the page hides Undo when the time is up) and which makes the link already sent work again.
 * A failure that is not offline came from the server, so retrying the same press would fail the same way, and Undo goes.
 * Every query here is org-admin only; the area's parent has already shown the no-access view to anyone else, so none is asked for them.
 */
@Component({
  selector: 'app-admin-staff',
  imports: [
    NotSavedView,
    AdminAlert,
    AdminOfflineAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    NgIcon,
    NgTemplateOutlet,
    StaffInvitePanel,
  ],
  providers: [
    provideIcons({
      lucideBan,
      lucideClock,
      lucideClockAlert,
      lucideMail,
      lucideUndo2,
      lucideUserPlus,
      lucideUsers,
    }),
  ],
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
            Org admins manage everything here. League organizers run the leagues, tournaments,
            camps, and training programs you assign them.
          </p>
        </div>
        <!-- The fragment link is explicit: a bare #invite would resolve against <base href="/"> to the home page. -->
        <a
          [href]="invitePath()"
          data-slot="button"
          [class]="jumpClass"
          (click)="jumpToPanel($event)"
          ><ng-icon name="lucideUserPlus" data-icon="inline-start" aria-hidden="true" />Invite
          staff</a
        >
      </div>
      <div class="mt-6 grid items-start gap-4 md:gap-6 lg:grid-cols-3">
        <div class="flex flex-col gap-4 md:gap-6 lg:col-span-2">
          <section aria-labelledby="members-heading" hlmCard size="bare" class="overflow-hidden">
            <div
              class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
            >
              <h2 id="members-heading" class="font-semibold">Members</h2>
            </div>
            @if (membersFailed()) {
              <div class="px-4 py-4 md:px-5">
                <app-admin-alert
                  kind="error"
                  title="The staff could not be loaded."
                  description="Check your connection and try again."
                />
              </div>
            } @else if (memberRows(); as rows) {
              <ul id="members-list" role="list" class="divide-y divide-border">
                @for (row of rows; track row.membershipId) {
                  <li class="flex items-start gap-3 px-4 py-3.5 md:px-5">
                    <span
                      aria-hidden="true"
                      class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
                      >{{ initialsOf(row.name) }}</span
                    >
                    <div class="min-w-0 flex-1">
                      <h3 class="font-medium">
                        {{ row.name }}
                        @if (row.isYou) {
                          <span class="text-sm font-normal text-muted-foreground">(you)</span>
                        }
                      </h3>
                      <p class="mt-0.5 text-sm break-words text-muted-foreground">
                        {{ row.email }}
                      </p>
                      <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <span hlmBadge variant="secondary">{{ roleLabel(row.role) }}</span>
                        @if (assigned(row); as names) {
                          <span class="text-muted-foreground">&ngsp;for {{ names }}</span>
                        }
                      </p>
                    </div>
                  </li>
                }
              </ul>
              @if (membersCapNote(); as note) {
                <p [class]="capNote">{{ note }}</p>
              }
            } @else {
              <p role="status" class="sr-only">Loading the staff.</p>
              <div aria-hidden="true" class="divide-y divide-border">
                @for (placeholder of placeholders; track placeholder) {
                  <div class="flex gap-3 px-4 py-3.5 md:px-5">
                    <div hlmSkeleton class="size-9 shrink-0 rounded-full"></div>
                    <div class="flex-1">
                      <div hlmSkeleton class="h-4 w-40 max-w-full rounded-md"></div>
                      <div hlmSkeleton class="mt-2 h-3.5 w-56 max-w-full rounded-md"></div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>
          <section aria-labelledby="pending-heading" hlmCard size="bare" class="overflow-hidden">
            <div
              class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
            >
              <h2 id="pending-heading" class="font-semibold">Pending invites</h2>
            </div>
            @if (notice(); as notice) {
              <div class="border-b border-border px-4 py-3 md:px-5">
                @switch (notice.kind) {
                  @case ('revoked') {
                    <app-admin-alert
                      #noticeAlert
                      kind="success"
                      [title]="'Invite to ' + notice.email + ' revoked.'"
                      description="Its link no longer works. You can invite this address again."
                    >
                      <ng-container [ngTemplateOutlet]="undoAction" />
                    </app-admin-alert>
                  }
                  @case ('restored') {
                    <app-admin-alert
                      #noticeAlert
                      kind="success"
                      [title]="'Invite to ' + notice.email + ' restored.'"
                      description="Its link works again."
                    />
                  }
                  @case ('refused') {
                    <app-admin-alert
                      #noticeAlert
                      kind="error"
                      [title]="'Invite to ' + notice.email + ' could not be restored.'"
                      [description]="refusalText(notice.reason, notice.email)"
                    />
                  }
                  @case ('restoreFailed') {
                    <app-admin-alert
                      #noticeAlert
                      kind="error"
                      title="The invite could not be restored."
                      description="The invite stays revoked. Reload the page, then invite this address again."
                    />
                  }
                  @case ('restoreOffline') {
                    <app-admin-offline-alert
                      #noticeAlert
                      description="The invite is still revoked. Try again when you're connected."
                    >
                      <ng-container [ngTemplateOutlet]="undoAction" />
                    </app-admin-offline-alert>
                  }
                  @case ('offline') {
                    <app-admin-offline-alert
                      #noticeAlert
                      description="The invite is unchanged. Try again when you're connected."
                    />
                  }
                  @case ('revokeRefused') {
                    <app-admin-alert
                      #noticeAlert
                      kind="error"
                      [title]="'Invite to ' + notice.email + ' could not be revoked.'"
                      [description]="revokeNotPending"
                    />
                  }
                  @default {
                    <app-admin-alert
                      #noticeAlert
                      kind="error"
                      title="The invite could not be revoked."
                      description="The invite is unchanged. Reload the page and try again."
                    />
                  }
                }
              </div>
            }
            @if (pendingFailed()) {
              <div class="px-4 py-4 md:px-5">
                <app-admin-alert
                  kind="error"
                  title="The pending invites could not be loaded."
                  description="Check your connection and try again."
                />
              </div>
            } @else if (pendingRows(); as rows) {
              @if (rows.length > 0) {
                <ul id="pending-list" role="list" class="divide-y divide-border">
                  @for (row of rows; track row.inviteId) {
                    <li class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5">
                      <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
                        ><ng-icon name="lucideMail" class="text-lg" aria-hidden="true"
                      /></span>
                      <div class="min-w-0 flex-1">
                        <h3 class="font-medium break-words">{{ row.email }}</h3>
                        <p class="mt-0.5 text-sm text-muted-foreground">
                          {{ roleLabel(row.role) }}
                          @if (assigned(row); as names) {
                            for {{ names }}
                          }
                        </p>
                        @if (row.expired) {
                          <p
                            class="mt-1 flex items-center gap-1.5 text-sm font-medium text-destructive"
                          >
                            <ng-icon
                              name="lucideClockAlert"
                              class="shrink-0 text-base"
                              aria-hidden="true"
                            />Expired {{ day(row.expiresAt) }}
                          </p>
                          <p class="mt-0.5 text-sm text-muted-foreground">
                            Revoke it to invite this address again.
                          </p>
                        } @else {
                          <p class="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                            <ng-icon
                              name="lucideClock"
                              class="shrink-0 text-base"
                              aria-hidden="true"
                            />Expires {{ day(row.expiresAt) }}
                          </p>
                        }
                      </div>
                      <div class="w-full ps-12 sm:w-auto sm:ps-0">
                        <button
                          type="button"
                          data-slot="button"
                          [class]="
                            revokeDimmed() && revokingId() !== row.inviteId
                              ? destructiveButton + ' opacity-50'
                              : destructiveButton
                          "
                          [attr.aria-disabled]="revokeDimmed() ? 'true' : null"
                          (click)="revoke(row.inviteId, row.email, $event.currentTarget)"
                        >
                          @if (revokingId() === row.inviteId) {
                            <hlm-spinner data-icon="inline-start" />Revoking…
                          } @else {
                            <ng-icon
                              name="lucideBan"
                              data-icon="inline-start"
                              aria-hidden="true"
                            />Revoke<span class="sr-only"> the invite to {{ row.email }}</span>
                          }
                        </button>
                      </div>
                    </li>
                  }
                </ul>
                @if (pendingCapNote(); as note) {
                  <p [class]="capNote">{{ note }}</p>
                }
              } @else {
                <div class="flex flex-col items-center px-6 py-10 text-center">
                  <span
                    class="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                    ><ng-icon name="lucideMail" class="text-xl" aria-hidden="true"
                  /></span>
                  <p class="mt-4 font-medium">No pending invites</p>
                  <p class="mt-1 max-w-xs text-sm text-balance text-muted-foreground">
                    Invites you create wait here until they’re accepted or revoked.
                  </p>
                </div>
              }
            } @else {
              <p role="status" class="sr-only">Loading the pending invites.</p>
              <div aria-hidden="true" class="divide-y divide-border">
                @for (placeholder of placeholders; track placeholder) {
                  <div class="flex gap-3 px-4 py-3.5 md:px-5">
                    <div hlmSkeleton class="size-9 shrink-0 rounded-lg"></div>
                    <div class="flex-1">
                      <div hlmSkeleton class="h-4 w-48 max-w-full rounded-md"></div>
                      <div hlmSkeleton class="mt-2 h-3.5 w-64 max-w-full rounded-md"></div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>
        </div>
        <app-staff-invite-panel
          [organizationId]="organization.organizationId"
          [organizationName]="organization.name"
          [leagues]="leagueChoices()"
          [leaguesFailed]="leaguesFailed()"
          [tournaments]="tournamentChoices()"
          [tournamentsFailed]="tournamentsFailed()"
          [camps]="campChoices()"
          [campsFailed]="campsFailed()"
          [training]="trainingChoices()"
          [trainingFailed]="trainingFailed()"
        />
      </div>
    }
    <!-- Undo, inside the status that offers it. aria-disabled, not disabled, so it keeps focus while it works or while offline. -->
    <ng-template #undoAction>
      @if (undoTarget(); as target) {
        <div class="mt-2">
          <button
            #undoButton
            type="button"
            data-slot="button"
            [class]="undoClass"
            [class.opacity-50]="!online() && !restoring()"
            [attr.aria-disabled]="restoring() || !online() ? 'true' : null"
            (click)="restore(target.inviteId, target.email)"
          >
            @if (restoring()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" data-icon="inline-start" aria-hidden="true" />Undo<span
                class="sr-only"
              >
                revoking the invite to {{ target.email }}</span
              >
            }
          </button>
        </div>
      }
    </ng-template>
  `,
})
export class AdminStaff {
  private readonly context = inject(AdminContext);
  private readonly injector = inject(Injector);
  private readonly focusRecord = inject(MainFocusRecord);
  private readonly revokeCall = injectMutation(api.invites.revoke);
  private readonly restoreCall = injectMutation(api.invites.restore);

  protected readonly organization = this.context.organization;
  protected readonly online = injectOnline();
  protected readonly jumpClass = `${OUTLINE_BUTTON} lg:hidden`;
  protected readonly destructiveButton = DESTRUCTIVE_BUTTON;
  protected readonly undoClass = `${OUTLINE_BUTTON} pointer-coarse:min-h-11 pointer-coarse:px-4`;
  protected readonly restoring = computed(() => this.restoreCall.pending());
  protected readonly revokingId = signal<Id<'invites'> | null>(null);
  protected readonly revokeNotPending = INVITE_MESSAGES.revokeNotPending;
  protected readonly revokeDimmed = computed(
    () => !this.online() || this.revokingId() !== null || this.restoring(),
  );
  protected readonly capNote = CAP_NOTE;
  protected readonly placeholders = [1, 2, 3];
  protected readonly day = formatDay;
  protected readonly initialsOf = initials;

  private readonly memberList = injectQuery(api.memberships.listForOrganization, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly pendingList = injectQuery(api.invites.listPending, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly staffCount = injectQuery(api.memberships.staffCount, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly pendingCount = injectQuery(api.invites.pendingCount, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly leagueList = injectQuery(api.leagues.listForAdmin, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly tournamentList = injectQuery(api.tournaments.listForOrganization, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly campList = injectQuery(api.camps.listForOrganization, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  private readonly trainingList = injectQuery(api.trainings.listForOrganization, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  protected readonly memberRows = computed(() => this.memberList.value());
  protected readonly membersFailed = computed(() => this.memberList.error() !== undefined);
  protected readonly pendingFailed = computed(() => this.pendingList.error() !== undefined);
  protected readonly leaguesFailed = computed(() => this.leagueList.error() !== undefined);
  protected readonly tournamentsFailed = computed(() => this.tournamentList.error() !== undefined);
  protected readonly campsFailed = computed(() => this.campList.error() !== undefined);
  protected readonly trainingFailed = computed(() => this.trainingList.error() !== undefined);

  private readonly now = injectNowAtDeadlines(
    () => this.pendingList.value()?.map((row) => row.expiresAt) ?? [],
  );

  protected readonly pendingRows = computed(() => {
    const rows = this.pendingList.value();
    if (rows === undefined) return undefined;
    const now = this.now();
    return rows.map((row) => ({ ...row, expired: row.expiresAt <= now }));
  });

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

  protected readonly leagueChoices = computed(() =>
    this.leagueList.value()?.map(({ leagueId, name }) => ({ leagueId, name })),
  );

  protected readonly tournamentChoices = computed(() =>
    this.tournamentList
      .value()
      ?.map(({ programId, name }) => ({ programId, name }))
      .sort((x, y) => compareNames(x.name, y.name)),
  );

  protected readonly campChoices = computed(() =>
    this.campList
      .value()
      ?.map(({ programId, name }) => ({ programId, name }))
      .sort((x, y) => compareNames(x.name, y.name)),
  );

  protected readonly trainingChoices = computed(() =>
    this.trainingList
      .value()
      ?.map(({ programId, name }) => ({ programId, name }))
      .sort((x, y) => compareNames(x.name, y.name)),
  );

  protected readonly invitePath = computed(
    () => `${adminPath(this.context.slug(), 'staff')}#invite`,
  );

  protected readonly notice = signal<Notice | null>(null);

  private readonly undoWindowOpen = signal(false);
  private undoWindowTimer: ReturnType<typeof setTimeout> | undefined;
  private pressedRevoke: EventTarget | null = null;

  protected readonly undoTarget = computed(() => {
    const notice = this.notice();
    const offered = this.undoWindowOpen() || this.restoring();
    return offered && notice && 'inviteId' in notice ? notice : null;
  });

  private readonly panel = viewChild(StaffInvitePanel);
  private readonly sectionJump = injectSectionJump((section) => {
    for (const selector of EMAIL_THEN_LINK_THEN_ALERT) {
      const target = section.querySelector<HTMLElement>(selector);
      if (target) return target;
    }
    return null;
  });
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');
  private readonly noticeHost = viewChild<unknown, ElementRef<HTMLElement>>('noticeAlert', {
    read: ElementRef,
  });
  private readonly undoButton = viewChild<ElementRef<HTMLButtonElement>>('undoButton');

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
    inject(DestroyRef).onDestroy(() => clearTimeout(this.undoWindowTimer));
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABEL[role];
  }

  protected assigned(row: {
    leagueNames: string[];
    tournamentNames?: string[] | undefined;
    campNames?: string[] | undefined;
    trainingNames?: string[] | undefined;
  }): string {
    return [
      ...row.leagueNames,
      ...(row.tournamentNames ?? []),
      ...(row.campNames ?? []),
      ...(row.trainingNames ?? []),
    ].join(', ');
  }

  protected jumpToPanel(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    const section = this.panel()?.scrollTarget();
    if (!section) return;
    event.preventDefault();
    this.sectionJump.jump(section);
  }

  protected async revoke(
    inviteId: Id<'invites'>,
    email: string,
    pressed: EventTarget | null,
  ): Promise<void> {
    if (this.revokeCall.pending() || this.restoreCall.pending()) return;
    this.pressedRevoke = pressed;
    this.notice.set(null);
    if (!this.online()) {
      this.show({ kind: 'offline' });
      return;
    }
    this.revokingId.set(inviteId);
    try {
      await this.revokeCall.run({ inviteId });
      this.startUndoWindow();
      this.show({ kind: 'revoked', inviteId, email });
    } catch (failure) {
      if (failure instanceof ConvexOfflineError) this.show({ kind: 'offline' });
      else if (codeOf(failure) === 'notPending') this.show({ kind: 'revokeRefused', email });
      else this.show({ kind: 'failed' });
    } finally {
      this.revokingId.set(null);
    }
  }

  protected refusalText(reason: RestoreRefusal, email: string): string {
    switch (reason) {
      case 'windowPassed':
        return INVITE_MESSAGES.restoreWindowPassed;
      case 'expired':
        return INVITE_MESSAGES.restoreExpired;
      case 'alreadyInvited':
        return INVITE_MESSAGES.restoreAlreadyInvited(email);
      case 'alreadyMember':
        return INVITE_MESSAGES.alreadyMember(email);
      case 'leaguesGone':
        return INVITE_MESSAGES.restoreLeaguesGone;
      case 'notRevoked':
        return INVITE_MESSAGES.restoreNotRevoked;
    }
  }

  /** The reply takes focus only where `show` allows, so a user who has moved on keeps their place. */
  protected async restore(inviteId: Id<'invites'>, email: string): Promise<void> {
    if (this.restoreCall.pending()) return;
    if (!this.online()) {
      this.show(this.offlineRestoreNotice(inviteId, email));
      return;
    }
    try {
      await this.restoreCall.run({ inviteId });
      this.show({ kind: 'restored', email });
    } catch (failure) {
      const reason = refusalOf(failure);
      if (reason) this.show({ kind: 'refused', email, reason });
      else if (failure instanceof ConvexOfflineError) {
        this.show(this.offlineRestoreNotice(inviteId, email));
      } else this.show({ kind: 'restoreFailed' });
    }
  }

  /** The window can end while an Undo waits for the connection, and then there is nothing to try again. */
  private offlineRestoreNotice(inviteId: Id<'invites'>, email: string): Notice {
    return this.undoWindowOpen()
      ? { kind: 'restoreOffline', inviteId, email }
      : { kind: 'refused', email, reason: 'windowPassed' };
  }

  private startUndoWindow(): void {
    clearTimeout(this.undoWindowTimer);
    this.undoWindowOpen.set(true);
    this.undoWindowTimer = setTimeout(() => this.endUndoWindow(), INVITE_RESTORE_WINDOW_MS);
  }

  private endUndoWindow(): void {
    // The reply to an Undo already sent replaces the status and decides focus.
    if (this.restoring()) {
      this.undoWindowOpen.set(false);
      return;
    }
    const notice = this.notice();
    const replacing = notice?.kind === 'restoreOffline';
    const holdsFocus = replacing
      ? (this.noticeHost()?.nativeElement.matches(':focus-within') ?? false)
      : (this.undoButton()?.nativeElement.matches(':focus') ?? false);
    this.undoWindowOpen.set(false);
    if (replacing)
      this.notice.set({ kind: 'refused', email: notice.email, reason: 'windowPassed' });
    if (holdsFocus) this.focusNotice();
  }

  /** WebKit does not focus a clicked button, so `document.activeElement` cannot say what the user pressed last. */
  private show(notice: Notice): void {
    const host = this.noticeHost()?.nativeElement;
    const focusIsFree =
      this.focusRecord.lastIs(this.pressedRevoke) ||
      (host !== undefined && this.focusRecord.lastIsInside(host));
    this.notice.set(notice);
    if (focusIsFree) this.focusNotice();
  }

  private focusNotice(): void {
    afterNextRender(() => this.noticeAlert()?.focus(), { injector: this.injector });
  }
}
