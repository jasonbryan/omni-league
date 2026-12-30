import { NgTemplateOutlet } from '@angular/common';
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
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleAlert,
  lucideCircleCheck,
  lucideExternalLink,
  lucideRotateCw,
} from '@ng-icons/lucide';
import type { FunctionReturnType } from 'convex/server';
import { mayInOrganization } from '../../../../convex/lib/permissions';
import {
  api,
  ConvexOfflineError,
  injectAction,
  injectMutation,
  injectOnline,
  injectQuery,
  skipToken,
} from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { NotSavedView } from '../../offline/not-saved-view';
import { SimulatedPaymentsNotice } from '../../payments/simulated-payments-notice';
import { ServerErrorView } from '../../server-error/server-error-view';
import { LOAD_PAGE } from '../../shell/follow-link';
import { HlmAlert, HlmAlertTitle } from '../../ui/alert';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { LimitAlert } from '../limit-alert';
import { limitRefusalText } from '../limit-text';
import { AdminAlert } from './admin-alert';
import { AdminContext, bindAdminTitle } from './admin-context';
import { AdminOfflineAlert } from './admin-offline-alert';
import { adminPath } from './admin-path';
import { injectAdminTabOffline } from './admin-tab-offline';
import type { AlertText } from './alert-text';
import { OUTLINE_BUTTON, PRIMARY_BUTTON } from './button-classes';
import { DisputesSection } from './disputes-section';
import { NextBillSection } from './next-bill-section';
import { OverdueBillsBanner } from './overdue-bills-banner';
import { PlatformBillsSection } from './platform-bills-section';
import { STRIPE_DASHBOARD } from './stripe-dashboard';

type Account = FunctionReturnType<typeof api.stripeConnect.status>;
type Step = 'start' | 'check';

interface Failure {
  step: Step;
  offline: boolean;
  /** Why no Stripe account can be connected now, which trying again does not change. */
  limit?: AlertText | null;
}

const FAILURE_TEXT: Record<Step, { title: string; offline: string }> = {
  start: {
    title: 'Stripe could not be opened.',
    offline: "Stripe was not opened. Try again when you're connected.",
  },
  check: {
    title: 'The status could not be checked.',
    offline: "The status was not checked. Try again when you're connected.",
  },
};

const CANNOT_TAKE_PAYMENTS =
  'This account cannot take payments right now. If you have finished setup, Stripe is reviewing your details, and this page updates when Stripe is done.';

function statusText(
  { connected, disconnected, requirementsAreDue }: Account,
  mayConnect: boolean,
): string {
  if (disconnected) {
    const stopped = "Stripe is disconnected, so your organization can't take payments.";
    return mayConnect ? `${stopped} Connect Stripe to start again.` : stopped;
  }
  if (!connected) {
    return mayConnect
      ? 'Connect a Stripe account so players can pay your organization.'
      : "No Stripe account is connected, so players can't pay your organization yet.";
  }
  return requirementsAreDue
    ? 'Stripe needs more details before you can take payments.'
    : CANNOT_TAKE_PAYMENTS;
}

