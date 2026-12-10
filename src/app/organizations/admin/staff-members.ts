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
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideClipboardList, lucideShieldCheck, lucideUndo2 } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../../convex/_generated/dataModel';
import { ROLE_CHANGE_MESSAGES, type RoleChangeRefusal } from '../../../../convex/lib/roleChange';
import type { Role } from '../../../../convex/lib/roles';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { MainFocusRecord } from '../../core/replaced-focus';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { CAP_NOTE } from './note-classes';
import type {
  InviteCampChoice,
  InviteLeagueChoice,
  InviteTournamentChoice,
  InviteTrainingChoice,
} from './staff-assignment-picker';
import { StaffOrganizerForm, type OrganizerSaved } from './staff-organizer-form';
import { initials } from '../initials';

export type MemberRow = FunctionReturnType<typeof api.memberships.listForOrganization>[number];

export const ROLE_LABEL: Record<Role, string> = {
  orgAdmin: 'Org admin',
  leagueOrganizer: 'League organizer',
};

export function assignedNames(row: {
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

const REFUSALS: readonly string[] = [
  'ownRole',
  'roleChanged',
  'assignmentGone',
] satisfies RoleChangeRefusal[];

const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });

interface UndoTarget {
  membershipId: Id<'memberships'>;
  name: string;
  made: Role;
  leagueIds: Id<'leagues'>[];
  programIds: Id<'programs'>[];
}

type Notice =
  | { kind: 'changed'; undo: UndoTarget; assignedNames: string[] }
  | { kind: 'undoOffline'; undo: UndoTarget }
  | { kind: 'undone'; name: string; made: Role }
  | { kind: 'refused'; name: string; reason: RoleChangeRefusal }
  | { kind: 'failed'; name: string }
  | { kind: 'offline'; name: string };

function refusalOf(failure: unknown, undoing: boolean): RoleChangeRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : null;
  if (typeof code !== 'string') return null;
  // The row's ids are the live ones, so an Undo with none left means every assignment is gone.
  if (undoing && code === 'leaguesEmpty') return 'assignmentGone';
  return REFUSALS.includes(code) ? (code as RoleChangeRefusal) : null;
}

