import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleArrowUp } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { trainingClassDate } from '../../../../convex/lib/trainingPattern';
import {
  TRAINING_WAITLIST_MESSAGES,
  type TrainingWaitlistCode,
} from '../../../../convex/lib/trainingWaitlist';
import { api, injectMutation, injectQuery } from '../../core/data/convex';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmBadge } from '../../ui/badge';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { HlmTableImports } from '../../ui/table';
import { SupportContact } from '../../verify-email/support-contact';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { ICON_ONLY_BELOW_SM_OUTLINE_BUTTON } from './button-classes';
import { guardianLine, type Guardian } from './guardian-line';
import { injectWaitlistPromotion } from './waitlist-promotion';
import { formatDay } from './format-day';
import { PayBillLine } from './pay-bill-line';
import {
  CELL_ABOVE_DETAIL,
  DETAIL_CELL,
  NAME_CELL_ABOVE_DETAIL,
  ROW_ABOVE_DETAIL,
  SHRUNK_COLUMN,
} from './detail-row-classes';
import { PINNED_CELL, PINNED_SKELETON_CELL } from './pinned-column-classes';
import type { PaymentsViewer } from './payments-viewer';

const SHORT_DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** The class date as stored, so the day reads the same in any time zone. */
function shortDay(date: string): string {
  return SHORT_DAY.format(new Date(`${date}T00:00:00Z`));
}

export const NO_ONE_WAITING_FOR_SERIES = 'No one is waiting.';
export const PROMOTE_HINT =
  'Promote needs a free place: in every class for the series, in its class for one class. Raise the places first if one is full.';

type EntryId = Id<'trainingWaitlistEntries'>;

const REFUSAL_CODES: readonly (TrainingWaitlistCode | 'alreadyRegistered' | 'classPaymentOpen')[] =
  [
    'alreadyRegistered',
    'classPaymentOpen',
    'noFreePlace',
    'notWaiting',
    'notNext',
    'noUpcomingClass',
    'accountGone',
    'classGone',
  ];

interface WaitingRow {
  trainingWaitlistEntryId: EntryId;
  name: string;
  canPromote: boolean;
  hasPlace: boolean;
  classId?: Id<'trainingClasses'>;
  classDate?: string;
  skipped?: 'accountGone' | 'alreadyRegistered';
}