@Component({
  selector: 'app-admin-payments',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    DisputesSection,
    HlmAlert,
    HlmAlertTitle,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    LimitAlert,
    NextBillSection,
    NgIcon,
    NgTemplateOutlet,
    NotSavedView,
    OverdueBillsBanner,
    PlatformBillsSection,
    ServerErrorView,
    SimulatedPaymentsNotice,
  ],
  providers: [
    provideIcons({ lucideCircleAlert, lucideCircleCheck, lucideExternalLink, lucideRotateCw }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': 'failed() ? "block" : offline.hostClass()',
    '(window:pageshow)': 'pageShown($event)',
  },
  template: `
    @if (offline.shown()) {
      <app-not-saved-view body="signedIn" [retryHref]="path()" />
    } @else if (failed()) {
      <app-server-error-view [retryHref]="path()" />
    } @else if (organization(); as organization) {
      @if (organization.overdueBills; as bills) {
        <app-overdue-bills-banner [bills]="bills" [role]="organization.role" [heading]="heading" />
      }
      <p class="text-sm font-medium text-muted-foreground">{{ organization.name }}</p>
      <h1
        #heading
        tabindex="-1"
        class="mt-1 text-2xl font-semibold tracking-tight text-balance md:text-3xl"
      >
        Payments
      </h1>
      <p class="mt-2 max-w-2xl text-sm text-muted-foreground">
        Your organization's Stripe account, and whether it can take payments.
      </p>
      <section
        #card
        tabindex="-1"
        aria-labelledby="stripe-account-heading"
        hlmCard
        size="bare"
        class="mt-6 max-w-xl overflow-hidden focus:outline-none"
      >
        <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
          <h2 id="stripe-account-heading" class="font-semibold">Stripe account</h2>
        </div>
        <div class="flex flex-col gap-4 px-4 py-4 md:px-5 md:py-5">
          @if (notConfigured()) {
            <app-admin-alert kind="info" title="Payments are not configured on this deployment" />
          }
          @if (simulated()) {
            <app-simulated-payments-notice />
          }
          <div class="grid">
            <div class="col-start-1 row-start-1 flex min-w-0 flex-col gap-4">
              <div role="status" class="flex flex-col gap-4">
                @if (loaded(); as account) {
                  @if (checking()) {
                    <p class="flex items-center gap-2"><hlm-spinner />Checking with Stripe…</p>
                  } @else {
                    @if (account.checkFailed) {
                      <div hlmAlert variant="destructive">
                        <ng-icon name="lucideCircleAlert" aria-hidden="true" />
                        <p hlmAlertTitle>
                          Stripe could not be reached. The status shown may be out of date.
                        </p>
                      </div>
                    }
                    @if (account.status === 'active') {
                      <p class="flex items-center gap-2 font-medium">
                        <ng-icon
                          name="lucideCircleCheck"
                          class="shrink-0 text-base text-primary"
                          aria-hidden="true"
                        />Ready to take payments
                      </p>
                    } @else {
                      <p>{{ statusText(account, mayConnect()) }}</p>
                    }
                  }
                } @else {
                  <span class="sr-only">Loading the Stripe account.</span>
                }
              </div>
              @if (failure(); as failure) {
                @if (failure.limit; as limit) {
                  <app-limit-alert #alert [text]="limit" />
                } @else if (failure.offline) {
                  <app-admin-offline-alert #alert [description]="failureText[failure.step].offline">
                    <ng-container [ngTemplateOutlet]="tryAgain" />
                  </app-admin-offline-alert>
                } @else {
                  <app-admin-alert
                    #alert
                    kind="error"
                    [title]="failureText[failure.step].title"
                    description="Check your connection and try again."
                  >
                    <ng-container [ngTemplateOutlet]="tryAgain" />
                  </app-admin-alert>
                }
                <ng-template #tryAgain>
                  @if (failure.step === 'check' || mayConnect()) {
                    <div class="mt-2">
                      <button
                        type="button"
                        data-slot="button"
                        [class]="outlineButton"
                        [class.opacity-50]="!online()"
                        [attr.aria-disabled]="online() ? null : 'true'"
                        (click)="retry(failure.step)"
                      >
                        Try again
                      </button>
                    </div>
                  }
                </ng-template>
              }
              @if (loaded(); as account) {
                @if (!notConfigured()) {
                  @if (account.status !== 'active' && !mayConnect()) {
                    <p>
                      {{
                        account.connected
                          ? 'Ask an owner to finish the setup.'
                          : 'Ask an owner to connect Stripe.'
                      }}
                    </p>
                  }
                  <div class="flex flex-wrap items-center gap-2 empty:hidden">
                    @if (hasDashboard()) {
                      <a
                        #dashboardLink
                        [href]="stripeDashboard"
                        target="_blank"
                        rel="noopener noreferrer"
                        data-slot="button"
                        [class]="outlineButton"
                        ><ng-icon
                          name="lucideExternalLink"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Open Stripe Dashboard (new tab)</a
                      >
                    } @else if (account.status !== 'active' && mayConnect()) {
                      <button
                        #startButton
                        type="button"
                        data-slot="button"
                        [class]="primaryButton"
                        [class.opacity-50]="!online() && !opening()"
                        [attr.aria-disabled]="opening() || !online() ? 'true' : null"
                        (click)="start({ pressed: true })"
                      >
                        @if (opening()) {
                          <hlm-spinner data-icon="inline-start" />Opening Stripe…
                        } @else {
                          {{ account.connected ? 'Continue setup' : 'Connect Stripe' }}
                        }
                      </button>
                    }
                    @if (account.checkFailed) {
                      <button
                        #checkButton
                        type="button"
                        data-slot="button"
                        [class]="outlineButton"
                        [class.opacity-50]="!online() && !checking()"
                        [attr.aria-disabled]="checking() || !online() ? 'true' : null"
                        (click)="check({ pressed: true })"
                      >
                        <ng-icon
                          name="lucideRotateCw"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />
                        Check again
                      </button>
                    }
                  </div>
                  @if (hasDashboard()) {
                    <p class="text-sm text-muted-foreground">
                      Make refunds and see payouts in your Stripe Dashboard.
                    </p>
                  }
                }
              } @else {
                <div aria-hidden="true">
                  <div hlmSkeleton class="h-4 w-72 max-w-full rounded-md"></div>
                  <div hlmSkeleton class="mt-4 h-9 w-36 rounded-md pointer-coarse:h-11"></div>
                </div>
              }
            </div>
            <!-- As tall as the longest status with its button, so the card keeps its height when the answer arrives. -->
            <div class="invisible col-start-1 row-start-1 min-w-0" aria-hidden="true">
              <p>{{ longestStatus }}</p>
              <div class="mt-4 h-9 pointer-coarse:h-11"></div>
            </div>
          </div>
        </div>
      </section>
      <app-disputes-section
        #disputes
        class="mt-6 max-w-xl"
        [organizationId]="organization.organizationId"
        [retryHref]="path()"
        [hasDashboard]="paidOnStripe()"
        [ready]="loaded() !== undefined"
      />
      <app-next-bill-section
        #nextBill
        class="mt-6 max-w-xl"
        [organizationId]="organization.organizationId"
        [retryHref]="path()"
        [ready]="loaded() !== undefined && disputes.settled()"
      />
      <app-platform-bills-section
        class="mt-6 max-w-xl"
        [organizationId]="organization.organizationId"
        [mayPay]="mayPay()"
        [retryHref]="path()"
        [ready]="loaded() !== undefined && disputes.settled() && nextBill.settled()"
      />
    }
  `,
})
export class AdminPayments {
  private readonly context = inject(AdminContext);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly loadPage = inject(LOAD_PAGE);

