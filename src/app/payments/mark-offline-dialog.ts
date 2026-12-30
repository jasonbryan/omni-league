import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { provideIcons } from '@ng-icons/core';
import { lucideBanknote } from '@ng-icons/lucide';
import { isForbidden } from '../../../convex/lib/forbidden';
import {
  api,
  ConvexOfflineError,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../core/data/convex';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { adminPath } from '../organizations/admin/admin-path';
import { ConfirmDialog, type ConfirmAlertView } from '../organizations/admin/confirm-dialog';
import type { AlertText } from '../organizations/admin/alert-text';
import { PayBillLine } from '../organizations/admin/pay-bill-line';
import type { PaymentsViewer } from '../organizations/admin/payments-viewer';
import { payBillLink } from '../organizations/admin/platform-bill-text';
import { OUTLINE_BUTTON } from '../ui/button/button-classes';
import { HlmSkeleton } from '../ui/skeleton';
import { SupportContact } from '../verify-email/support-contact';
import {
  changedText,
  offlineConditionText,
  offlineFeeText,
  offlineRefusalOf,
  offlineRefusalText,
  type MarkOfflineTarget,
  type OfflineProgram,
  type OfflineQuote,
  type OfflineRefusal,
  type OfflineSubject,
} from './mark-offline-text';

export interface MarkOfflineOutcome {
  target: MarkOfflineTarget;
  /** The fee billed; `null` when the dialog was cancelled. */
  feeCents: number | null;
}

type PaymentsLink = Pick<AlertText, 'payBillHref' | 'setUpHref' | 'paymentsHref'>;

const NO_RIGHTS: OfflineQuote['viewer'] = {
  viewsPayments: false,
  mayConnect: false,
  mayPay: false,
};

type Failure =
  { kind: 'offline' } | { kind: 'changed' } | { kind: 'failed'; refusal: OfflineRefusal | null };

@Component({
  selector: 'app-mark-offline-dialog',
  imports: [AdminAlert, ConfirmDialog, HlmSkeleton, PayBillLine, SupportContact],
  providers: [provideIcons({ lucideBanknote })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-confirm-dialog
      icon="lucideBanknote"
      cancelId="mark-offline-cancel"
      confirmLabel="Mark paid offline"
      pendingLabel="Marking…"
      [heading]="heading()"
      [pending]="marking()"
      [alert]="alert()"
      [confirmDisabled]="quote() === undefined"
      [withoutConfirm]="onlyCancel()"
      (confirmed)="mark()"
      (closed)="onClosed()"
    >
      @if (!onlyCancel()) {
        <p class="mb-2">{{ condition() }}</p>
      }
      <div role="status">
        @if (onlyCancel()) {
          @if (!failureSaysWhy()) {
            <p>{{ whyOnlyCancel() }}</p>
          }
        } @else if (quote(); as quote) {
          <p>{{ feeText(quote.feeCents ?? 0) }}</p>
        } @else if (loading()) {
          <span class="sr-only">Loading the fee…</span>
          <div hlmSkeleton class="mx-auto w-fit rounded-md sm:mx-0" aria-hidden="true">
            <span class="invisible">{{ feeText(1) }}</span>
          </div>
        }
      </div>
      @if (refusal()?.unconfirmed) {
        <app-support-contact class="mt-2" />
      }
      @if (setUpLink(); as link) {
        <p class="mt-2"><app-pay-bill-line [text]="link" /></p>
      }
      @if (billLink(); as link) {
        @if (!failureSaysWhy()) {
          <p class="mt-2"><app-pay-bill-line [text]="link" /></p>
        }
      }
      @if (quoteFailed()) {
        <app-admin-alert class="mt-3" kind="error" title="The fee didn't load." />
        <button
          type="button"
          data-slot="button"
          [class]="outlineButton + ' mt-3'"
          (click)="askAgain()"
        >
          Try again
        </button>
      }
    </app-confirm-dialog>
  `,
})
export class MarkOfflineDialog {
  private readonly injector = inject(Injector);
  private readonly markOffline = injectMutation(api.payments.markOffline);

  readonly organizationSlug = input.required<string>();
  readonly program = input.required<OfflineProgram>();
  readonly dismissed = output<MarkOfflineOutcome>();

  private readonly online = injectOnline();
  private readonly target = signal<MarkOfflineTarget | null>(null);
  private readonly asking = signal(false);
  private readonly query = injectQuery(api.payments.offlineQuote, () => {
    const target = this.target();
    return this.asking() && target ? argsOf(target) : skipToken;
  });
  private readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [this.query]);

  protected readonly marking = signal(false);
  private readonly feeBilled = signal<number | null>(null);
  private readonly failure = signal<Failure | null>(null);

  /** From the press on, the price can read as paid before the press has its answer. */
  private readonly keepsQuestion = computed(() => this.marking() || this.feeBilled() !== null);
  protected readonly quote = linkedSignal<
    { value: OfflineQuote | undefined; kept: boolean },
    OfflineQuote | undefined
  >({
    source: () => ({ value: this.query.value(), kept: this.keepsQuestion() }),
    computation: ({ value, kept }, previous) => (kept && previous ? previous.value : value),
  });
  private readonly quoteError = computed(() =>
    this.keepsQuestion() ? undefined : this.query.error(),
  );
  private readonly changed = computed(
    () => this.failure()?.kind === 'changed' || isForbidden(this.quoteError()),
  );
  protected readonly quoteFailed = computed(
    () => this.quoteError() !== undefined && !this.changed(),
  );
  protected readonly loading = computed(() => !this.quoteFailed() && !this.offlineWithoutAnswer());
  protected readonly refusal = computed(() => this.quote()?.refusal ?? null);
  protected readonly onlyCancel = computed(() => this.changed() || this.refusal() !== null);

  private readonly subject = computed<OfflineSubject>(() => {
    const subject = this.target() ?? { kind: 'team', name: '' };
    return { ...subject, name: this.quote()?.name ?? subject.name };
  });
  protected readonly heading = computed(() => `Mark ${this.subject().name} paid offline?`);
  protected readonly condition = computed(() =>
    offlineConditionText(this.subject(), this.quote()?.priceCents ?? null),
  );
  protected readonly whyOnlyCancel = computed(() =>
    this.changed() ? changedText(this.subject()) : this.textOf(this.refusal()),
  );
  private readonly paymentsViewer = computed<PaymentsViewer>(() => {
    const { viewsPayments, mayConnect, mayPay } = this.quote()?.viewer ?? NO_RIGHTS;
    const href = viewsPayments ? adminPath(this.organizationSlug(), 'payments') : null;
    return { href, mayConnect, mayPay };
  });
  protected readonly setUpLink = computed<PaymentsLink | null>(() => {
    const { href, mayConnect } = this.paymentsViewer();
    if (href === null || this.refusal()?.code !== 'billing_unavailable') return null;
    return mayConnect ? { setUpHref: href } : { paymentsHref: href };
  });
  protected readonly billLink = computed(() => this.billLinkOf(this.refusal()));
  /** The alert that holds focus says it already. */
  protected readonly failureSaysWhy = computed(() => {
    const failure = this.failure();
    if (failure?.kind === 'changed') return true;
    return failure?.kind === 'failed' && this.textOf(failure.refusal) === this.whyOnlyCancel();
  });
  protected readonly alert = computed<ConfirmAlertView | null>(() => {
    const failure = this.failure();
    if (!this.online() || failure?.kind === 'offline') {
      return {
        kind: 'offline',
        description: 'Nothing was marked. Try again when you’re connected.',
      };
    }
    if (failure === null) return null;
    const title = "It wasn't marked.";
    if (failure.kind === 'changed') {
      return { kind: 'failed', title, description: changedText(this.subject()) };
    }
    return {
      kind: 'failed',
      title,
      description: this.textOf(failure.refusal) ?? 'Try again.',
      ...this.billLinkOf(failure.refusal),
    };
  });

  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly feeText = offlineFeeText;

  private readonly dialog = viewChild.required(ConfirmDialog);

  readonly isOpen = computed(() => this.dialog().isOpen());

  open(target: MarkOfflineTarget): void {
    this.failure.set(null);
    this.feeBilled.set(null);
    this.target.set(target);
    this.asking.set(true);
    this.dialog().open();
  }

  protected async mark(): Promise<void> {
    const target = this.target();
    if (!target || this.marking()) return;
    this.failure.set(null);
    if (!this.online()) return this.fail({ kind: 'offline' });
    if (this.quote() === undefined || this.onlyCancel()) return;
    this.marking.set(true);
    try {
      const { feeCents } = await this.markOffline.run(argsOf(target));
      this.feeBilled.set(feeCents);
    } catch (error) {
      this.marking.set(false);
      return this.fail(failureOf(error));
    }
    this.marking.set(false);
    this.dialog().close();
  }

  /** The button goes while the fee loads, so focus moves off it first. */
  protected askAgain(): void {
    this.dialog().focusCancel();
    this.asking.set(false);
    afterNextRender(() => this.asking.set(this.isOpen()), { injector: this.injector });
  }

  protected onClosed(): void {
    this.asking.set(false);
    const target = this.target();
    if (target) this.dismissed.emit({ target, feeCents: this.feeBilled() });
  }

  private textOf(refusal: OfflineRefusal | null): string | null {
    return (
      refusal && offlineRefusalText(refusal, this.subject(), this.paymentsViewer(), this.program())
    );
  }

  private billLinkOf(refusal: OfflineRefusal | null): PaymentsLink | null {
    const payingLifts =
      refusal?.code === 'platform_bill_past_due' || refusal?.feeLimit?.lift?.by === 'pay_bill';
    const viewer = this.paymentsViewer();
    return payingLifts && viewer.href !== null ? payBillLink(viewer) : null;
  }

  private fail(failure: Failure): void {
    this.failure.set(failure);
    this.dialog().focusAlert();
  }
}

function failureOf(error: unknown): Failure {
  if (error instanceof ConvexOfflineError) return { kind: 'offline' };
  if (isForbidden(error)) return { kind: 'changed' };
  return { kind: 'failed', refusal: offlineRefusalOf(error) };
}

function argsOf(target: MarkOfflineTarget) {
  switch (target.kind) {
    case 'team':
      return { teamId: target.teamId };
    case 'player':
      return { rosterEntryId: target.rosterEntryId };
    case 'free_agent':
      return { freeAgentId: target.freeAgentId };
    case 'registration':
      return target.registration;
  }
}
