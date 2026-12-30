import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideUserMinus } from '@ng-icons/lucide';
import { mayInOrganization, staffActionFor } from '../../../../convex/lib/permissions';
import { api, injectMutation, injectOnline } from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { HlmCard } from '../../ui/card';
import { initials } from '../initials';
import { ROLE_WITH_ARTICLE } from '../staff-roles';
import { AdminAlert } from './admin-alert';
import { ConfirmDialog, type ConfirmAlertView } from './confirm-dialog';
import { FailureAlert } from './failure-alert';
import { CAP_NOTE } from './note-classes';
import { RowPanel } from './row-panel';
import { SavedNotice, type SavedChange } from './saved-notice';
import {
  failureAlert,
  hasNoAccess,
  offlineAlert,
  refusalText,
  staffRoleOf,
  staffSummary,
  storedAccess,
  storedRole,
  type MemberRow,
  type StaffChange,
  type StoredAccess,
} from './staff-access';
import type { StaffPrograms } from './staff-assignment-picker';
import { StaffGone } from './staff-gone';
import { StaffMemberForm } from './staff-member-form';
import { StaffRow } from './staff-row';
import { StaffRowsLoading } from './staff-rows-loading';

const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });

interface Notice {
  /** The row it shows in, or `null` for someone who has left the list. */
  membershipId: string | null;
  change: SavedChange;
}