  private readonly startOnboarding = injectAction(api.stripeConnect.startOnboarding);
  private readonly checkStatus = injectMutation(api.stripeConnect.checkStatus);
  private readonly configured = injectQuery(api.payments.configured, {});
  private readonly account = injectQuery(api.stripeConnect.status, () => {
    const organization = this.context.organization();
    return organization ? { organizationId: organization.organizationId } : skipToken;
  });

  protected readonly organization = this.context.organization;
  protected readonly mayConnect = computed(() =>
    mayInOrganization(this.organization()?.role, 'connectStripe'),
  );
  protected readonly mayPay = computed(() =>
    mayInOrganization(this.organization()?.role, 'payPlatformBill'),
  );
  protected readonly online = injectOnline();
  protected readonly offline = injectAdminTabOffline({
    section: 'payments',
    queries: () => [this.configured, this.account],
  });
  protected readonly path = computed(() => adminPath(this.context.slug(), 'payments'));
  protected readonly failed = computed(
    () => this.account.error() !== undefined || this.configured.error() !== undefined,
  );
  protected readonly loaded = computed(() =>
    this.configured.value() === undefined ? undefined : this.account.value(),
  );
  protected readonly notConfigured = computed(() => this.configured.value()?.configured === false);
  protected readonly simulated = computed(() => this.configured.value()?.simulated === true);
  /** A restricted or disconnected account still has its Dashboard. */
  protected readonly paidOnStripe = computed(() => !this.notConfigured() && !this.simulated());
  protected readonly hasDashboard = computed(
    () => this.loaded()?.status === 'active' && !this.simulated(),
  );
  protected readonly checking = computed(
    () => this.checkStatus.pending() || (this.account.value()?.checking ?? false),
  );
  protected readonly opening = signal(false);
  protected readonly failure = signal<Failure | null>(null);

