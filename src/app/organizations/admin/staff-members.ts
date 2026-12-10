import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideShieldCheck, lucideUndo2 } from '@ng-icons/lucide';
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

interface UndoTarget {
  membershipId: Id<'memberships'>;
  name: string;
  leagueIds: Id<'leagues'>[];
  programIds: Id<'programs'>[];
}

type Notice =
  | { kind: 'promoted'; undo: UndoTarget }
  | { kind: 'undoOffline'; undo: UndoTarget }
  | { kind: 'undone'; name: string }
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
  ],
  providers: [provideIcons({ lucideShieldCheck, lucideUndo2 })],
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
            @case ('promoted') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="notice.undo.name + ' is now an org admin.'"
                [description]="
                  'They can manage everything in ' + organizationName() + ', including staff.'
                "
              >
                <ng-container [ngTemplateOutlet]="undoAction" />
              </app-admin-alert>
            }
            @case ('undone') {
              <app-admin-alert
                #noticeAlert
                kind="success"
                [title]="notice.name + ' is a league organizer again.'"
                description="They run the same leagues and programs as before."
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
              <app-admin-offline-alert #noticeAlert [description]="offlineText(notice.undo.name)">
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
            [class.opacity-50]="!online() && !undoing()"
            [attr.aria-disabled]="undoing() || !online() ? 'true' : null"
            (click)="undo(target)"
          >
            @if (undoing()) {
              <hlm-spinner data-icon="inline-start" />Undoing…
            } @else {
              <ng-icon name="lucideUndo2" data-icon="inline-start" aria-hidden="true" />Undo<span
                class="sr-only"
              >
                making {{ target.name }} an org admin</span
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
  protected readonly undoing = computed(() => this.undoCall.pending());
  protected readonly promoteDimmed = computed(
    () => !this.online() || this.savingId() !== null || this.undoing(),
  );
  protected readonly undoTarget = computed(() => {
    const notice = this.notice();
    return notice && 'undo' in notice ? notice.undo : null;
  });

  private pressed: EventTarget | null = null;
  private readonly noticeAlert = viewChild<AdminAlert | AdminOfflineAlert>('noticeAlert');
  private readonly noticeHost = viewChild<unknown, ElementRef<HTMLElement>>('noticeAlert', {
    read: ElementRef,
  });

  protected roleLabel(role: Role): string {
    return ROLE_LABEL[role];
  }

  protected refusalText(reason: RoleChangeRefusal, name: string): string {
    return ROLE_CHANGE_MESSAGES[reason](name);
  }

  protected offlineText(name: string): string {
    return `${name}'s role is unchanged. Try again when you're connected.`;
  }

  protected failedText(name: string): string {
    return `${name}'s role is unchanged. Reload the page and try again.`;
  }

  protected async promote(row: MemberRow, pressed: EventTarget | null): Promise<void> {
    if (this.promoteCall.pending() || this.undoCall.pending()) return;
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
        kind: 'promoted',
        undo: {
          membershipId: row.membershipId,
          name: row.name,
          leagueIds: row.leagueIds ?? [],
          programIds: row.programIds ?? [],
        },
      });
    } catch (failure) {
      this.show(this.failureNotice(failure, row.name, false));
    } finally {
      this.savingId.set(null);
    }
  }

  protected async undo(target: UndoTarget): Promise<void> {
    if (this.undoCall.pending()) return;
    if (!this.online()) {
      this.show({ kind: 'undoOffline', undo: target });
      return;
    }
    try {
      await this.undoCall.run({
        membershipId: target.membershipId,
        fromRole: 'orgAdmin',
        role: 'leagueOrganizer',
        leagueIds: target.leagueIds,
        programIds: target.programIds,
      });
      this.show({ kind: 'undone', name: target.name });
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