/** Every row carries Promote, dimmed unless it is the next to be given a place, so every row keeps its height as the list answers. */
@Component({
  selector: 'app-training-waitlist',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmBadge,
    HlmCard,
    HlmSkeleton,
    HlmSpinner,
    HlmTableImports,
    NgIcon,
    NgTemplateOutlet,
    OfflineLine,
    PayBillLine,
    SupportContact,
  ],
  providers: [provideIcons({ lucideCircleArrowUp })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      id="waitlist"
      aria-labelledby="waitlist-heading"
      hlmCard
      size="bare"
      class="mt-4 overflow-hidden md:mt-6"
    >
      <div
        class="flex min-h-13 items-center justify-between gap-x-3 border-b border-border px-4 py-3 md:px-5"
      >
        <h2 id="waitlist-heading" tabindex="-1" class="font-semibold focus:outline-none">
          Waitlist
        </h2>
        @if (waitingCount() > 0) {
          <p data-slot="waitlist-count" class="text-sm text-muted-foreground tabular-nums">
            {{ waitingCount() }} waiting
          </p>
        }
      </div>
      @if (result(); as result) {
        <div class="border-b border-border px-4 py-3 md:px-5">
          @if (result.kind === 'offline') {
            <app-admin-offline-alert #resultAlert [description]="result.description" />
          } @else {
            <app-admin-alert
              #resultAlert
              [kind]="result.kind === 'promoted' ? 'success' : 'error'"
              [title]="result.text.title"
              [description]="result.text.description"
            >
              <app-pay-bill-line [text]="result.text" />
            </app-admin-alert>
            @if (result.kind === 'refused' && result.supportSettles) {
              <app-support-contact class="mt-3" />
            }
          }
        </div>
      }
      <div class="px-4 md:px-5">
        @if (failed()) {
          <div class="py-4">
            <app-admin-alert
              kind="error"
              title="The waitlist could not be loaded."
              description="Check your connection and try again."
              ><a
                [href]="retryHref()"
                class="font-medium underline underline-offset-4 pointer-coarse:min-h-11"
                >Try again</a
              ></app-admin-alert
            >
          </div>
        } @else if (rows(); as rows) {
          @if (rows.length > 0) {
            @if (mayPromote()) {
              <p
                id="promote-hint"
                data-slot="promote-hint"
                class="py-3 text-sm text-muted-foreground"
              >
                {{ promoteHint }}
              </p>
            }
            <ng-template #detailLine let-row>
              <span
                data-slot="waiting-detail"
                class="block text-xs font-normal text-muted-foreground"
              >
                @if (row.classDate; as classDate) {
                  <span data-slot="waiting-class">For {{ classDay(classDate) }}</span>
                }
                @if (row.classDate && row.guardian) {
                  ·
                }
                @if (row.guardian; as guardian) {
                  <span data-slot="waiting-guardian">Guardian: {{ guardianLine(guardian) }}</span>
                }
              </span>
            </ng-template>
            <div hlmTableContainer [attr.aria-label]="'Waitlist of ' + trainingName()">
              <table hlmTable>
                <caption hlmCaption class="sr-only">
                  Waitlist of
                  {{
                    trainingName()
                  }}
                </caption>
                <thead hlmTHead>
                  <tr hlmTr>
                    <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                      Position
                    </th>
                    <th hlmTh scope="col" class="text-start sm:hidden">Name</th>
                    <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                      Waiting for
                    </th>
                    <th
                      hlmTh
                      scope="col"
                      class="text-end whitespace-nowrap sm:text-start"
                      [class]="shrunk"
                    >
                      Joined
                    </th>
                    <th hlmTh scope="col" class="text-start max-sm:hidden">Name</th>
                    @if (mayPromote()) {
                      <th hlmTh scope="col" [class]="pinnedCell + ' ' + shrunk" class="text-end">
                        <span class="sr-only">Promote</span>
                      </th>
                    }
                  </tr>
                </thead>
                <tbody hlmTBody>
                  @for (row of rows; track row.trainingWaitlistEntryId; let index = $index) {
                    @let hasDetail = row.classDate !== undefined || row.guardian !== undefined;
                    @let detailBelow = mayPromote() && hasDetail;
                    <tr hlmTr data-slot="waiting" [class]="detailBelow ? rowAboveDetail : ''">
                      <td hlmTd class="tabular-nums" [class]="detailBelow ? cellAboveDetail : ''">
                        {{ index + 1 }}
                      </td>
                      <ng-template #nameCell let-hide let-aboveDetail="aboveDetail">
                        <th
                          hlmTh
                          scope="row"
                          class="text-start whitespace-nowrap"
                          [class]="aboveDetail ? hide + ' ' + nameCellAboveDetail : hide"
                        >
                          {{ row.name }}
                          @if (aboveDetail) {
                            <span class="sr-only">{{ detailText(row) }}</span>
                          } @else if (hasDetail) {
                            <ng-container
                              *ngTemplateOutlet="detailLine; context: { $implicit: row }"
                            />
                          }
                        </th>
                      </ng-template>
                      <ng-container
                        *ngTemplateOutlet="
                          nameCell;
                          context: { $implicit: 'sm:hidden', aboveDetail: false }
                        "
                      />
                      <td
                        hlmTd
                        class="whitespace-nowrap"
                        [class]="detailBelow ? cellAboveDetail : ''"
                      >
                        <span
                          hlmBadge
                          variant="secondary"
                          data-slot="waiting-kind"
                          class="sm:align-top"
                          >{{ row.classDate === undefined ? 'Series' : 'This class' }}</span
                        >
                      </td>
                      <td
                        hlmTd
                        class="text-end whitespace-nowrap sm:text-start"
                        [class]="detailBelow ? cellAboveDetail : ''"
                      >
                        {{ day(row.requestedAt) }}
                      </td>
                      <ng-container
                        *ngTemplateOutlet="
                          nameCell;
                          context: { $implicit: 'max-sm:hidden', aboveDetail: detailBelow }
                        "
                      />
                      @if (mayPromote()) {
                        <td
                          hlmTd
                          [class]="pinnedCell"
                          class="text-end"
                          [attr.rowspan]="detailBelow ? 2 : null"
                        >
                          <button
                            type="button"
                            data-slot="button"
                            [class]="promoteButtonClasses"
                            [class.opacity-50]="
                              !row.canPromote || (!online() && promoting() === null)
                            "
                            [attr.aria-disabled]="
                              !row.canPromote || promoting() !== null || !online() ? 'true' : null
                            "
                            aria-describedby="promote-hint"
                            (click)="promote(row)"
                          >
                            @if (promoting() === row.trainingWaitlistEntryId) {
                              <hlm-spinner data-icon="inline-start" /><span class="max-sm:sr-only"
                                >Promoting…</span
                              ><span class="sr-only"> {{ row.name }}</span>
                            } @else {
                              <ng-icon
                                name="lucideCircleArrowUp"
                                data-icon="inline-start"
                                aria-hidden="true"
                              /><span class="max-sm:sr-only">Promote</span
                              ><span class="sr-only"> {{ row.name }}</span>
                            }
                          </button>
                        </td>
                      }
                    </tr>
                    @if (detailBelow) {
                      <tr hlmTr data-slot="detail-row" aria-hidden="true">
                        <td hlmTd colspan="4" [class]="detailCell">
                          <ng-container
                            *ngTemplateOutlet="detailLine; context: { $implicit: row }"
                          />
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p data-slot="waitlist-empty" class="py-2 text-muted-foreground">
              {{ noOneWaiting }}
            </p>
          }
        } @else if (offline()) {
          <app-offline-line class="py-2" text="The waitlist shows when you're connected." />
        } @else {
          <p role="status" class="sr-only">Loading the waitlist.</p>
          @if (waitingCount() === 0) {
            <div aria-hidden="true" class="py-2">
              <div hlmSkeleton class="h-lh w-56 max-w-full rounded-md"></div>
            </div>
          } @else {
            @if (mayPromote()) {
              <p aria-hidden="true" class="py-3 text-sm text-muted-foreground">
                {{ promoteHint }}
              </p>
            }
            <div aria-hidden="true">
              <table hlmTable>
                <thead hlmTHead>
                  <tr hlmTr>
                    <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                      Position
                    </th>
                    <th hlmTh scope="col" class="text-start sm:hidden">Name</th>
                    <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                      Waiting for
                    </th>
                    <th
                      hlmTh
                      scope="col"
                      class="text-end whitespace-nowrap sm:text-start"
                      [class]="shrunk"
                    >
                      Joined
                    </th>
                    <th hlmTh scope="col" class="text-start max-sm:hidden">Name</th>
                    @if (mayPromote()) {
                      <th
                        hlmTh
                        scope="col"
                        [class]="pinnedSkeletonCell + ' ' + shrunk"
                        class="text-end"
                      ></th>
                    }
                  </tr>
                </thead>
                <tbody hlmTBody>
                  @for (row of skeletonRows(); track row) {
                    <tr hlmTr>
                      <td hlmTd><div hlmSkeleton class="h-4 w-4 rounded-md"></div></td>
                      <ng-template #skeletonNameCell let-hide>
                        <th hlmTh scope="row" [class]="hide">
                          <div hlmSkeleton class="h-4 w-full max-w-40 rounded-md"></div>
                        </th>
                      </ng-template>
                      <ng-container
                        *ngTemplateOutlet="skeletonNameCell; context: { $implicit: 'sm:hidden' }"
                      />
                      <td hlmTd><div hlmSkeleton class="h-4 w-14 rounded-md"></div></td>
                      <td hlmTd class="text-end sm:text-start">
                        <div hlmSkeleton class="ms-auto h-4 w-20 rounded-md sm:ms-0"></div>
                      </td>
                      <ng-container
                        *ngTemplateOutlet="
                          skeletonNameCell;
                          context: { $implicit: 'max-sm:hidden' }
                        "
                      />
                      @if (mayPromote()) {
                        <td hlmTd [class]="pinnedSkeletonCell" class="text-end">
                          <div
                            hlmSkeleton
                            class="ms-auto h-9 w-11 rounded-lg pointer-coarse:h-11 sm:w-24"
                          ></div>
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </div>
      <p role="status" class="sr-only">{{ promoting() ? 'Giving the places.' : '' }}</p>
    </section>
  `,
})
export class TrainingWaitlist {
  readonly trainingId = input.required<Id<'trainings'>>();
  readonly trainingName = input.required<string>();
  readonly retryHref = input.required<string>();
  readonly paymentsViewer = input.required<PaymentsViewer>();
  /** `false` for a coach, who sees who is waiting and gives no place. */
  readonly mayPromote = input.required<boolean>();
  /** The entries that wait, known before the list answers, so its skeleton takes the room of the rows. */
  readonly waitlistCount = input.required<number>();

  private readonly list = injectQuery(api.trainingWaitlist.listForTraining, () => ({
    trainingId: this.trainingId(),
  }));
  private readonly promoteEntry = injectMutation(api.trainingWaitlist.promote);

  protected readonly promoteButtonClasses = ICON_ONLY_BELOW_SM_OUTLINE_BUTTON;
  protected readonly pinnedCell = PINNED_CELL;
  protected readonly pinnedSkeletonCell = PINNED_SKELETON_CELL;
  protected readonly shrunk = SHRUNK_COLUMN;
  protected readonly rowAboveDetail = ROW_ABOVE_DETAIL;
  protected readonly cellAboveDetail = CELL_ABOVE_DETAIL;
  protected readonly nameCellAboveDetail = NAME_CELL_ABOVE_DETAIL;
  protected readonly detailCell = DETAIL_CELL;
  protected readonly day = formatDay;
  protected readonly classDay = shortDay;
  protected readonly noOneWaiting = NO_ONE_WAITING_FOR_SERIES;
  protected readonly promoteHint = PROMOTE_HINT;
  protected readonly rows = this.list.value;
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly waitingCount = computed(() => this.rows()?.length ?? this.waitlistCount());
  protected readonly skeletonRows = computed(() =>
    Array.from({ length: this.waitlistCount() }, (_, index) => index),
  );
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.list]);

  private readonly resultAlert = viewChild<AdminAlert | AdminOfflineAlert>('resultAlert');

  private readonly promotion = injectWaitlistPromotion<EntryId>({
    send: (trainingWaitlistEntryId) => this.promoteEntry.run({ trainingWaitlistEntryId }),
    refusalCodes: REFUSAL_CODES,
    resultAlert: this.resultAlert,
    headingSelector: 'h2',
    paymentsViewer: this.paymentsViewer,
  });
  protected readonly online = this.promotion.online;
  protected readonly promoting = this.promotion.promoting;
  protected readonly result = this.promotion.result;
  protected readonly guardianLine = guardianLine;

  protected detailText(row: { classDate?: string; guardian?: Guardian }): string {
    return [
      row.classDate === undefined ? null : `For ${shortDay(row.classDate)}`,
      row.guardian === undefined ? null : `Guardian: ${guardianLine(row.guardian)}`,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  }

  protected promote(row: WaitingRow): Promise<void> {
    const registeredFor =
      row.classDate === undefined ? 'every class' : trainingClassDate(row.classDate);
    return this.promotion.promote({
      entryId: row.trainingWaitlistEntryId,
      name: row.name,
      blocked: row.canPromote ? undefined : this.blockedReason(row),
      promotedDescription: () => `Registered for ${registeredFor} of ${this.trainingName()}.`,
    });
  }

  private blockedReason(row: WaitingRow): string {
    if (row.skipped === 'accountGone') return TRAINING_WAITLIST_MESSAGES.accountGone;
    if (row.skipped === 'alreadyRegistered') return TRAINING_WAITLIST_MESSAGES.alreadyHolds;
    if (row.hasPlace) return TRAINING_WAITLIST_MESSAGES.notNext;
    return row.classDate === undefined
      ? TRAINING_WAITLIST_MESSAGES.noFreePlace
      : TRAINING_WAITLIST_MESSAGES.noFreePlaceInClass;
  }
}
