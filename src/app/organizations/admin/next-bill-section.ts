import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import { feeReasonText, type FeeParentKind } from '../../../../convex/lib/feeReasonText';
import { formatUsd } from '../../../../convex/lib/price';
import { api, injectQuery } from '../../core/data/convex';
import { keepFocusWhenAlertGoes } from '../../core/replaced-focus';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { AdminAlert } from './admin-alert';
import { firstBillLimitText } from './billed-fee-limit-text';
import { OUTLINE_BUTTON } from './button-classes';
import { shownOnceReady } from './shown-once-ready';

type Group = FunctionReturnType<typeof api.billing.nextBill>['groups'][number];

const SKELETON_ROWS = [0, 1, 2];

function parentKind({ tournamentName, programName }: Group): FeeParentKind {
  if (tournamentName !== undefined) return 'tournament';
  return programName === undefined ? 'season' : 'program';
}

/** Answers for itself, so a bill that fails to load leaves the rest of the page usable. */
@Component({
  selector: 'app-next-bill-section',
  imports: [AdminAlert, HlmCard, HlmSkeleton, OfflineLine],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (hasShown()) {
      <section
        #section
        tabindex="-1"
        aria-labelledby="next-bill-heading"
        hlmCard
        size="bare"
        class="overflow-hidden focus:outline-none"
      >
        <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
          <h2 id="next-bill-heading" class="font-semibold">Next platform bill</h2>
        </div>
        <div class="px-4 py-4 md:px-5">
          <p class="text-sm text-muted-foreground">
            Platform fees that no player payment covered. They go on your organization's next
            monthly platform bill.
          </p>
          @if (failed()) {
            <app-admin-alert
              #alert
              class="mt-4"
              kind="error"
              title="Next platform bill didn't load."
              description="Check your connection and try again."
            >
              <div class="mt-2">
                <a [href]="retryHref()" data-slot="button" [class]="outlineButton">Try again</a>
              </div>
            </app-admin-alert>
          } @else if (bill(); as bill) {
            @if (bill.groups.length > 0) {
              <ul role="list" class="mt-2 divide-y divide-border">
                @for (group of bill.groups; track $index) {
                  <li class="flex items-start justify-between gap-4 py-3">
                    <div class="min-w-0">
                      <p class="font-medium wrap-anywhere">
                        {{ parentName(group) }}
                      </p>
                      <p class="text-sm text-muted-foreground">{{ reasonText(group) }}</p>
                    </div>
                    <p data-slot="amount" class="shrink-0 tabular-nums">
                      {{ formatUsd(group.amountCents) }}
                    </p>
                  </li>
                }
              </ul>
              <p class="flex justify-between gap-4 border-t border-border pt-3 font-semibold">
                {{ bill.more ? 'Total shown' : 'Total' }}
                <span data-slot="amount" class="shrink-0 tabular-nums">{{
                  formatUsd(bill.totalCents)
                }}</span>
              </p>
              @if (bill.more) {
                <p class="mt-2 text-sm text-muted-foreground">
                  More fees are waiting than this page shows.
                </p>
              }
            } @else {
              <p class="mt-4">
                Nothing to bill yet. Fees for free seasons, free programs, and offline payments
                appear here.
              </p>
            }
            @if (firstBillLimit(); as limit) {
              <p data-slot="first-bill-limit" class="mt-4 text-sm">{{ limit }}</p>
            }
          } @else if (offline()) {
            <app-offline-line
              class="mt-4"
              text="The next platform bill shows when you're connected."
            />
          } @else {
            <p role="status" class="sr-only">Loading the next platform bill.</p>
            <div aria-hidden="true">
              <div class="mt-2 divide-y divide-border">
                @for (row of skeletonRows; track row) {
                  <div
                    data-slot="bill-skeleton-row"
                    class="flex items-start justify-between gap-4 py-3"
                  >
                    <div class="flex min-w-0 grow flex-col">
                      <span class="flex h-6 items-center"
                        ><span hlmSkeleton class="h-4 w-56 max-w-full rounded-md"></span
                      ></span>
                      <span class="flex h-5 items-center"
                        ><span hlmSkeleton class="h-3.5 w-36 max-w-full rounded-md"></span
                      ></span>
                    </div>
                    <span class="flex h-6 items-center"
                      ><span hlmSkeleton class="h-4 w-14 rounded-md"></span
                    ></span>
                  </div>
                }
              </div>
              <div class="flex h-9 items-center justify-between border-t border-border pt-3">
                <span hlmSkeleton class="h-4 w-12 rounded-md"></span>
                <span hlmSkeleton class="h-4 w-14 rounded-md"></span>
              </div>
            </div>
          }
        </div>
      </section>
    }
  `,
})
export class NextBillSection {
  readonly organizationId = input.required<Id<'organizations'>>();
  readonly retryHref = input.required<string>();
  /** Whether the content above has its final height, so the section does not show and then move. */
  readonly ready = input.required<boolean>();

  protected readonly hasShown = shownOnceReady(() => ({
    organizationId: this.organizationId(),
    ready: this.ready(),
  }));

  private readonly query = injectQuery(api.billing.nextBill, () => ({
    organizationId: this.organizationId(),
  }));

  protected readonly bill = this.query.value;
  protected readonly firstBillLimit = computed(() => {
    const limit = this.bill()?.firstBillLimit;
    return limit && firstBillLimitText(limit);
  });
  protected readonly failed = computed(() => this.query.error() !== undefined);
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.query]);

  /** False while the skeleton shows, whose height an answer can change. */
  readonly settled = computed(() => this.bill() !== undefined || this.failed() || this.offline());

  protected readonly parentName = (group: Group) =>
    group.tournamentName ?? group.programName ?? `${group.leagueName} · ${group.seasonName}`;
  protected readonly reasonText = (group: Group) =>
    feeReasonText({ reason: group.reason, count: group.count, parent: parentKind(group) });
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
