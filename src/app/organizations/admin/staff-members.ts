import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideClipboardList,
  lucideCrown,
  lucideListChecks,
  lucideShieldCheck,
  lucideUndo2,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ASSIGNMENT_CHANGE_MESSAGES,
  ROLE_CHANGE_MESSAGES,
  type RoleChangeRefusal,
} from '../../../../convex/lib/roleChange';
import { isOrganizationWide } from '../../../../convex/lib/permissions';
import type { Role } from '../../../../convex/lib/roles';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { MainFocusRecord } from '../../core/replaced-focus';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { COACHES_FRAGMENT } from './add-coach-landing';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { campPath } from './camp-path';
import { CAP_NOTE } from './note-classes';
import type { PlacesProgramType } from './program-nouns';
import { trainingPath } from './training-path';
import type {
  InviteCampChoice,
  InviteLeagueChoice,
  InviteTournamentChoice,
  InviteTrainingChoice,
} from './staff-assignment-picker';
import {
  assignedNameList,
  StaffOrganizerForm,
  type AssignedNames,
  type Assignments,
  type AssignmentsSaved,
  type OrganizerFormMode,
  type OrganizerSaved,
} from './staff-organizer-form';
import { initials } from '../initials';
import { ROLE_LABEL, ROLE_WITH_ARTICLE } from '../staff-roles';

export type MemberRow = FunctionReturnType<typeof api.memberships.listForOrganization>[number];

export function assignedNames(row: AssignedNames): string {
  return assignedNameList(row).join(', ');
}

const REFUSALS: readonly string[] = [
  'ownRole',
  'roleChanged',
  'assignmentsChanged',
  'assignmentGone',
] satisfies RoleChangeRefusal[];

const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });

interface RoleUndo {
  kind: 'role';
  membershipId: Id<'memberships'>;
  name: string;
  /** The role it puts back. */
  earlier: Role;
  made: Role;
  leagueIds: Id<'leagues'>[];
  seasonIds: Id<'seasons'>[];
  programIds: Id<'programs'>[];
}

interface AssignmentsUndo {
  kind: 'assignments';
  membershipId: Id<'memberships'>;
  name: string;
  previous: Assignments;
  saved: Assignments;
}

type UndoTarget = RoleUndo | AssignmentsUndo;

interface OpenForm {
  membershipId: Id<'memberships'>;
  mode: OrganizerFormMode;
  /** The member's when it opened. */
  role: Role;
}

/** Over the whole organization, so it is given at once, with nothing to choose. */
type WideRole = 'admin' | 'owner';

const WIDE_ROLES: readonly WideRole[] = ['admin', 'owner'];

const MAKE_WIDE: Record<WideRole, { label: string; icon: string }> = {
  admin: { label: 'Make admin', icon: 'lucideShieldCheck' },
  owner: { label: 'Make owner', icon: 'lucideCrown' },
};

interface RowActions {
  wideRoles: readonly WideRole[];
  form: OrganizerFormMode;
}

interface Saving {
  membershipId: Id<'memberships'>;
  role: WideRole;
}

interface OpenEntry {
  row: MemberRow;
  mode: OrganizerFormMode;
}

type Notice =
  | { kind: 'changed'; undo: RoleUndo; assignedNames: string[] }
  | { kind: 'assignmentsSaved'; undo: AssignmentsUndo }
  | { kind: 'undoOffline'; undo: UndoTarget }
  | { kind: 'undone'; name: string; earlier: Role; managesNothing: boolean }
  | { kind: 'assignmentsUndone'; name: string; names: string[] }
  | { kind: 'refused'; name: string; role: Role; reason: RoleChangeRefusal }
  | { kind: 'assignmentsRefused'; name: string; reason: RoleChangeRefusal; names: string[] }
  | { kind: 'failed'; name: string }
  | { kind: 'assignmentsFailed'; name: string }
  | { kind: 'offline'; name: string };

type UndoneNotice = Extract<Notice, { kind: 'undone' }>;

function refusalOf(failure: unknown, undoing: boolean): RoleChangeRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : null;
  if (typeof code !== 'string') return null;
  // The row's ids are the live ones, so an Undo with none left means every assignment is gone.
  if (undoing && code === 'leaguesEmpty') return 'assignmentGone';
  return REFUSALS.includes(code) ? (code as RoleChangeRefusal) : null;
}

