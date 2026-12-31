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
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMail } from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { INVITE_MESSAGES, INVITE_RESTORE_WINDOW_MS } from '../../../../convex/lib/inviteInput';
import { mayInOrganization, staffActionFor } from '../../../../convex/lib/permissions';
import { api, ConvexOfflineError, injectMutation, injectOnline } from '../../core/data/convex';
import { FormPanel } from '../../core/forms/form-panel';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { HlmCard } from '../../ui/card';
import { HlmSpinner } from '../../ui/spinner';
import { AdminAlert } from './admin-alert';
import { AskFirst } from './ask-first';
import { DESTRUCTIVE_BUTTON } from './button-classes';
import type { ConfirmAlertView } from './confirm-dialog';
import { FailureAlert } from './failure-alert';
import { formatDay, formatShortDay } from './format-day';
import { CAP_NOTE } from './note-classes';
import { RowPanel } from './row-panel';
import { SavedNotice, type SavedChange } from './saved-notice';
import { codeOf, staffSummary } from './staff-access';
import { StaffAccessText } from './staff-access-text';
import { StaffCoaching } from './staff-coaching';
import { StaffGone } from './staff-gone';
import { StaffRow } from './staff-row';
import { StaffRowsLoading } from './staff-rows-loading';

type PendingInvite = FunctionReturnType<typeof api.invites.listPending>[number];

const RESTORE_REFUSALS: Readonly<Record<string, (email: string) => string>> = {
  windowPassed: () => INVITE_MESSAGES.restoreWindowPassed,
  expired: () => INVITE_MESSAGES.restoreExpired,
  alreadyInvited: INVITE_MESSAGES.restoreAlreadyInvited,
  alreadyMember: INVITE_MESSAGES.alreadyMember,
  leaguesGone: () => INVITE_MESSAGES.restoreLeaguesGone,
  notRevoked: () => INVITE_MESSAGES.restoreNotRevoked,
};

function revokeAlert(failure: unknown, email: string): ConfirmAlertView {
  if (failure instanceof ConvexOfflineError) {
    return {
      kind: 'offline',
      description: "The invite is unchanged. Try again when you're connected.",
    };
  }
  return {
    kind: 'failed',
    title: `The invite to ${email} could not be revoked.`,
    description:
      codeOf(failure) === 'notPending'
        ? INVITE_MESSAGES.revokeNotPending
        : 'The invite is unchanged. Reload the page and try again.',
  };
}

