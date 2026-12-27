import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideExternalLink } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { formatUsd } from '../../../../convex/lib/price';
import { api, injectQuery } from '../../core/data/convex';
import { keepFocusWhenAlertGoes, keepFocusWhenDestroyed } from '../../core/replaced-focus';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import { OUTLINE_BUTTON } from './button-classes';
import { billMonthText, billStatusText } from './platform-bill-text';

const SKELETON_ROWS = [0, 1, 2];

/** Goes when its bill is paid, which can happen while the payer is still on it. */
@Directive({ selector: 'a[appPayLink]' })
export class PayLink {
  constructor() {
    const link = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let section: HTMLElement | null = null;
    afterNextRender(() => {
      section = link.closest('section');
    });
    keepFocusWhenDestroyed(() => section?.focus({ preventScroll: true }));
  }
}

/** Answers for itself, so bills that fail to load leave the rest of the page usable. */
@Component({
  selector: 'app-platform-bills-section',
  imports: [AdminAlert, HlmCard, HlmSkeleton, NgIcon, OfflineLine, PayLink],
  providers: [provideIcons({ lucideExternalLink })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (hasShown()) {
      <section
        #section
        tabindex="-1"
        aria-labelledby="platform-bills-heading"
        hlmCard
        size="bare"
        class="overflow-hidden focus:outline-none"
      >
        <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
          <h2 id="platform-bills-heading" class="font-semibold">Platform bills</h2>
        </div>
        <div class="px-4 py-4 md:px-5">
          <p class="text-sm text-muted-foreground">
            Your organization's monthly bills for platform fees. You pay them on Stripe.
          </p>
          @if (failed()) {
            <app-admin-alert
              #alert
              class="mt-4"
              kind="error"
              title="Platform bills didn't load."
              description="Check your connection and try again."
            >
              <div class="mt-2">
                <a [href]="retryHref()" data-slot="button" [class]="outlineButton">Try again</a>
              </div>
            </app-admin-alert>
          } @else if (bills(); as bills) {
            @if (bills.length > 0) {
              <ul role="list" class="mt-2 divide-y divide-border">
                @for (bill of bills; track bill.period) {
                  <li class="py-3">
                    <div class="flex items-start justify-between gap-4">
                      <div class="min-w-0">
                        <p [id]="'bill-' + bill.period" class="font-medium">
                          {{ billMonthText(bill.period) }}
                        </p>
                        <p class="text-sm text-muted-foreground">{{ billStatusText(bill) }}</p>
                      </div>
                      <p data-slot="amount" class="shrink-0 tabular-nums">
                        {{ formatUsd(bill.amountCents) }}
                      </p>
                    </div>
                    @if (bill.hostedInvoiceUrl; as url) {
                      <a
                        appPayLink
                        [href]="url"
                        target="_blank"
                        rel="noopener noreferrer"
                        data-slot="button"
                        [attr.aria-describedby]="'bill-' + bill.period"
                        [class]="outlineButton + ' mt-2'"
                        ><ng-icon
                          name="lucideExternalLink"
                          data-icon="inline-start"
                          aria-hidden="true"
                        />View and pay (new tab)</a
                      >
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="mt-4">No platform bills yet.</p>
            }
          } @else if (offline()) {
            <app-offline-line class="mt-4" text="Your platform bills show when you're connected." />
          } @else {
            <p role="status" class="sr-only">Loading your platform bills.</p>
            <div aria-hidden="true" class="mt-2 divide-y divide-border">
              @for (row of skeletonRows; track row) {
                <div
                  data-slot="bill-skeleton-row"
                  class="flex items-start justify-between gap-4 py-3"
                >
                  <div class="flex min-w-0 grow flex-col">
                    <span class="flex h-6 items-center"
                      ><span hlmSkeleton class="h-4 w-32 max-w-full rounded-md"></span
                    ></span>
                    <span class="flex h-5 items-center"
                      ><span hlmSkeleton class="h-3.5 w-24 max-w-full rounded-md"></span
                    ></span>
                  </div>
                  <span class="flex h-6 items-center"
                    ><span hlmSkeleton class="h-4 w-14 rounded-md"></span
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
export class PlatformBillsSection {
  readonly organizationId = input.required<Id<'organizations'>>();
  readonly retryHref = input.required<string>();
  /** Whether the content above has its final height, so the section does not show and then move. */
  readonly ready = input.required<boolean>();

  /** Stays true for an organization, because the content above can load again when the connection returns. */
  protected readonly hasShown = linkedSignal<
    { organizationId: Id<'organizations'>; ready: boolean },
    boolean
  >({
    source: () => ({ organizationId: this.organizationId(), ready: this.ready() }),
    computation: ({ organizationId, ready }, before) =>
      ready || (before?.source.organizationId === organizationId && before.value),
  });

  private readonly query = injectQuery(api.billing.platformBills, () => ({
    organizationId: this.organizationId(),
  }));

  protected readonly bills = this.query.value;
  protected readonly failed = computed(() => this.query.error() !== undefined);
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.query]);

  protected readonly billMonthText = billMonthText;
  protected readonly billStatusText = billStatusText;
  protected readonly formatUsd = formatUsd;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly skeletonRows = SKELETON_ROWS;

  private readonly section = viewChild<ElementRef<HTMLElement>>('section');
  private readonly alert = viewChild<string, ElementRef<HTMLElement>>('alert', {
    read: ElementRef,
  });

  constructor() {
    keepFocusWhenAlertGoes(
      () => this.alert()?.nativeElement,
      () => this.section()?.nativeElement,
    );
  }
}