/** The staff as a short list. Each person opens in one panel, which is where their access changes and ends. */
@Component({
  selector: 'app-staff-members',
  imports: [
    AdminAlert,
    ConfirmDialog,
    FailureAlert,
    FormPanel,
    HlmCard,
    SavedNotice,
    StaffGone,
    StaffMemberForm,
    StaffRow,
    StaffRowsLoading,
  ],
  providers: [provideIcons({ lucideUserMinus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section aria-labelledby="members-heading" hlmCard size="bare" class="overflow-hidden">
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <h2
          #heading
          id="members-heading"
          tabindex="-1"
          class="scroll-mt-4 font-semibold focus:outline-none"
        >
          Members
        </h2>
      </div>
      <app-saved-notice
        #listNotice
        class="wrap-anywhere"
        [change]="noticeIn(null)"
        spacing="px-4 py-3 md:px-5"
      />
      @if (panel.failure(); as failure) {
        <div class="px-4 py-3 md:px-5">
          <app-failure-alert #pageAlert [alert]="failure" />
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
            <li>
              <app-staff-row
                [rowId]="row.membershipId"
                [heading]="row.name"
                [isYou]="row.isYou"
                [detail]="row.email"
                [summary]="summaryOf(row)"
                [initials]="initialsOf(row.name)"
                (opened)="panel.open(row)"
              />
              <app-saved-notice
                class="wrap-anywhere"
                [change]="noticeIn(row.membershipId)"
                spacing="px-4 pb-3 md:px-5"
              />
            </li>
          }
        </ul>
        @if (capNote(); as note) {
          <p [class]="capNoteClass">{{ note }}</p>
        }
      } @else {
        <p role="status" class="sr-only">Loading the staff.</p>
        <app-staff-rows-loading />
      }
    </section>
    <app-form-panel
      #formPanel
      panelId="member-access"
      [heading]="panel.row()?.name ?? ''"
      [description]="panel.row()?.email"
      [busy]="panel.isWorking()"
      (closed)="panel.closed()"
    >
      <ng-template>
        @if (panel.row(); as member) {
          @if (panel.isGone()) {
            <app-staff-gone
              [heading]="member.name + ' is no longer on the staff.'"
              description="Someone else removed them, or they left."
              (dismissed)="formPanel.close()"
            />
          } @else if (isUndoingFor(member)) {
            <p role="status" class="px-4 py-4 text-sm md:px-5 md:py-5">Undoing the last change…</p>
          } @else {
            <app-staff-member-form
              [member]="member"
              [whyReadOnly]="whyReadOnly()"
              [mayManageAdmins]="mayManageAdmins()"
              [programs]="programs()"
              [organizationSlug]="organizationSlug()"
              [busy]="busy()"
              (changed)="save($event)"
              (removalAsked)="askToRemove(member)"
              (cancelled)="formPanel.close()"
            />
          }
        }
      </ng-template>
    </app-form-panel>
    <app-confirm-dialog
      icon="lucideUserMinus"
      [heading]="'Remove ' + (removing()?.name ?? '') + ' from the staff?'"
      cancelId="remove-member-cancel"
      confirmLabel="Remove from staff"
      pendingLabel="Removing…"
      variant="destructive"
      [buttonIcon]="false"
      [pending]="panel.isWorking()"
      [alert]="removeAlert()"
      (confirmed)="remove()"
      (closed)="removeClosed()"
    >
      <p>Their access ends at once. To bring them back, invite them again.</p>
      @if (keepsNameOn(); as programs) {
        <p class="mt-2 wrap-anywhere">
          Their name stays as a coach of {{ programs }}, where you can remove it.
        </p>
      }
    </app-confirm-dialog>
  `,
})
export class StaffMembers {
  readonly rows = input.required<MemberRow[] | undefined>();
  readonly failed = input.required<boolean>();
  readonly capNote = input.required<string | null>();
  readonly organizationSlug = input.required<string>();
  readonly viewerRole = input.required<string>();
  readonly programs = input.required<StaffPrograms>();

  private readonly setRole = injectMutation(api.memberships.setRole);
  private readonly removeCall = injectMutation(api.memberships.remove);
  private readonly online = injectOnline();

  protected readonly capNoteClass = CAP_NOTE;
  protected readonly initialsOf = initials;
  protected readonly summaryOf = staffSummary;
  protected readonly mayManageAdmins = computed(() =>
    mayInOrganization(this.viewerRole(), 'manageOwnersAndAdmins'),
  );

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly listNotice = viewChild.required<SavedNotice>('listNotice');
  private readonly pageAlert = viewChild<FailureAlert>('pageAlert');
  private readonly notices = viewChildren(SavedNotice);
  private readonly formPanel = viewChild.required(FormPanel);
  private readonly form = viewChild(StaffMemberForm);
  private readonly gone = viewChild(StaffGone);
  private readonly dialog = viewChild.required(ConfirmDialog);

  protected readonly panel = new RowPanel<MemberRow>({
    parameter: 'member',
    rows: this.rows,
    idOf: ({ membershipId }) => membershipId,
    panel: this.formPanel,
    focusWithoutRow: () => this.heading().nativeElement.focus(),
    focusFailure: () => this.pageAlert()?.focus(),
  });
  private readonly isUndoing = computed(() => this.notices().some((notice) => notice.undoing()));
  protected readonly busy = computed(() => this.panel.isWorking() || this.isUndoing());

  private readonly notice = signal<Notice | null>(null);

  /** The person as they were when the dialog opened, or when it last said that they had changed. */
  protected readonly removing = signal<MemberRow | null>(null);
  protected readonly removeAlert = signal<ConfirmAlertView | null>(null);
  protected readonly keepsNameOn = computed(() =>
    AND.format((this.removing()?.coaches ?? []).map(({ name }) => name)),
  );
  private onRemoveClosed: (() => void) | null = null;

  protected readonly whyReadOnly = computed(() => {
    const member = this.panel.row();
    if (!member) return null;
    if (!member.isYou) {
      const mayChange = mayInOrganization(this.viewerRole(), staffActionFor(member.role));
      return mayChange ? null : 'Only an owner can change this.';
    }
    const isOnlyOne = this.rows()?.filter(({ role }) => role === member.role).length === 1;
    const whoCan = !this.mayManageAdmins()
      ? 'Ask an owner to change it.'
      : isOnlyOne
        ? 'Make someone else an owner first.'
        : 'Another owner can change it.';
    return `You can't change your own role. ${whoCan}`;
  });

  constructor() {
    effect(() => {
      // Nothing is left to confirm once Back, or someone else, took the panel's buttons away.
      if (this.form() && this.whyReadOnly() === null) return;
      untracked(() => {
        if (this.dialog().isOpen()) this.dialog().close();
      });
    });
  }

  protected noticeIn(membershipId: string | null): SavedChange | null {
    const notice = this.notice();
    return notice?.membershipId === membershipId ? notice.change : null;
  }

  /** The form would open on what the Undo is about to replace. */
  protected isUndoingFor({ membershipId }: MemberRow): boolean {
    return this.isUndoing() && this.notice()?.membershipId === membershipId;
  }

  protected async save(change: StaffChange): Promise<void> {
    const { member } = change;
    this.panel.started(member);
    try {
      await this.sendRole(member, storedAccess(member), storedAs(change));
    } catch (failure) {
      return this.changeFailed(member, failure, {
        title: `${member.name}'s access could not be changed.`,
        next: 'Check what is chosen here and save again.',
      });
    }
    const { membershipId } = member;
    this.panel.finished(member, () =>
      this.notice.set({ membershipId, change: this.savedChange(change) }),
    );
  }

  protected askToRemove(member: MemberRow): void {
    this.removing.set(member);
    this.removeAlert.set(null);
    this.dialog().open();
  }

  protected async remove(): Promise<void> {
    const member = this.removing();
    if (!member || this.panel.isWorking()) return;
    const { membershipId, role: fromRole, name } = member;
    this.removeAlert.set(null);
    if (!this.online()) return this.sayInDialog(offlineAlert(name));
    this.panel.started(member);
    try {
      await this.removeCall.run({ membershipId, fromRole });
    } catch (failure) {
      return this.changeFailed(member, failure, {
        title: `${name} could not be removed.`,
        next: 'Check it, then remove them again.',
      });
    }
    const finish = () =>
      this.panel.finished(
        member,
        () =>
          this.notice.set({
            membershipId: null,
            change: { saved: `${name} is no longer on the staff.` },
          }),
        () => this.listNotice().focus(),
      );
    if (!this.dialog().isOpen()) return finish();
    this.onRemoveClosed = finish;
    this.dialog().close();
  }

  protected removeClosed(): void {
    const finish = this.onRemoveClosed;
    this.onRemoveClosed = null;
    if (finish) finish();
    else if (this.panel.isGone()) this.gone()?.focus();
    else this.form()?.focusRemove();
  }

  private changeFailed(
    member: MemberRow,
    failure: unknown,
    { title, next }: { title: string; next: string },
  ): void {
    const { name } = member;
    this.panel.failed(
      member,
      () => this.sayInPanel(failureAlert(failure, { name, title, next })),
      failureAlert(failure, { name, title, next: `Open ${name} again to see what they have now.` }),
    );
  }

  private sayInPanel(alert: ConfirmAlertView): boolean {
    if (this.dialog().isOpen()) {
      this.removing.set(this.panel.row());
      this.sayInDialog(alert);
      return true;
    }
    this.form()?.failed(alert);
    return this.form() !== undefined;
  }

  private sayInDialog(alert: ConfirmAlertView): void {
    this.removeAlert.set(alert);
    this.dialog().focusAlert();
  }

  private sendRole({ membershipId }: MemberRow, from: StoredAccess, to: StoredAccess) {
    const { role, leagueIds, programIds } = to;
    return this.setRole.run({
      ...{ membershipId, fromRole: from.role, role, leagueIds, programIds },
      fromAssignments: { leagueIds: from.leagueIds, programIds: from.programIds },
    });
  }

  private savedChange(change: StaffChange): SavedChange {
    const { member, role } = change;
    const { name } = member;
    const earlier = staffRoleOf(member);
    const before = storedAccess(member);
    const isSameRole = role === earlier;
    const saved = isSameRole
      ? `${name}'s leagues and programs are saved.`
      : `${name} is now ${ROLE_WITH_ARTICLE[role]}.`;
    // The server gives nobody a role with nothing to do in it.
    if (hasNoAccess(member)) return { saved };
    return {
      saved,
      undo: {
        restored: isSameRole
          ? `${name} runs the same leagues and programs as before.`
          : `${name} is ${ROLE_WITH_ARTICLE[earlier]} again.`,
        run: () => this.sendRole(member, storedAs(change), before),
        failureOf: (failure) => {
          const refusal = refusalText(failure, name);
          return refusal
            ? { message: `This can't be undone. ${refusal}`, final: true }
            : { message: 'This could not be undone. Try again.' };
        },
      },
    };
  }
}

const storedAs = ({ role, chosen }: StaffChange): StoredAccess => ({
  role: storedRole(role),
  ...chosen,
});
