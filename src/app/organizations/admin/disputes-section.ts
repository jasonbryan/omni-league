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
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideExternalLink } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { formatUsd } from '../../../../convex/lib/price';
import { api, injectQuery } from '../../core/data/convex';
import { injectNowAtDeadlines } from '../../core/now-at-deadlines';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { disputeResponseText, type OpenDispute } from './dispute-text';
import { DISPUTES_FRAGMENT, PaymentsDisputesLanding } from './payments-disputes-landing';
import { KeepFocusInSection } from './section-focus';
import { injectSectionJump } from './section-jump';
import { shownOnceReady } from './shown-once-ready';
import { STRIPE_DASHBOARD } from './stripe-dashboard';

const SKELETON_ROWS = [0, 1];

/** Answers for itself, so disputes that fail to load leave the rest of the page usable. */
@Component({
  selector: 'app-disputes-section',
  imports: [AdminAlert, HlmCard, HlmSkeleton, KeepFocusInSection, NgIcon, OfflineLine],
  providers: [provideIcons({ lucideExternalLink })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (hasShown()) {
      <section
        #section
        [id]="fragment"
        tabindex="-1"
        aria-labelledby="disputes-heading"
        hlmCard
        size="bare"
        class="overflow-hidden focus:outline-none"
      >
        <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
          <h2 id="disputes-heading" class="font-semibold">Disputes</h2>
        </div>
        <div class="px-4 py-4 md:px-5">
          @if (failed()) {
            <app-admin-alert
              #alert
              kind="error"
              title="Disputes didn't load."
              description="Check your connection and try again."
            >
              <div class="mt-2">
                <a [href]="retryHref()" data-slot="button" [class]="outlineButton">Try again</a>
              </div>
            </app-admin-alert>
          } @else if (answer(); as answer) {
            @if (answer.disputes.length > 0) {
              <p class="text-sm text-muted-foreground">
                The payers asked their bank to take these payments back. If you don't respond in
                Stripe in time, they get the money.
              </p>
              <ul role="list" class="mt-2 divide-y divide-border">
                @for (dispute of answer.disputes; track dispute.paymentId) {
                  <li class="py-3">
                    <div class="flex items-start justify-between gap-4">
                      <div class="min-w-0">
                        <p class="font-medium wrap-anywhere">{{ dispute.name }}</p>
                        <p class="text-sm wrap-anywhere text-muted-foreground">
                          {{ dispute.details.join(' · ') }}
                        </p>
                      </div>
                      <p data-slot="amount" class="shrink-0 tabular-nums">
                        {{ formatUsd(dispute.amountCents) }}
                      </p>
                    </div>
                    <p data-slot="response" class="mt-1 text-sm">{{ responseText(dispute) }}</p>
                    @if (dispute.disconnected) {
                      <p data-slot="disconnected" class="mt-1 text-sm text-muted-foreground">
                        It is on a Stripe account your organization disconnected, so this page may
                        not show how it ends. Open that account in Stripe.
                      </p>
                    }
                    @if (hasDashboard()) {
                      <a
                        appKeepFocusInSection
                        [href]="stripeDashboard"
                        target="_blank"
                        rel="noopener noreferrer"
                        data-slot="button"
                        [class]="outlineButton + ' mt-2'"
                        ><ng-icon
                          name="lucideExternalLink"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />Open Stripe Dashboard<span class="sr-only">
                          for {{ nameOf(dispute) }} (opens in a new tab)</span
                        ></a
                      >
                    }
                  </li>
                }
              </ul>
              @if (answer.capped) {
                <p class="border-t border-border pt-3 text-sm text-muted-foreground">
                  Showing {{ answer.disputes.length }}. See every dispute in Stripe.
                </p>
              }
            } @else {
              <p>
                No open disputes. When someone asks their bank to take a payment back, it appears
                here.
              </p>
            }
          } @else if (offline()) {
            <app-offline-line text="The disputes show when you're connected." />
          } @else {
            <p role="status" class="sr-only">Loading the disputes.</p>
            <div aria-hidden="true" class="divide-y divide-border">
              @for (row of skeletonRows; track row) {
                <div data-slot="dispute-skeleton-row" class="py-3 first:pt-0">
                  <div class="flex items-start justify-between gap-4">
                    <div class="flex min-w-0 grow flex-col">
                      <span class="flex h-6 items-center"
                        ><span hlmSkeleton class="h-4 w-32 max-w-full rounded-md"></span
                      ></span>
                      <span class="flex h-5 items-center"
                        ><span hlmSkeleton class="h-3.5 w-56 max-w-full rounded-md"></span
                      ></span>
                    </div>
                    <span class="flex h-6 items-center"
                      ><span hlmSkeleton class="h-4 w-14 rounded-md"></span
                    ></span>
                  </div>
                  <span class="mt-1 flex h-5 items-center"
                    ><span hlmSkeleton class="h-3.5 w-44 max-w-full rounded-md"></span
                  ></span>
                </div>
              }
            </div>
          }
        </div>
      </section>
    }
  `,
})
export class DisputesSection {
  readonly organizationId = input.required<Id<'organizations'>>();
  readonly retryHref = input.required<string>();
  /** Whether a Stripe Dashboard holds the organization's payments. */
  readonly hasDashboard = input.required<boolean>();
  /** Whether the content above has its final height, so the section does not show and then move. */
  readonly ready = input.required<boolean>();

  protected readonly hasShown = shownOnceReady(() => ({
    organizationId: this.organizationId(),
    ready: this.ready(),
  }));

  private readonly query = injectQuery(api.payments.openDisputes, () => ({
    organizationId: this.organizationId(),
  }));

  protected readonly answer = this.query.value;
  protected readonly failed = computed(() => this.query.error() !== undefined);
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.query]);

  /** False while the skeleton shows, whose height an answer can change. */
  readonly settled = computed(() => this.answer() !== undefined || this.failed() || this.offline());

  private readonly now = injectNowAtDeadlines(
    () => this.answer()?.disputes.flatMap(({ respondBy }) => respondBy ?? []) ?? [],
  );

  protected readonly fragment = DISPUTES_FRAGMENT;
  protected readonly responseText = (dispute: OpenDispute) =>
    disputeResponseText(dispute, this.now());
  protected readonly nameOf = ({ name, details }: OpenDispute) => [name, ...details].join(', ');
  protected readonly formatUsd = formatUsd;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly stripeDashboard = STRIPE_DASHBOARD;
  protected readonly skeletonRows = SKELETON_ROWS;

  private readonly injector = inject(Injector);
  private readonly landing = inject(PaymentsDisputesLanding);
  private readonly sectionJump = injectSectionJump((section) => section);
  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  private readonly alert = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.alert()?.nativeElement,
      () => this.section()?.nativeElement,
    );
    effect(() => this.landOnceSettled());
  }

  private landOnceSettled(): void {
    const section = this.section()?.nativeElement;
    if (!section || !this.landing.pending() || !this.settled()) return;
    this.landing.settle();
    afterNextRender(() => this.sectionJump.jump(section), { injector: this.injector });
  }
}