/** A role change is reversible, so it acts at once and offers Undo rather than a confirmation; `fromRole` makes a late Undo refuse rather than overwrite someone else's change. */
@Component({
  selector: 'app-staff-members',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    FormPanel,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    NgIcon,
    NgTemplateOutlet,
    RouterLink,
    StaffOrganizerForm,
  ],
  providers: [
    provideIcons({
      lucideClipboardList,
      lucideCrown,
      lucideListChecks,
      lucideShieldCheck,
      lucideUndo2,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section aria-labelledby="members-heading" hlmCard size="bare" class="overflow-hidden">
      <div
        class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 md:px-5"
      >
        <h2 id="members-heading" class="font-semibold">Members</h2>
      </div>
      @if (notice(); as notice) {
        <div class="border-b border-border px-4 py-3 md:px-5">
          @switch (notice.kind) {
            @case ('changed') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="notice.undo.name + ' is now ' + roleArticle(notice.undo.made) + '.'"
                [description]="roleDescription(notice.undo.made, notice.assignedNames)"
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('assignmentsSaved') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="savedTitle(notice.undo.name)"
                [description]="runsText(notice.undo.saved.names)"
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('assignmentsUndone') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="notice.name + ' runs the same leagues, seasons, and programs as before.'"
                [description]="runsText(notice.names)"
              />
            }
            @case ('assignmentsRefused') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                [title]="assignmentsAlertTitle"
                [description]="assignmentsRefusalText(notice.reason, notice.name, notice.names)"
              />
            }
            @case ('assignmentsFailed') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                [title]="assignmentsAlertTitle"
                [description]="assignmentsFailedText(notice.name)"
              />
            }
            @case ('undone') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="undoneTitle(notice)"
                [description]="undoneDescription(notice)"
              />
            }
            @case ('refused') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="The role could not be changed."
                [description]="refusalText(notice.reason, notice.name, notice.role)"
              />
            }
            @case ('undoOffline') {
              <app-admin-offline-alert #noticeAlert [description]="undoOfflineText(notice.undo)">
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-offline-alert>
            }
            @case ('offline') {
              <app-admin-offline-alert #noticeAlert [description]="offlineText(notice.name)" />
            }
            @default {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="The role could not be changed."
                [description]="failedText(notice.name)"
              />
            }
          }
        </div>
      }
      @if (failed()) {
        <div class="px-4 py-4 md:px-5">
          <app-admin-alert
            kind="error"
            title="The staff could not be loaded."
            description="Check your connection and try again."
          />
        </div>
      } @else if (rows(); as rows) {
        <ul id="members-list" role="list" class="divide-y divide-border">
          @for (row of rows; track row.membershipId) {
            <li class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 py-3.5 md:px-5">
              <span
                aria-hidden="true"
                class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
                >{{ initialsOf(row.name) }}</span
              >
              <div class="min-w-0 flex-1 basis-[calc(100%-3rem)]">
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
                  @if (!onlyCoaches(row)) {
                    <span hlmBadge variant="secondary">{{ roleLabel(row.role) }}</span>
                  }
                  @if (assigned(row); as names) {
                    <span class="text-muted-foreground">&ngsp;for {{ names }}</span>
                  }
                </p>
                @if (row.coaches; as coached) {
                  <p
                    data-slot="member-coaches"
                    class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm"
                  >
                    <span hlmBadge variant="outline">Coach</span>
                    <span class="text-muted-foreground">&ngsp;·&ngsp;</span>
                    @for (program of coached; track program.type + program.slug) {
                      <a
                        [routerLink]="coachedPath(program)"
                        [fragment]="coachesFragment"
                        class="inline-flex items-center rounded-md font-medium underline underline-offset-4 wrap-anywhere pointer-coarse:min-h-11"
                        >{{ program.name }}</a>{{ $last ? '' : ',' }}
                    }
                  </p>
                }
              </div>
              @if (actionsOf(row); as actions) {
                <div class="flex w-full flex-wrap gap-3 ps-12">
                  @for (role of actions.wideRoles; track role) {
                    <button
                      type="button"
                      data-slot="button"
                      [class]="
                        promoteDimmed() && !isSaving(row, role)
                          ? outlineButton + ' opacity-50'
                          : outlineButton
                      "
                      [attr.aria-disabled]="promoteDimmed() ? 'true' : null"
                      (click)="giveWideRole(row, role, $event.currentTarget)"
                    >
                      @if (isSaving(row, role)) {
                        <hlm-spinner data-icon="inline-start" />Saving…
                      } @else {
                        <ng-icon
                          [name]="makeWide[role].icon"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />{{ makeWide[role].label }}<span class="sr-only"> for {{ row.name }}</span>
                      }
                    </button>
                  }
                  @if (actions.form === 'change') {
                    <button
                      type="button"
                      data-slot="button"
                      [class]="busy() ? wrapButton + ' opacity-50' : wrapButton"
                      [attr.aria-disabled]="busy() ? 'true' : null"
                      aria-haspopup="dialog"
                      (click)="openOrganizerForm(row, 'change', $event)"
                    >
                      <ng-icon
                        name="lucideListChecks"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Change leagues, seasons, and programs<span class="sr-only">
                        for {{ row.name }}</span
                      >
                    </button>
                  } @else {
                    <button
                      type="button"
                      data-slot="button"
                      [class]="busy() ? outlineButton + ' opacity-50' : outlineButton"
                      [attr.aria-disabled]="busy() ? 'true' : null"
                      aria-haspopup="dialog"
                      (click)="openOrganizerForm(row, 'make', $event)"
                    >
                      <ng-icon
                        name="lucideClipboardList"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Make manager<span class="sr-only"> for {{ row.name }}</span>
                    </button>
                  }
                </div>
              }
            </li>
          }
        </ul>
        @if (capNote(); as note) {
          <p [class]="capNoteClass">{{ note }}</p>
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
    <app-form-panel
      #organizerPanel
      panelId="member-access"
      [heading]="panelHeading()"
      [busy]="organizerSaving()"
      (closed)="panelClosed()"
    >
      <ng-template>
        @for (open of openEntries(); track open.row.membershipId) {
          <app-staff-organizer-form
            [member]="open.row"
            [mode]="open.mode"
            [organizationSlug]="organizationSlug()"
            [leagues]="leagues()"
            [tournaments]="tournaments()"
            [camps]="camps()"
            [training]="training()"
            [leaguesFailed]="leaguesFailed()"
            [tournamentsFailed]="tournamentsFailed()"
            [campsFailed]="campsFailed()"
            [trainingFailed]="trainingFailed()"
            (cancelled)="closePanel()"
            (saved)="organizerSaved($event)"
            (assignmentsSaved)="assignmentsSaved($event)"
          />
        }
      </ng-template>
    </app-form-panel>
    <!-- aria-disabled, not disabled, so Undo keeps focus while it works or while offline. -->
    <ng-template #undoAction>
      @if (undoTarget(); as target) {
        <div class="mt-2">
          <button
            type="button"
            data-slot="button"
            [class]="undoClass"
            [class.opacity-50]="(!online() || organizerSaving()) && !undoing()"
            [attr.aria-disabled]="undoing() || organizerSaving() || !online() ? 'true' : null"
            (click)="undo(target)"
          >
            @if (undoing()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" data-icon="inline-start" aria-hidden="true" />Undo<span
                class="sr-only"
              >
                {{ undoName(target) }}</span
              >
            }
          </button>
        </div>
      }
    </ng-template>
  `,
})
export class StaffMembers {
  readonly organizationName = input.required<string>();
  readonly rows = input.required<MemberRow[] | undefined>();
  readonly failed = input.required<boolean>();
  readonly capNote = input.required<string | null>();
  readonly organizationSlug = input.required<string>();
  /** Whether the viewer may choose who is an owner or an admin. */
  readonly mayManageAdmins = input.required<boolean>();
  readonly leagues = input<readonly InviteLeagueChoice[] | undefined>();
  readonly tournaments = input<readonly InviteTournamentChoice[] | undefined>();
  readonly camps = input<readonly InviteCampChoice[] | undefined>();
  readonly training = input<readonly InviteTrainingChoice[] | undefined>();
  readonly leaguesFailed = input(false);
  readonly tournamentsFailed = input(false);
  readonly campsFailed = input(false);
  readonly trainingFailed = input(false);

  private readonly injector = inject(Injector);
  private readonly focusRecord = inject(MainFocusRecord);
  private readonly promoteCall = injectMutation(api.memberships.setRole);
  private readonly undoCall = injectMutation(api.memberships.setRole);

  protected readonly online = injectOnline();
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly wrapButton = `${OUTLINE_BUTTON} h-auto! min-h-9 max-w-full whitespace-normal! py-1.5 text-start`;
  protected readonly undoClass = `${OUTLINE_BUTTON} pointer-coarse:min-h-11 pointer-coarse:px-4`;
  protected readonly capNoteClass = CAP_NOTE;
  protected readonly placeholders = [1, 2, 3];
  protected readonly makeWide = MAKE_WIDE;
  protected readonly initialsOf = initials;
  protected readonly assigned = assignedNames;
  protected readonly coachesFragment = COACHES_FRAGMENT;

  protected readonly notice = signal<Notice | null>(null);
  protected readonly saving = signal<Saving | null>(null);
  protected readonly openForm = linkedSignal<MemberRow[] | undefined, OpenForm | null>({
    source: this.rows,
    computation: (rows, previous) =>
      this.keepOpenForm(previous?.value ?? null, rows, previous?.source),
  });
  private readonly openEntry = computed<OpenEntry | null>(() => {
    const open = this.openForm();
    const row = this.rows()?.find((candidate) => candidate.membershipId === open?.membershipId);
    return open && row ? { row, mode: open.mode } : null;
  });
  /** Keeps the last entry until the panel has gone, so the panel never slides out empty. */
  private readonly shownEntry = linkedSignal<OpenEntry | null, OpenEntry | null>({
    source: this.openEntry,
    computation: (entry, previous) => entry ?? previous?.value ?? null,
  });
  protected readonly openEntries = computed(() => {
    const entry = this.shownEntry();
    return entry ? [entry] : [];
  });
  protected readonly panelHeading = signal('');
  protected readonly assignmentsAlertTitle =
    'The leagues, seasons, and programs could not be saved.';
  protected readonly undoing = computed(() => this.undoCall.pending());
  protected readonly organizerForm = viewChild(StaffOrganizerForm);
  private readonly panel = viewChild<FormPanel>('organizerPanel');
  protected readonly organizerSaving = computed(() => this.organizerForm()?.saving() ?? false);
  protected readonly busy = computed(
    () => this.saving() !== null || this.undoing() || this.organizerSaving(),
  );
  protected readonly promoteDimmed = computed(() => !this.online() || this.busy());
  protected readonly undoTarget = computed(() => {
    const notice = this.notice();
    return notice && 'undo' in notice ? notice.undo : null;
  });

  private pressed: EventTarget | null = null;
  private opener: HTMLElement | null = null;
  // The computation of `openForm` cannot set a signal, so it leaves the dropped member here for the effect.
  private dropped: Pick<MemberRow, 'name' | 'role'> | null = null;
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');
  private readonly noticeHost = viewChild<unknown, ElementRef<HTMLElement>>('noticeAlert', {
    read: ElementRef,
  });

  constructor() {
    effect(() => {
      const open = this.openForm();
      untracked(() => {
        if (open === null) this.panel()?.close();
        this.noticeDroppedForm();
      });
    });
  }

  /** `null` for a member whose role the viewer can't change. */
  protected actionsOf({ role, isYou }: MemberRow): RowActions | null {
    const isWide = isOrganizationWide(role);
    if (isYou || (isWide && !this.mayManageAdmins())) return null;
    return {
      wideRoles: this.mayManageAdmins() ? WIDE_ROLES.filter((wide) => wide !== role) : [],
      form: isWide ? 'make' : 'change',
    };
  }

  protected isSaving(row: MemberRow, role: WideRole): boolean {
    const saving = this.saving();
    return saving?.membershipId === row.membershipId && saving.role === role;
  }

  /** Someone on the staff for what they coach alone, who is a manager of nothing. */
  protected onlyCoaches(row: MemberRow): boolean {
    return !isOrganizationWide(row.role) && row.coaches !== undefined && assignedNames(row) === '';
  }

  protected coachedPath({ type, slug }: { type: PlacesProgramType; slug: string }): string {
    const path = type === 'camp' ? campPath : trainingPath;
    return path(this.organizationSlug(), slug);
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABEL[role];
  }

  protected refusalText(reason: RoleChangeRefusal, name: string, role: Role): string {
    return ROLE_CHANGE_MESSAGES[reason](name, this.roleArticle(role));
  }

  protected offlineText(name: string): string {
    return `${name}'s role is unchanged. Try again when you're connected.`;
  }

  protected undoOfflineText(undo: UndoTarget): string {
    if (undo.kind === 'assignments') {
      return ASSIGNMENT_CHANGE_MESSAGES.undoOffline(undo.name, AND.format(undo.saved.names));
    }
    return undo.made === 'assigned'
      ? `${undo.name} is still a manager. Try again when you're connected.`
      : this.offlineText(undo.name);
  }

  protected roleArticle(role: Role): string {
    return ROLE_WITH_ARTICLE[role];
  }

  protected roleDescription(role: Role, assignedNames: string[]): string {
    switch (role) {
      case 'owner':
        return `They can manage everything in ${this.organizationName()}, including Stripe, platform bills, owners, and admins.`;
      case 'admin':
        return `They can manage everything in ${this.organizationName()} but Stripe, platform bills, owners, and admins.`;
      case 'assigned':
        return `They run ${AND.format(assignedNames)}.`;
    }
  }

  protected undoneTitle({ name, earlier, managesNothing }: UndoneNotice): string {
    return `${name} is ${managesNothing ? 'a coach' : this.roleArticle(earlier)} again.`;
  }

  protected undoneDescription({ earlier, managesNothing }: UndoneNotice): string {
    if (managesNothing) return 'They see the same camps and training programs as before.';
    return earlier === 'assigned'
      ? 'They run the same leagues, seasons, and programs as before.'
      : this.roleDescription(earlier, []);
  }

  protected savedTitle(name: string): string {
    return `${name}'s leagues, seasons, and programs are saved.`;
  }

  protected runsText(names: string[]): string {
    return names.length === 0
      ? 'They manage nothing now, and still see what they coach.'
      : `They run ${AND.format(names)}.`;
  }

  protected undoName(target: UndoTarget): string {
    return target.kind === 'assignments'
      ? `changing ${target.name}'s leagues, seasons, and programs`
      : `making ${target.name} ${this.roleArticle(target.made)}`;
  }

  protected assignmentsRefusalText(
    reason: RoleChangeRefusal,
    name: string,
    names: string[],
  ): string {
    return reason === 'assignmentGone'
      ? ASSIGNMENT_CHANGE_MESSAGES.ranGone(name, AND.format(names))
      : ROLE_CHANGE_MESSAGES[reason](name);
  }

  protected assignmentsFailedText(name: string): string {
    return ASSIGNMENT_CHANGE_MESSAGES.failed(name);
  }

  protected openOrganizerForm(row: MemberRow, mode: OrganizerFormMode, press: Event): void {
    if (this.busy()) return;
    const opener = press.currentTarget as HTMLElement;
    this.opener = opener;
    this.panelHeading.set(
      mode === 'change'
        ? `Change ${row.name}'s leagues, seasons, and programs`
        : `Make ${row.name} a manager`,
    );
    this.openForm.set({ membershipId: row.membershipId, mode, role: row.role });
    this.panel()?.open(opener);
  }

  protected closePanel(onClosed?: () => void): void {
    this.panel()?.close({ onClosed });
  }

  protected panelClosed(): void {
    this.openForm.set(null);
    this.shownEntry.set(null);
    // The save, or someone else's, can take the pressed button away, and then the status is what is left.
    if (this.opener?.isConnected === false) {
      afterNextRender(() => this.noticeAlert()?.focus(), { injector: this.injector });
    }
  }

  protected assignmentsSaved({ member, previous, saved }: AssignmentsSaved): void {
    this.dropped = null;
    this.closePanel(() =>
      this.notice.set({
        kind: 'assignmentsSaved',
        undo: {
          kind: 'assignments',
          membershipId: member.membershipId,
          name: member.name,
          previous,
          saved,
        },
      }),
    );
  }

  protected organizerSaved({ member, assignedNames }: OrganizerSaved): void {
    // Set first, so the new role on the live row does not read as a change that dropped the form.
    this.openForm.set(null);
    // The live row can reach `rows` before this reply, and the save succeeded, so no role-changed notice follows it.
    this.dropped = null;
    this.closePanel(() =>
      this.notice.set({
        kind: 'changed',
        undo: {
          kind: 'role',
          membershipId: member.membershipId,
          name: member.name,
          earlier: member.role,
          made: 'assigned',
          leagueIds: [],
          seasonIds: [],
          programIds: [],
        },
        assignedNames,
      }),
    );
  }

  private keepOpenForm(
    open: OpenForm | null,
    rows: MemberRow[] | undefined,
    earlierRows: MemberRow[] | undefined,
  ): OpenForm | null {
    if (open === null) return null;
    const row = rows?.find((candidate) => candidate.membershipId === open.membershipId);
    if (row?.role === open.role && !row.isYou) return open;
    // With no rows the list shows its own error or loading state, which is the status.
    if (rows === undefined) return null;
    const name = (
      row ?? earlierRows?.find((candidate) => candidate.membershipId === open.membershipId)
    )?.name;
    if (name !== undefined) this.dropped = { name, role: open.role };
    return null;
  }

  private noticeDroppedForm(): void {
    const { dropped } = this;
    if (dropped === null) return;
    this.dropped = null;
    this.notice.set({ kind: 'refused', ...dropped, reason: 'roleChanged' });
  }

  protected failedText(name: string): string {
    return `${name}'s role is unchanged. Reload the page and try again.`;
  }

  protected async giveWideRole(
    row: MemberRow,
    role: WideRole,
    pressed: EventTarget | null,
  ): Promise<void> {
    if (this.busy()) return;
    this.pressed = pressed;
    this.notice.set(null);
    if (!this.online()) {
      this.show({ kind: 'offline', name: row.name });
      return;
    }
    this.saving.set({ membershipId: row.membershipId, role });
    try {
      await this.promoteCall.run({
        membershipId: row.membershipId,
        fromRole: row.role,
        role,
        leagueIds: [],
        programIds: [],
      });
      this.show({
        kind: 'changed',
        undo: {
          kind: 'role',
          membershipId: row.membershipId,
          name: row.name,
          earlier: row.role,
          made: role,
          leagueIds: row.leagueIds ?? [],
          seasonIds: (row.seasons ?? []).map(({ seasonId }) => seasonId),
          programIds: row.programIds ?? [],
        },
        assignedNames: [],
      });
    } catch (failure) {
      this.show(this.failureNotice(failure, row, false));
    } finally {
      this.saving.set(null);
    }
  }

  protected async undo(target: UndoTarget): Promise<void> {
    if (this.undoCall.pending() || this.organizerSaving()) return;
    if (!this.online()) {
      this.show({ kind: 'undoOffline', undo: target });
      return;
    }
    try {
      if (target.kind === 'assignments') {
        await this.undoCall.run({
          membershipId: target.membershipId,
          fromRole: 'assigned',
          role: 'assigned',
          leagueIds: target.previous.leagueIds,
          seasonIds: target.previous.seasonIds,
          programIds: target.previous.programIds,
          fromAssignments: {
            leagueIds: target.saved.leagueIds,
            seasonIds: target.saved.seasonIds,
            programIds: target.saved.programIds,
          },
        });
        this.show({ kind: 'assignmentsUndone', name: target.name, names: target.previous.names });
      } else {
        await this.undoCall.run({
          membershipId: target.membershipId,
          fromRole: target.made,
          role: target.earlier,
          leagueIds: target.leagueIds,
          seasonIds: target.seasonIds,
          programIds: target.programIds,
        });
        const { name, earlier, leagueIds, seasonIds, programIds } = target;
        const assignments = [...leagueIds, ...seasonIds, ...programIds];
        const managesNothing = earlier === 'assigned' && assignments.length === 0;
        this.show({ kind: 'undone', name, earlier, managesNothing });
      }
    } catch (failure) {
      this.show(
        failure instanceof ConvexOfflineError
          ? { kind: 'undoOffline', undo: target }
          : this.undoFailureNotice(failure, target),
      );
    }
  }

  private undoFailureNotice(failure: unknown, target: UndoTarget): Notice {
    if (target.kind === 'role') {
      return this.failureNotice(failure, { name: target.name, role: target.made }, true);
    }
    const reason = refusalOf(failure, true);
    return reason
      ? { kind: 'assignmentsRefused', name: target.name, reason, names: target.saved.names }
      : { kind: 'assignmentsFailed', name: target.name };
  }

  private failureNotice(
    failure: unknown,
    { name, role }: Pick<MemberRow, 'name' | 'role'>,
    undoing: boolean,
  ): Notice {
    if (failure instanceof ConvexOfflineError) return { kind: 'offline', name };
    const reason = refusalOf(failure, undoing);
    return reason ? { kind: 'refused', name, role, reason } : { kind: 'failed', name };
  }

  /** WebKit does not focus a clicked button, so `document.activeElement` cannot say what the user pressed last. */
  private show(notice: Notice): void {
    const host = this.noticeHost()?.nativeElement;
    const focusIsFree =
      this.focusRecord.lastIs(this.pressed) ||
      (host !== undefined && this.focusRecord.lastIsInside(host));
    this.notice.set(notice);
    if (focusIsFree)
      afterNextRender(() => this.noticeAlert()?.focus(), { injector: this.injector });
  }
}
