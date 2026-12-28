import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideCircleCheck } from '@ng-icons/lucide';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
import { api, ConvexOfflineError, injectAction, injectOnline } from '../core/data/convex';
import { keepFocusWhenAlertGoes, keepFocusWhenDestroyed } from '../core/replaced-focus';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { LOAD_PAGE } from '../shell/follow-link';
import { PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';
import { CheckoutFocusTarget } from './checkout-focus-target';
import { CANCELLED, NOT_OPENED } from './checkout-return';
import { TEAM_PAYING } from './new-entry-payment';
import { PaySpace } from './pay-space';

type PlayerPayments = NonNullable<FunctionReturnType<typeof api.payments.playerPayments>>;

export type Payment = Omit<
  PlayerPayments['own'][number],
  'rosterEntryId' | 'minorName' | 'active'
> &
  Pick<PlayerPayments, 'availability'>;

/** What differs between the prices a Checkout can be opened for. */
export interface CheckoutCopy {
  price: string;
  /** What came off the price before it is paid. */
  credit?: string;
  loading: string;
  cancelled: string;
  expiring: string;
  /** For a payer whose Checkout did not open from the form that registered them. */
  registeredNotOpened?: string;
  /** What paying changes, shown until the price is paid. */
  untilPaid?: string;
  /** For a payer whose organizer can mark the price paid offline, shown while they owe it. */
  paidAnotherWay?: string;
  /** Ends the button's name for a screen reader, when the page has more than one Pay. */
  payFor?: string;
}

type Status = 'due' | 'cancelled' | 'teamPaying' | 'processing' | 'unconfirmed' | 'paid' | 'failed';
type Failure =
  'offline' | 'expiring' | 'teamPaying' | 'processing' | 'notOpened' | 'registeredNotOpened';

export const PAID_ANOTHER_WAY = 'Paid the organizer another way? Ask them to mark it paid offline.';

export const CANT_CONFIRM =
  "This payment can't be confirmed. Ask the organizer if they received it.";

const CHECKOUT_NOT_OPENED = "Checkout didn't open. Try again.";

/** What a price shows in place of Pay while it can't be paid online. */
export const noPaymentsTitle = (
  availability: Payment['availability'] | undefined,
  organizationName: string,
): string =>
  availability === 'not_configured'
    ? 'Payments are not configured on this deployment.'
    : `${organizationName} isn't taking payments right now.`;

function failureOf(error: unknown): Failure {
  if (error instanceof ConvexOfflineError) return 'offline';
  if (isPaymentRefusal(error, 'checkout_expiring')) return 'expiring';
  if (isPaymentRefusal(error, 'payment_in_progress')) return 'teamPaying';
  if (isPaymentRefusal(error, 'payment_processing')) return 'processing';
  return 'notOpened';
}

/** One price with its state and Pay, inside what provides its `CheckoutFocusTarget`. */
@Component({
  selector: 'app-checkout-panel',
  imports: [AdminAlert, AdminOfflineAlert, HlmSkeleton, HlmSpinner, NgIcon, PaySpace],
  providers: [provideIcons({ lucideCircleAlert, lucideCircleCheck })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-4', '(window:pageshow)': 'pageShown($event)' },
  template: `
    <div>
      @if (payment(); as payment) {
        <p class="font-medium tabular-nums">{{ copy().price }} {{ usd(payment.priceCents) }}</p>
        @if (copy().credit; as credit) {
          <p class="mt-1 text-sm text-muted-foreground">{{ credit }}</p>
        }
      } @else {
        <div hlmSkeleton class="w-fit rounded-md font-medium" aria-hidden="true">
          <span class="invisible">{{ copy().price }} $400.00</span>
        </div>
      }
      <div role="status" class="mt-1 text-sm text-muted-foreground">
        @switch (status()) {
          @case ('due') {
            <p>Payment due</p>
          }
          @case ('cancelled') {
            <p>{{ copy().cancelled }}</p>
          }
          @case ('teamPaying') {
            <p>{{ teamPaying }}</p>
          }
          @case ('processing') {
            <p class="flex items-center gap-2"><hlm-spinner />Payment processing…</p>
          }
          @case ('unconfirmed') {
            <p>{{ cantConfirm }}</p>
          }
          @case ('failed') {
            <p class="flex items-start gap-1.5 font-medium text-destructive">
              <ng-icon
                name="lucideCircleAlert"
                class="mt-0.5 shrink-0 text-base"
                aria-hidden="true"
              />Payment failed. Try again.
            </p>
          }
          @case ('paid') {
            <p class="flex items-center gap-1.5 font-medium text-foreground">
              <ng-icon
                name="lucideCircleCheck"
                class="shrink-0 text-base text-primary"
                aria-hidden="true"
              />{{ payment()?.paidOffline ? 'Paid offline' : 'Paid' }}
            </p>
            @if (justReceived()) {
              <p class="mt-1">Payment received.</p>
            }
          }
          @default {
            <span class="sr-only">{{ copy().loading }}</span>
            <div hlmSkeleton class="w-fit rounded-md" aria-hidden="true">
              <span class="invisible">Payment due</span>
            </div>
          }
        }
        @for (adjustment of payment()?.adjustments; track $index) {
          <p class="mt-1">{{ adjustment }}</p>
        }
      </div>
      @if (copy().untilPaid; as untilPaid) {
        @if (status() === null) {
          <div hlmSkeleton class="mt-1 w-fit rounded-md text-sm" aria-hidden="true">
            <span class="invisible">{{ untilPaid }}</span>
          </div>
        } @else if (status() !== 'paid' && status() !== 'teamPaying') {
          <p class="mt-1 text-sm text-muted-foreground">{{ untilPaid }}</p>
        }
      }
      @if (copy().paidAnotherWay; as paidAnotherWay) {
        @if (status() === null) {
          <div hlmSkeleton class="mt-1 w-fit rounded-md text-sm" aria-hidden="true">
            <span class="invisible">{{ paidAnotherWay }}</span>
          </div>
        } @else if (owes()) {
          <p class="mt-1 text-sm text-muted-foreground">{{ paidAnotherWay }}</p>
        }
      }
    </div>
    @if (shownFailure(); as failure) {
      @if (failure === 'offline') {
        <app-admin-offline-alert
          #alert
          description="Checkout was not opened. Try again when you're connected."
        />
      } @else {
        <app-admin-alert #alert kind="error" [title]="failureTitle()[failure]" />
      }
    }
    @if (status() === null || owes()) {
      <div class="grid items-start">
        <app-pay-space
          class="col-start-1 row-start-1 min-w-0"
          [noPaymentsTitle]="noPaymentsTitle()"
          [platformFeeCents]="payment()?.platformFeeCents"
        />
        <div class="col-start-1 row-start-1 min-w-0">
          @if (payment(); as payment) {
            @if (canPay()) {
              <button
                #payButton
                type="button"
                data-slot="button"
                [class]="primaryButton"
                [class.opacity-50]="!online() && !opening()"
                [attr.aria-disabled]="opening() || !online() ? 'true' : null"
                [attr.aria-describedby]="payment.platformFeeCents === undefined ? null : feeId()"
                (click)="pay()"
              >
                @if (opening()) {
                  <hlm-spinner data-icon="inline-start" />Opening checkout…
                } @else {
                  Pay {{ usd(payment.amountCents) }}
                  @if (copy().payFor; as payFor) {
                    <span class="sr-only"> for {{ payFor }}</span>
                  }
                }
              </button>
              @if (payment.platformFeeCents !== undefined) {
                <p [id]="feeId()" class="mt-2 text-sm text-muted-foreground">
                  Includes a {{ usd(payment.platformFeeCents) }} platform fee.
                </p>
              }
            } @else {
              <app-admin-alert kind="info" [title]="noPaymentsTitle()" />
            }
          } @else {
            <div
              hlmSkeleton
              class="h-9 w-28 rounded-lg pointer-coarse:h-11"
              aria-hidden="true"
            ></div>
          }
        </div>
      </div>
    }
  `,
})
export class CheckoutPanel {
  readonly target = input.required<FunctionArgs<typeof api.payments.start>>();
  /** `undefined` while it loads. */
  readonly payment = input.required<Payment | undefined>();
  readonly copy = input.required<CheckoutCopy>();
  readonly organizationName = input.required<string>();
  /** The payment's id, `CANCELLED`, or `NOT_OPENED`, when the payer came from this price's Checkout. `NOT_OPENED` also comes from a form on the same page. */
  readonly returnedWith = input.required<string | null>();

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly card = inject(CheckoutFocusTarget);
  private readonly loadPage = inject(LOAD_PAGE);
  private readonly startPayment = injectAction(api.payments.start);
  protected readonly online = injectOnline();

  private readonly cancelled = linkedSignal(() => this.returnedWith() === CANCELLED);

  private readonly progress = computed(() => {
    const payment = this.payment();
    if (!payment) return null;
    const { state, paymentId } = payment;
    const returned = state === 'pending' && paymentId === this.returnedWith();
    return { state: returned ? 'processing' : state, paymentId };
  });
  /** The payment last seen processing here, which its paid answer then confirms. */
  private readonly processedId = linkedSignal<
    { state: string; paymentId: string | null } | null,
    string | null
  >({
    source: this.progress,
    computation: (progress, previous) =>
      progress?.state === 'processing'
        ? progress.paymentId
        : (previous?.value ?? this.returnedWith()),
  });
  protected readonly justReceived = computed(() => {
    const paymentId = this.progress()?.paymentId ?? null;
    return paymentId !== null && this.processedId() === paymentId;
  });

  private readonly available = computed(() => this.payment()?.availability === 'available');
  protected readonly status = computed<Status | null>(() => {
    // Read in every state, so a payment is seen processing before it is seen paid.
    this.processedId();
    const state = this.progress()?.state;
    if (state === undefined) return null;
    if (this.payment()?.unconfirmed) return 'unconfirmed';
    if (state === 'paid' || state === 'processing') return state;
    if (state === 'team_payment_in_progress') return 'teamPaying';
    if (!this.available()) return 'due';
    if (this.cancelled()) return 'cancelled';
    return state === 'failed' ? 'failed' : 'due';
  });
  protected readonly owes = computed(() => {
    const status = this.status();
    return status === 'due' || status === 'cancelled' || status === 'failed';
  });
  protected readonly canPay = computed(() => this.owes() && this.available());

  protected readonly noPaymentsTitle = computed(() =>
    noPaymentsTitle(this.payment()?.availability, this.organizationName()),
  );

  protected readonly opening = signal(false);
  private readonly failure = signal<Failure | null>(null);
  protected readonly shownFailure = computed(() => {
    const failure = this.failure();
    return this.canPay() || (failure === 'processing' && this.status() === 'processing')
      ? failure
      : null;
  });

  protected readonly failureTitle = computed<Record<Exclude<Failure, 'offline'>, string>>(() => ({
    expiring: this.copy().expiring,
    teamPaying: TEAM_PAYING,
    processing: "Your payment is processing. There's nothing more to pay.",
    notOpened: CHECKOUT_NOT_OPENED,
    registeredNotOpened: this.copy().registeredNotOpened ?? CHECKOUT_NOT_OPENED,
  }));

  protected readonly usd = formatUsd;
  protected readonly teamPaying = TEAM_PAYING;
  protected readonly cantConfirm = CANT_CONFIRM;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly feeId = computed(() => {
    const ids = Object.entries(this.target()).flatMap(([key, id]) => (key === 'kind' ? [] : [id]));
    return `platform-fee-${ids.join('')}`;
  });

  private readonly alert = viewChild<AdminAlert | AdminOfflineAlert>('alert');
  private readonly alertHost = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });
  private readonly payButton = viewChild<ElementRef<HTMLElement>>('payButton');

  constructor() {
    const section = () => this.card.focusTarget();
    keepFocusWhenAlertGoes(() => this.alertHost()?.nativeElement, section);
    keepFocusWhenAlertGoes(() => this.payButton()?.nativeElement, section);
    keepFocusWhenDestroyed(() => section().focus({ preventScroll: true }));
    const notOpened = effect(() => {
      if (!this.payment() || this.returnedWith() !== NOT_OPENED) return;
      notOpened.destroy();
      if (this.canPay()) this.fail('registeredNotOpened');
    });
  }

  protected async pay(): Promise<void> {
    if (this.opening()) return;
    if (!this.online()) {
      this.fail('offline');
      return;
    }
    this.opening.set(true);
    this.failure.set(null);
    this.cancelled.set(false);
    try {
      const { url } = await this.startPayment.run(this.target());
      if (!this.destroyRef.destroyed) this.loadPage(url);
    } catch (error) {
      this.opening.set(false);
      this.fail(failureOf(error));
    }
  }

  /** Back from Checkout can restore this page as it was left, with its button still pending. */
  protected pageShown({ persisted }: PageTransitionEvent): void {
    if (persisted) this.opening.set(false);
  }

  private fail(failure: Failure): void {
    this.failure.set(failure);
    afterNextRender(() => this.alert()?.focus(), { injector: this.injector });
  }
}
