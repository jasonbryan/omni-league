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
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideCircleCheck } from '@ng-icons/lucide';
import type { Id } from '../../../convex/_generated/dataModel';
import { isPaymentRefusal } from '../../../convex/lib/paymentRefusal';
import { formatUsd } from '../../../convex/lib/price';
import {
  api,
  ConvexOfflineError,
  injectAction,
  injectOnline,
  injectQuery,
} from '../core/data/convex';
import { keepFocusWhenAlertGoes } from '../core/replaced-focus';
import { OfflineLine } from '../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../offline/offline-without-answer';
import { AdminAlert } from '../organizations/admin/admin-alert';
import { AdminOfflineAlert } from '../organizations/admin/admin-offline-alert';
import { SimulatedPaymentsNotice } from '../payments/simulated-payments-notice';
import { LOAD_PAGE } from '../shell/follow-link';
import { HlmAlert, HlmAlertTitle } from '../ui/alert';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from '../ui/button/button-classes';
import { HlmCard } from '../ui/card';
import { HlmSkeleton } from '../ui/skeleton';
import { HlmSpinner } from '../ui/spinner';

type Status = 'due' | 'cancelled' | 'processing' | 'paid' | 'failed';
type Failure = 'offline' | 'expiring' | 'processing' | 'notOpened';

const FAILURE_TITLE: Record<Exclude<Failure, 'offline'>, string> = {
  expiring: "This team's last checkout is still closing. Try again later.",
  processing: "Your payment is processing. There's nothing more to pay.",
  notOpened: "Checkout didn't open. Try again.",
};

/** The address Checkout returns to holds the payment's id, or this when the payer left. */
const CANCELLED = 'cancelled';

function failureOf(error: unknown): Failure {
  if (error instanceof ConvexOfflineError) return 'offline';
  if (isPaymentRefusal(error, 'checkout_expiring')) return 'expiring';
  if (isPaymentRefusal(error, 'payment_processing')) return 'processing';
  return 'notOpened';
}

/** For the captain of a team in a priced season. */
@Component({
  selector: 'app-team-payment-section',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmAlert,
    HlmAlertTitle,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    NgIcon,
    OfflineLine,
    SimulatedPaymentsNotice,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucideCircleCheck })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '(window:pageshow)': 'pageShown($event)' },
  template: `
    @if (loaded() !== null) {
      <section
        #section
        tabindex="-1"
        aria-labelledby="team-payment-heading"
        hlmCard
        size="bare"
        class="overflow-hidden focus:outline-none"
        data-testid="team-payment"
      >
        <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
          <h2 id="team-payment-heading" class="font-semibold">Team payment</h2>
        </div>
        <div class="flex flex-col gap-4 px-4 py-4 md:px-5">
          @if (query.error() !== undefined) {
            <div hlmAlert variant="destructive" role="alert">
              <ng-icon name="lucideCircleAlert" aria-hidden="true" />
              <p hlmAlertTitle>Payment details didn't load.</p>
            </div>
            <div>
              <a [href]="retryHref" data-slot="button" [class]="outlineButton">Try again</a>
            </div>
          } @else if (offlineWithoutAnswer()) {
            <app-offline-line text="The team payment shows when you're connected." />
          } @else {
            @if (loaded() && simulated()) {
              <app-simulated-payments-notice />
            }
            <div>
              @if (loaded(); as payment) {
                <p class="font-medium tabular-nums">Team price {{ usd(payment.priceCents) }}</p>
              } @else {
                <div hlmSkeleton class="w-fit rounded-md font-medium" aria-hidden="true">
                  <span class="invisible">Team price $400.00</span>
                </div>
              }
              <div role="status" class="mt-1 text-sm text-muted-foreground">
                @switch (status()) {
                  @case ('due') {
                    <p>Payment due</p>
                  }
                  @case ('cancelled') {
                    <p>Payment not finished. Your team is registered; pay when you're ready.</p>
                  }
                  @case ('processing') {
                    <p class="flex items-center gap-2"><hlm-spinner />Payment processing…</p>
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
                      />Paid
                    </p>
                    @if (justReceived()) {
                      <p class="mt-1">Payment received.</p>
                    }
                  }
                  @default {
                    <span class="sr-only">Loading the team payment.</span>
                    <div hlmSkeleton class="w-fit rounded-md" aria-hidden="true">
                      <span class="invisible">Payment due</span>
                    </div>
                  }
                }
              </div>
            </div>
            @if (shownFailure(); as failure) {
              @if (failure === 'offline') {
                <app-admin-offline-alert
                  #alert
                  description="Checkout was not opened. Try again when you're connected."
                />
              } @else {
                <app-admin-alert #alert kind="error" [title]="failureTitle[failure]" />
              }
            }
            @if (loaded(); as payment) {
              @if (canPay()) {
                <div>
                  <button
                    #payButton
                    type="button"
                    data-slot="button"
                    [class]="primaryButton"
                    [class.opacity-50]="!online() && !opening()"
                    [attr.aria-disabled]="opening() || !online() ? 'true' : null"
                    [attr.aria-describedby]="
                      payment.platformFeeCents === undefined ? null : 'team-payment-fee'
                    "
                    (click)="pay()"
                  >
                    @if (opening()) {
                      <hlm-spinner data-icon="inline-start" />Opening checkout…
                    } @else {
                      Pay {{ usd(payment.amountCents) }}
                    }
                  </button>
                  @if (payment.platformFeeCents !== undefined) {
                    <p id="team-payment-fee" class="mt-2 text-sm text-muted-foreground">
                      Includes a {{ usd(payment.platformFeeCents) }} platform fee.
                    </p>
                  }
                </div>
              } @else if (owes()) {
                <app-admin-alert kind="info" [title]="noPaymentsTitle()" />
              }
            } @else {
              <div
                hlmSkeleton
                class="h-9 w-28 rounded-lg pointer-coarse:h-11"
                aria-hidden="true"
              ></div>
            }
          }
        </div>
      </section>
    }
  `,
})
export class TeamPaymentSection {
  readonly teamId = input.required<Id<'teams'>>();
  readonly organizationName = input.required<string>();

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly loadPage = inject(LOAD_PAGE);
  private readonly startPayment = injectAction(api.payments.start);