/** A role change is reversible, so it acts at once and offers Undo rather than a confirmation; `fromRole` makes a late Undo refuse rather than overwrite another admin's change. */
@Component({
  selector: 'app-staff-members',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    NgIcon,
    NgTemplateOutlet,
    StaffOrganizerForm,
  ],
  providers: [provideIcons({ lucideClipboardList, lucideShieldCheck, lucideUndo2 })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section aria-labelledby="members-heading" hlmCard size="bare" class="overflow-clip">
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
            @case ('undone') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="notice.name + ' is ' + roleArticle(earlier(notice.made)) + ' again.'"
                [description]="undoneDescription(notice.made)"
              />
            }
            @case ('refused') {
              <app-admin-alert
                #noticeAlert
                kind="error"
                title="The role could not be changed."
                [description]="refusalText(notice.reason, notice.name)"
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
            <li
              class="flex flex-wrap items-start gap-x-3 gap-y-3 px-4 md:px-5"
              [class]="openId() === row.membershipId ? 'pt-3.5 pb-4' : 'py-3.5'"
            >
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
              @if (row.role === 'leagueOrganizer' && !row.isYou) {
                <div class="w-full ps-12 sm:w-auto sm:ps-0">
                  <button
                    type="button"
                    data-slot="button"
                    [class]="
                      promoteDimmed() && savingId() !== row.membershipId
                        ? outlineButton + ' opacity-50'
                        : outlineButton
                    "
                    [attr.aria-disabled]="promoteDimmed() ? 'true' : null"
                    (click)="promote(row, $event.currentTarget)"
                  >
                    @if (savingId() === row.membershipId) {
                      <hlm-spinner data-icon="inline-start" />Saving…
                    } @else {
                      <ng-icon
                        name="lucideShieldCheck"
                        data-icon="inline-start"
                        aria-hidden="true"
                      />Make org admin<span class="sr-only"> for {{ row.name }}</span>
                    }
                  </button>
                </div>
              }
              @if (row.role === 'orgAdmin' && !row.isYou) {
                <div class="w-full ps-12 sm:w-auto sm:ps-0">
                  <button
                    type="button"
                    data-slot="button"
                    [class]="busy() ? outlineButton + ' opacity-50' : outlineButton"
                    [attr.aria-disabled]="busy() ? 'true' : null"
                    [attr.aria-expanded]="openId() === row.membershipId ? 'true' : 'false'"
                    [attr.aria-controls]="formId(row.membershipId)"
                    (click)="toggleForm(row.membershipId, $event.currentTarget)"
                  >
                    <ng-icon
                      name="lucideClipboardList"
                      data-icon="inline-start"
                      aria-hidden="true"
                    />Make league organizer<span class="sr-only"> for {{ row.name }}</span>
                  </button>
                </div>
                @if (openId() === row.membershipId) {
                  <app-staff-organizer-form
                    [id]="formId(row.membershipId)"
                    [member]="row"
                    [organizationSlug]="organizationSlug()"
                    [leagues]="leagues()"
                    [tournaments]="tournaments()"
                    [camps]="camps()"
                    [training]="training()"
                    [leaguesFailed]="leaguesFailed()"
                    [tournamentsFailed]="tournamentsFailed()"
                    [campsFailed]="campsFailed()"
                    [trainingFailed]="trainingFailed()"
                    (cancelled)="closeForm()"
                    (saved)="organizerSaved($event)"
                  />
                }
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
                making {{ target.name }} {{ roleArticle(target.made) }}</span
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
  protected readonly undoClass = `${OUTLINE_BUTTON} pointer-coarse:min-h-11 pointer-coarse:px-4`;
  protected readonly capNoteClass = CAP_NOTE;
  protected readonly placeholders = [1, 2, 3];
  protected readonly initialsOf = initials;
  protected readonly assigned = assignedNames;

  protected readonly notice = signal<Notice | null>(null);
  protected readonly savingId = signal<Id<'memberships'> | null>(null);
  protected readonly openId = linkedSignal<MemberRow[] | undefined, Id<'memberships'> | null>({
    source: this.rows,
    computation: (rows, previous) =>
      this.keepOpenId(previous?.value ?? null, rows, previous?.source),
  });
  protected readonly undoing = computed(() => this.undoCall.pending());
  private readonly organizerForm = viewChild(StaffOrganizerForm);
  private readonly organizerFormHost = viewChild<StaffOrganizerForm, ElementRef<HTMLElement>>(
    StaffOrganizerForm,
    { read: ElementRef },
  );
  protected readonly organizerSaving = computed(() => this.organizerForm()?.saving() ?? false);
  protected readonly busy = computed(
    () => this.savingId() !== null || this.undoing() || this.organizerSaving(),
  );
  protected readonly promoteDimmed = computed(() => !this.online() || this.busy());
  protected readonly undoTarget = computed(() => {
    const notice = this.notice();
    return notice && 'undo' in notice ? notice.undo : null;
  });

  private pressed: EventTarget | null = null;
  private openButton: HTMLElement | null = null;
  // The computation of `openId` cannot set a signal, so it leaves the dropped form here for the effect.
  private droppedForm: { name: string; button: HTMLElement | null } | null = null;
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');
  private readonly noticeHost = viewChild<unknown, ElementRef<HTMLElement>>('noticeAlert', {
    read: ElementRef,
  });

  constructor() {
    // Runs before the view drops the form, while `MainFocusRecord` can still see inside it.
    effect(() => {
      this.openId();
      untracked(() => this.noticeDroppedForm());
    });
  }

  protected roleLabel(role: Role): string {
    return ROLE_LABEL[role];
  }

  protected refusalText(reason: RoleChangeRefusal, name: string): string {
    return ROLE_CHANGE_MESSAGES[reason](name);
  }

  protected offlineText(name: string): string {
    return `${name}'s role is unchanged. Try again when you're connected.`;
  }

  protected undoOfflineText(undo: UndoTarget): string {
    return undo.made === 'leagueOrganizer'
      ? `${undo.name} is still a league organizer. Try again when you're connected.`
      : this.offlineText(undo.name);
  }

  protected roleArticle(role: Role): string {
    return role === 'orgAdmin' ? 'an org admin' : 'a league organizer';
  }

  protected earlier(made: Role): Role {
    return made === 'orgAdmin' ? 'leagueOrganizer' : 'orgAdmin';
  }

  protected roleDescription(role: Role, assignedNames: string[]): string {
    return role === 'orgAdmin'
      ? `They can manage everything in ${this.organizationName()}, including staff.`
      : `They run ${AND.format(assignedNames)}.`;
  }

  protected undoneDescription(made: Role): string {
    return made === 'orgAdmin'
      ? 'They run the same leagues and programs as before.'
      : this.roleDescription('orgAdmin', []);
  }

  protected formId(membershipId: Id<'memberships'>): string {
    return `organizer-form-${membershipId}`;
  }

  protected toggleForm(membershipId: Id<'memberships'>, button: EventTarget | null): void {
    if (this.busy()) return;
    if (this.openId() === membershipId) {
      this.closeForm();
      return;
    }
    this.openButton = button instanceof HTMLElement ? button : null;
    this.openId.set(membershipId);
  }

  protected closeForm(): void {
    const button = this.openButton;
    this.openId.set(null);
    afterNextRender(() => button?.focus(), { injector: this.injector });
  }

  protected organizerSaved({ member, assignedNames, replyOwnsFocus }: OrganizerSaved): void {
    this.openId.set(null);
    // The live row can reach `rows` before this reply, and the save succeeded, so no role-changed notice follows it.
    this.droppedForm = null;
    this.show(
      {
        kind: 'changed',
        undo: {
          membershipId: member.membershipId,
          name: member.name,
          made: 'leagueOrganizer',
          leagueIds: [],
          programIds: [],
        },
        assignedNames,
      },
      replyOwnsFocus,
    );
  }

  private keepOpenId(
    open: Id<'memberships'> | null,
    rows: MemberRow[] | undefined,
    earlierRows: MemberRow[] | undefined,
  ): Id<'memberships'> | null {
    if (open === null) return null;
    const row = rows?.find((candidate) => candidate.membershipId === open);
    if (row?.role === 'orgAdmin' && !row.isYou) return open;
    const button = this.openButton;
    this.openButton = null;
    // With no rows the list shows its own error or loading state, which is the status.
    if (rows === undefined) return null;
    const name = (row ?? earlierRows?.find((candidate) => candidate.membershipId === open))?.name;
    if (name !== undefined) this.droppedForm = { name, button };
    return null;
  }

  private noticeDroppedForm(): void {
    const dropped = this.droppedForm;
    if (dropped === null) return;
    this.droppedForm = null;
    const formHost = this.organizerFormHost()?.nativeElement;
    const ownsFocus =
      (formHost !== undefined && this.focusRecord.lastIsInside(formHost)) ||
      this.focusRecord.lastIs(dropped.button);
    this.show({ kind: 'refused', name: dropped.name, reason: 'roleChanged' }, ownsFocus);
  }

  protected failedText(name: string): string {
    return `${name}'s role is unchanged. Reload the page and try again.`;
  }

  protected async promote(row: MemberRow, pressed: EventTarget | null): Promise<void> {
    if (this.busy()) return;
    this.pressed = pressed;
    this.notice.set(null);
    if (!this.online()) {
      this.show({ kind: 'offline', name: row.name });
      return;
    }
    this.savingId.set(row.membershipId);
    try {
      await this.promoteCall.run({
        membershipId: row.membershipId,
        fromRole: 'leagueOrganizer',
        role: 'orgAdmin',
        leagueIds: [],
        programIds: [],
      });
      this.show({
        kind: 'changed',
        undo: {
          membershipId: row.membershipId,
          name: row.name,
          made: 'orgAdmin',
          leagueIds: row.leagueIds ?? [],
          programIds: row.programIds ?? [],
        },
        assignedNames: [],
      });
    } catch (failure) {
      this.show(this.failureNotice(failure, row.name, false));
    } finally {
      this.savingId.set(null);
    }
  }

  protected async undo(target: UndoTarget): Promise<void> {
    if (this.undoCall.pending() || this.organizerSaving()) return;
    if (!this.online()) {
      this.show({ kind: 'undoOffline', undo: target });
      return;
    }
    // The Undo changes this row's role itself, so the form closing with it is not another admin's change.
    if (this.openId() === target.membershipId) this.openId.set(null);
    try {
      await this.undoCall.run({
        membershipId: target.membershipId,
        fromRole: target.made,
        role: this.earlier(target.made),
        leagueIds: target.leagueIds,
        programIds: target.programIds,
      });
      this.show({ kind: 'undone', name: target.name, made: target.made });
    } catch (failure) {
      this.show(
        failure instanceof ConvexOfflineError
          ? { kind: 'undoOffline', undo: target }
          : this.failureNotice(failure, target.name, true),
      );
    }
  }

  private failureNotice(failure: unknown, name: string, undoing: boolean): Notice {
    if (failure instanceof ConvexOfflineError) return { kind: 'offline', name };
    const reason = refusalOf(failure, undoing);
    return reason ? { kind: 'refused', name, reason } : { kind: 'failed', name };
  }

  /** WebKit does not focus a clicked button, so `document.activeElement` cannot say what the user pressed last. */
  private show(notice: Notice, replyOwnsFocus = this.focusRecord.lastIs(this.pressed)): void {
    const host = this.noticeHost()?.nativeElement;
    const focusIsFree =
      replyOwnsFocus || (host !== undefined && this.focusRecord.lastIsInside(host));
    this.notice.set(notice);
    if (focusIsFree)
      afterNextRender(() => this.noticeAlert()?.focus(), { injector: this.injector });
  }
}