  protected readonly statusText = statusText;
  protected readonly longestStatus = CANNOT_TAKE_PAYMENTS;
  protected readonly failureText = FAILURE_TEXT;
  protected readonly stripeDashboard = STRIPE_DASHBOARD;
  protected readonly primaryButton = PRIMARY_BUTTON;
  protected readonly outlineButton = OUTLINE_BUTTON;

  private readonly card = viewChild<string, ElementRef<HTMLElement>>('card', { read: ElementRef });
  private readonly alert = viewChild<AdminAlert | AdminOfflineAlert | LimitAlert>('alert');
  private readonly alertHost = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });
  private readonly startButton = viewChild<ElementRef<HTMLElement>>('startButton');
  private readonly checkButton = viewChild<ElementRef<HTMLElement>>('checkButton');
  private readonly dashboardLink = viewChild<ElementRef<HTMLElement>>('dashboardLink');

  constructor() {
    bindAdminTitle('Payments', { offline: this.offline.shown, replaced: this.failed });
    const card = () => this.card()?.nativeElement;
    keepFocusWhenAlertGoes(() => this.alertHost()?.nativeElement, card);
    keepFocusWhenAlertGoes(() => this.startButton()?.nativeElement, card);
    keepFocusWhenAlertGoes(() => this.checkButton()?.nativeElement, card);
    keepFocusWhenAlertGoes(() => this.dashboardLink()?.nativeElement, card);
    this.whenBackFromStripe();
  }

  protected async start({ pressed }: { pressed: boolean }): Promise<void> {
    if (this.opening() || !this.mayConnect()) return;
    this.opening.set(true);
    const opened = await this.run('start', pressed, async (organizationId) => {
      const { url } = await this.startOnboarding.run({ organizationId });
      if (!this.destroyRef.destroyed) this.loadPage(url);
    });
    if (!opened) this.opening.set(false);
  }

  protected async check({ pressed }: { pressed: boolean }): Promise<void> {
    if (this.checking()) return;
    await this.run('check', pressed, (organizationId) => this.checkStatus.run({ organizationId }));
  }

  protected retry(step: Step): void {
    void (step === 'start' ? this.start({ pressed: true }) : this.check({ pressed: true }));
  }

  /** Back from Stripe can restore this page as it was left, with its button still pending. */
  protected pageShown({ persisted }: PageTransitionEvent): void {
    if (persisted) this.opening.set(false);
  }

  private async run(
    step: Step,
    pressed: boolean,
    call: (
      organizationId: NonNullable<ReturnType<typeof this.organization>>['organizationId'],
    ) => Promise<unknown>,
  ): Promise<boolean> {
    const organization = this.organization();
    if (!organization) return false;
    if (pressed && !this.online()) {
      this.fail({ step, offline: true }, pressed);
      return false;
    }
    this.failure.set(null);
    try {
      await call(organization.organizationId);
      return true;
    } catch (failure) {
      const limit = step === 'start' ? limitRefusalText(failure, 'stripeAccount') : null;
      this.fail({ step, offline: failure instanceof ConvexOfflineError, limit }, pressed);
      return false;
    }
  }

  private fail(failure: Failure, pressed: boolean): void {
    this.failure.set(failure);
    if (pressed) afterNextRender(() => this.alert()?.focus(), { injector: this.injector });
  }

  /** Waits for both answers, so a reload before then still acts on the address. */
  private whenBackFromStripe(): void {
    const outcome = this.route.snapshot.queryParamMap.get('stripe');
    if (outcome === null) return;
    const answered = effect(() => {
      const account = this.loaded();
      if (!account) return;
      answered.destroy();
      untracked(() => this.backFromStripe(outcome, account));
    });
  }

  private backFromStripe(outcome: string, account: Account): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { stripe: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (this.notConfigured()) return;
    if (outcome === 'return') void this.check({ pressed: false });
    const linkExpired = outcome === 'refresh' && account.connected && account.status !== 'active';
    if (linkExpired) void this.start({ pressed: false });
  }
}