  protected readonly query = injectQuery(api.payments.teamPayment, () => ({
    teamId: this.teamId(),
  }));
  private readonly configured = injectQuery(api.payments.configured, {});
  protected readonly online = injectOnline();
  protected readonly offlineWithoutAnswer = injectOfflineWithoutAnswer(() => [
    this.query,
    this.configured,
  ]);
  protected readonly simulated = computed(() => this.configured.value()?.simulated === true);
  /** Waits until the notice above the payment is known, so the payment never moves down for it. */
  protected readonly loaded = computed(() => {
    const payment = this.query.value();
    const noticeKnown =
      this.configured.value() !== undefined || this.configured.error() !== undefined;
    return payment === null || noticeKnown ? payment : undefined;
  });
  /** Nothing below the section moves any more. */
  readonly settled = computed(
    () =>
      this.loaded() !== undefined ||
      this.query.error() !== undefined ||
      this.offlineWithoutAnswer(),
  );

  protected readonly retryHref = this.router.url;
  private readonly returnedWith = this.route.snapshot.queryParamMap.get('payment');
  private readonly cancelled = signal(this.returnedWith === CANCELLED);

  private readonly progress = computed(() => {
    const payment = this.loaded();
    if (!payment) return null;
    const { state, paymentId } = payment;
    const returned = state === 'pending' && paymentId === this.returnedWith;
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
        : (previous?.value ?? this.returnedWith),
  });
  protected readonly justReceived = computed(
    () => this.processedId() === this.progress()?.paymentId,
  );

  private readonly available = computed(() => this.loaded()?.availability === 'available');
  protected readonly status = computed<Status | null>(() => {
    // Read in every state, so a payment is seen processing before it is seen paid.
    this.processedId();
    const state = this.progress()?.state;
    if (state === undefined) return null;
    if (state === 'paid' || state === 'processing') return state;
    if (!this.available()) return 'due';
    if (this.cancelled()) return 'cancelled';
    return state === 'failed' ? 'failed' : 'due';
  });
  protected readonly owes = computed(() => {
    const status = this.status();
    return status !== null && status !== 'paid' && status !== 'processing';
  });
  protected readonly canPay = computed(() => this.owes() && this.available());

  protected readonly noPaymentsTitle = computed(() =>
    this.loaded()?.availability === 'not_configured'
      ? 'Payments are not configured on this deployment.'
      : `${this.organizationName()} isn't taking payments yet.`,
  );

  protected readonly opening = signal(false);
  private readonly failure = signal<Failure | null>(null);
  protected readonly shownFailure = computed(() => {
    const failure = this.failure();
    return this.canPay() || (failure === 'processing' && this.status() === 'processing')
      ? failure
      : null;
  });

  protected readonly usd = formatUsd;
  protected readonly failureTitle = FAILURE_TITLE;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  private readonly section = viewChild<string, ElementRef<HTMLElement>>('section', {
    read: ElementRef,
  });
  private readonly alert = viewChild<AdminAlert | AdminOfflineAlert>('alert');
  private readonly alertHost = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });
  private readonly payButton = viewChild<ElementRef<HTMLElement>>('payButton');

  constructor() {
    const section = () => this.section()?.nativeElement;
    keepFocusWhenAlertGoes(() => this.alertHost()?.nativeElement, section);
    keepFocusWhenAlertGoes(() => this.payButton()?.nativeElement, section);
    this.cleanAddressOnceAnswered();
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
      const { url } = await this.startPayment.run({ kind: 'team', teamId: this.teamId() });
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

  /** Waits for the answer, so a reload before then still acts on the address. */
  private cleanAddressOnceAnswered(): void {
    if (this.returnedWith === null) return;
    const answered = effect(() => {
      if (!this.loaded()) return;
      answered.destroy();
      untracked(
        () =>
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { payment: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          }),
      );
    });
  }
}