/** The pending invites as a short list. Each opens in a panel with what it gives, which is where it is revoked. */
@Component({
  selector: 'app-staff-invites',
  imports: [
    AdminAlert,
    AskFirst,
    FailureAlert,
    FormPanel,
    HlmCard,
    HlmSpinner,
    NgIcon,
    SavedNotice,
    StaffAccessText,
    StaffCoaching,
    StaffGone,
    StaffRow,
    StaffRowsLoading,
  ],
  providers: [provideIcons({ lucideMail })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section aria-labelledby="pending-heading" hlmCard size="bare" class="overflow-hidden">
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <h2
          #heading
          id="pending-heading"
          tabindex="-1"
          class="scroll-mt-4 font-semibold focus:outline-none"
        >
          Pending invites
        </h2>
      </div>
      <app-saved-notice
        class="wrap-anywhere"
        [change]="notice()"
        [offered]="undoOffered()"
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
            title="The pending invites could not be loaded."
            description="Check your connection and try again."
          />
        </div>
      } @else if (rows(); as rows) {
        @if (rows.length > 0) {
          <ul id="pending-list" role="list" class="divide-y divide-border">
            @for (row of rows; track row.inviteId) {
              <li>
                <app-staff-row
                  [rowId]="row.inviteId"
                  [heading]="row.email"
                  [detail]="expiry(row, shortDay)"
                  [isDetailBad]="isExpired(row)"
                  [summary]="summaryOf(row)"
                  (opened)="panel.open(row)"
                />
              </li>
            }
          </ul>
          @if (capNote(); as note) {
            <p [class]="capNoteClass">{{ note }}</p>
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
        <app-staff-rows-loading />
      }
    </section>
    <app-form-panel
      #formPanel
      panelId="pending-invite"
      [heading]="panel.row()?.email ?? ''"
      [description]="panel.row() ? expiry(panel.row()!, day) : undefined"
      [busy]="panel.isWorking()"
      (closed)="panelClosed()"
    >
      <ng-template>
        @if (panel.row(); as invite) {
          @if (panel.isGone()) {
            <app-staff-gone
              heading="This invite is no longer pending."
              description="It was accepted, or someone else revoked it."
              (dismissed)="formPanel.close()"
            />
          } @else {
            <div class="flex flex-col gap-5 px-4 py-4 text-sm md:px-5 md:py-5">
              @if (alert(); as alert) {
                <app-failure-alert #panelAlert [alert]="alert" />
              }
              <app-staff-access-text [access]="invite" />
              @if (invite.coaches; as coached) {
                <app-staff-coaching [programs]="coached" [organizationSlug]="organizationSlug()" />
              }
              @if (mayRevoke(invite)) {
                <div>
                  @if (isExpired(invite)) {
                    <p class="mb-3">Revoke it to invite this address again.</p>
                  }
                  <button
                    type="button"
                    data-slot="button"
                    [class]="destructiveButton"
                    [class.opacity-50]="!online() && !panel.isWorking()"
                    [attr.aria-disabled]="panel.isWorking() || !online() ? 'true' : null"
                    aria-haspopup="dialog"
                    (click)="askToRevoke(invite, $event)"
                  >
                    @if (panel.isWorking()) {
                      <hlm-spinner data-icon="inline-start" />Revoking…
                    } @else {
                      Revoke invite
                    }
                  </button>
                </div>
              } @else {
                <p>
                  Only an owner can revoke this.
                  @if (isExpired(invite)) {
                    Ask one to, and then you can invite this address again.
                  }
                </p>
              }
            </div>
          }
        }
      </ng-template>
    </app-form-panel>
    <app-ask-first />
  `,
})
export class StaffInvites {
  private readonly injector = inject(Injector);
  private readonly revokeCall = injectMutation(api.invites.revoke);
  private readonly restoreCall = injectMutation(api.invites.restore);

  readonly rows = input.required<PendingInvite[] | undefined>();
  readonly failed = input.required<boolean>();
  readonly capNote = input.required<string | null>();
  readonly organizationSlug = input.required<string>();
  readonly viewerRole = input.required<string>();

  protected readonly online = injectOnline();
  protected readonly destructiveButton = DESTRUCTIVE_BUTTON;
  protected readonly capNoteClass = CAP_NOTE;
  protected readonly summaryOf = staffSummary;
  protected readonly day = formatDay;
  protected readonly shortDay = formatShortDay;

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly listNotice = viewChild.required(SavedNotice);
  private readonly formPanel = viewChild.required(FormPanel);
  private readonly pageAlert = viewChild<FailureAlert>('pageAlert');
  private readonly panelAlert = viewChild<FailureAlert>('panelAlert');

  private readonly gone = viewChild(StaffGone);
  private readonly askFirst = viewChild.required(AskFirst);

  protected readonly panel = new RowPanel<PendingInvite>({
    parameter: 'invite',
    rows: this.rows,
    idOf: ({ inviteId }) => inviteId,
    panel: this.formPanel,
    focusWithoutRow: () => this.heading().nativeElement.focus(),
    focusFailure: () => this.pageAlert()?.focus(),
  });

  protected readonly alert = signal<ConfirmAlertView | null>(null);
  protected readonly notice = signal<SavedChange | null>(null);
  /** The server enforces the same window. */
  private readonly undoUntil = signal(0);
  private readonly now = injectNowAtDeadlines(() => [
    ...(this.rows() ?? []).map(({ expiresAt }) => expiresAt),
    this.undoUntil(),
  ]);
  protected readonly undoOffered = computed(() => this.now() < this.undoUntil());

  constructor() {
    effect(() => {
      const invite = this.panel.row();
      if (invite && !this.panel.isGone() && this.mayRevoke(invite)) return;
      untracked(() => this.askFirst().dismiss());
    });
  }

  protected isExpired({ expiresAt }: PendingInvite): boolean {
    return expiresAt <= this.now();
  }

  protected expiry(invite: PendingInvite, day: (ms: number) => string): string {
    return `${this.isExpired(invite) ? 'Expired' : 'Expires'} ${day(invite.expiresAt)}`;
  }

  protected mayRevoke({ role }: PendingInvite): boolean {
    return mayInOrganization(this.viewerRole(), staffActionFor(role));
  }

  protected panelClosed(): void {
    this.alert.set(null);
    this.panel.closed();
  }

  protected askToRevoke(invite: PendingInvite, event: Event): void {
    if (this.panel.isWorking()) return;
    this.askFirst().ask({
      question: {
        icon: 'lucideBan',
        heading: `Revoke the invite to ${invite.email}?`,
        body: this.isExpired(invite)
          ? 'Its link has already expired. You can invite this address again.'
          : 'Its link stops working. You can undo this right after.',
        action: 'Revoke invite',
      },
      opener: event.currentTarget as HTMLElement,
      run: () => this.revoke(invite),
      whenOpenerGone: () => this.gone()?.focus(),
    });
  }

  private async revoke(invite: PendingInvite): Promise<void> {
    if (this.panel.isWorking()) return;
    this.alert.set(null);
    this.panel.started(invite);
    try {
      // The adapter refuses the call itself while there is no connection.
      await this.revokeCall.run({ inviteId: invite.inviteId });
    } catch (failure) {
      const alert = revokeAlert(failure, invite.email);
      this.panel.failed(invite, () => this.sayInPanel(alert), alert);
      return;
    }
    this.undoUntil.set(Date.now() + INVITE_RESTORE_WINDOW_MS);
    this.panel.finished(
      invite,
      () => this.notice.set(this.revoked(invite)),
      () => this.listNotice().focus(),
    );
  }

  private sayInPanel(alert: ConfirmAlertView): boolean {
    this.alert.set(alert);
    afterNextRender(() => this.panelAlert()?.focus(), { injector: this.injector });
    return true;
  }

  private revoked({ inviteId, email }: PendingInvite): SavedChange {
    return {
      saved: `Invite to ${email} revoked. Its link no longer works.`,
      undo: {
        restored: `Invite to ${email} restored. Its link works again.`,
        run: () => this.restoreCall.run({ inviteId }),
        failureOf: (failure) => {
          const code = codeOf(failure);
          const refusal = typeof code === 'string' ? RESTORE_REFUSALS[code]?.(email) : undefined;
          const message =
            refusal ?? 'It could not be restored. Reload the page, then invite this address again.';
          return { message, final: true };
        },
      },
    };
  }
}
