import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleArrowUp } from '@ng-icons/lucide';
import type { Id } from '../../../../convex/_generated/dataModel';
import { CAMP_WAITLIST_MESSAGES, type CampWaitlistCode } from '../../../../convex/lib/campWaitlist';
import { api, injectMutation, injectQuery } from '../../core/data/convex';
import { OfflineLine } from '../../offline/offline-line';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmSpinner } from '../../ui/spinner';
import { HlmTableImports } from '../../ui/table';
import { AdminAlert } from './admin-alert';
import { AdminOfflineAlert } from './admin-offline-alert';
import { ICON_ONLY_BELOW_SM_OUTLINE_BUTTON } from './button-classes';
import { guardianLine } from './guardian-line';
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

export const NO_ONE_WAITING = 'No one is waiting.';

type EntryId = Id<'campWaitlistEntries'>;

const REFUSAL_CODES: readonly CampWaitlistCode[] = ['noFreePlace', 'notWaiting', 'notNext'];

@Component({
  selector: 'app-camp-waitlist',
  imports: [
    AdminAlert,
    AdminOfflineAlert,
    HlmSkeleton,
    HlmSpinner,
    HlmTableImports,
    NgIcon,
    NgTemplateOutlet,
    OfflineLine,
    PayBillLine,
  ],
  providers: [provideIcons({ lucideCircleArrowUp })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <h4 tabindex="-1" class="mb-2 text-sm font-semibold focus:outline-none">Waitlist</h4>
    @if (result(); as result) {
      <div class="mb-3">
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
        }
      </div>
    }
    @if (failed()) {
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
    } @else if (rows(); as rows) {
      @if (rows.length > 0) {
        @if (mayPromote() && !hasFreePlace()) {
          <p data-slot="waitlist-note" class="mb-2 text-sm text-muted-foreground">
            {{ noFreePlace }}
          </p>
        }
        <ng-template #guardianText let-guardian>
          <span
            data-slot="waitlist-guardian"
            class="block text-xs font-normal text-muted-foreground"
            >Guardian: {{ guardianLine(guardian) }}</span
          >
        </ng-template>
        <div hlmTableContainer [attr.aria-label]="'Waitlist of ' + sessionName()">
          <table hlmTable>
            <caption hlmCaption class="sr-only">
              Waitlist of
              {{
                sessionName()
              }}
            </caption>
            <thead hlmTHead>
              <tr hlmTr>
                <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                  Position
                </th>
                <th hlmTh scope="col" class="text-start sm:hidden">Name</th>
                <th
                  hlmTh
                  scope="col"
                  class="text-end whitespace-nowrap sm:text-start"
                  [class]="shrunk"
                >
                  Joined
                </th>
                <th hlmTh scope="col" class="text-start max-sm:hidden">Name</th>
                @if (offersPlace()) {
                  <th hlmTh scope="col" [class]="pinnedCell + ' ' + shrunk" class="text-end">
                    <span class="sr-only">Promote</span>
                  </th>
                }
              </tr>
            </thead>
            <tbody hlmTBody>
              @for (
                row of rows;
                track row.campWaitlistEntryId;
                let first = $first;
                let index = $index
              ) {
                @let detailBelow = offersPlace() && row.guardian !== undefined;
                <tr hlmTr [class]="detailBelow ? rowAboveDetail : ''">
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
                      @if (row.guardian; as guardian) {
                        @if (aboveDetail) {
                          <span class="sr-only">Guardian: {{ guardianLine(guardian) }}</span>
                        } @else {
                          <ng-container
                            *ngTemplateOutlet="guardianText; context: { $implicit: guardian }"
                          />
                        }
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
                  @if (offersPlace()) {
                    <td
                      hlmTd
                      [class]="pinnedCell"
                      class="text-end"
                      [attr.rowspan]="detailBelow ? 2 : null"
                    >
                      @if (first) {
                        <button
                          type="button"
                          data-slot="button"
                          [class]="promoteButtonClasses"
                          [class.opacity-50]="!online() && promoting() === null"
                          [attr.aria-disabled]="promoting() !== null || !online() ? 'true' : null"
                          (click)="promote(row)"
                        >
                          @if (promoting() === row.campWaitlistEntryId) {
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
                      }
                    </td>
                  }
                </tr>
                @if (detailBelow) {
                  <tr hlmTr data-slot="detail-row" aria-hidden="true">
                    <td hlmTd colspan="3" [class]="detailCell">
                      <ng-container
                        *ngTemplateOutlet="guardianText; context: { $implicit: row.guardian }"
                      />
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p data-slot="waitlist-empty" class="py-2 text-muted-foreground">{{ noOneWaiting }}</p>
      }
    } @else if (offline()) {
      <app-offline-line class="py-2" text="The waitlist shows when you're connected." />
    } @else {
      <p role="status" class="sr-only">Loading the waitlist.</p>
      @if (skeletonRows().length === 0) {
        <div aria-hidden="true" class="py-2">
          <div hlmSkeleton class="h-lh w-40 max-w-full rounded-md"></div>
        </div>
      } @else {
        @if (mayPromote() && !hasFreePlace()) {
          <p aria-hidden="true" class="mb-2 text-sm text-muted-foreground">{{ noFreePlace }}</p>
        }
        <div aria-hidden="true">
          <table hlmTable>
            <caption hlmCaption class="sr-only">
              Waitlist of
              {{
                sessionName()
              }}
            </caption>
            <thead hlmTHead>
              <tr hlmTr>
                <th hlmTh scope="col" class="text-start whitespace-nowrap" [class]="shrunk">
                  Position
                </th>
                <th hlmTh scope="col" class="text-start sm:hidden">Name</th>
                <th
                  hlmTh
                  scope="col"
                  class="text-end whitespace-nowrap sm:text-start"
                  [class]="shrunk"
                >
                  Joined
                </th>
                <th hlmTh scope="col" class="text-start max-sm:hidden">Name</th>
                @if (offersPlace()) {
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
              @for (row of skeletonRows(); track row; let first = $first) {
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
                  <td hlmTd class="text-end sm:text-start">
                    <div hlmSkeleton class="ms-auto h-4 w-20 rounded-md sm:ms-0"></div>
                  </td>
                  <ng-container
                    *ngTemplateOutlet="skeletonNameCell; context: { $implicit: 'max-sm:hidden' }"
                  />
                  @if (offersPlace()) {
                    <td hlmTd [class]="pinnedSkeletonCell" class="text-end">
                      @if (first) {
                        <div
                          hlmSkeleton
                          class="ms-auto h-9 w-11 rounded-lg pointer-coarse:h-11 sm:w-24"
                        ></div>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
    <p role="status" class="sr-only">{{ promoting() ? 'Giving the place.' : '' }}</p>
  `,
})
export class CampWaitlist {
  readonly sessionId = input.required<Id<'campSessions'>>();
  readonly sessionName = input.required<string>();
  readonly freePlaces = input.required<number>();
  /** `false` for a coach, who sees who is waiting and gives no place. */
  readonly mayPromote = input.required<boolean>();
  /** So the skeleton takes the room the rows will. */
  readonly waitlistCount = input.required<number>();
  readonly retryHref = input.required<string>();
  readonly paymentsViewer = input.required<PaymentsViewer>();

  private readonly list = injectQuery(api.campWaitlist.listForSession, () => ({
    sessionId: this.sessionId(),
  }));
  private readonly promoteEntry = injectMutation(api.campWaitlist.promote);

  protected readonly promoteButtonClasses = ICON_ONLY_BELOW_SM_OUTLINE_BUTTON;
  protected readonly pinnedCell = PINNED_CELL;
  protected readonly pinnedSkeletonCell = PINNED_SKELETON_CELL;
  protected readonly shrunk = SHRUNK_COLUMN;
  protected readonly rowAboveDetail = ROW_ABOVE_DETAIL;
  protected readonly cellAboveDetail = CELL_ABOVE_DETAIL;
  protected readonly nameCellAboveDetail = NAME_CELL_ABOVE_DETAIL;
  protected readonly detailCell = DETAIL_CELL;
  protected readonly skeletonRows = computed(() =>
    Array.from({ length: this.waitlistCount() }, (_, index) => index),
  );
  protected readonly day = formatDay;
  protected readonly noOneWaiting = NO_ONE_WAITING;
  protected readonly noFreePlace = CAMP_WAITLIST_MESSAGES.noFreePlace;
  protected readonly rows = this.list.value;
  protected readonly failed = computed(() => this.list.error() !== undefined);
  protected readonly hasFreePlace = computed(() => this.freePlaces() > 0);
  protected readonly offersPlace = computed(() => this.mayPromote() && this.hasFreePlace());
  protected readonly offline = injectOfflineWithoutAnswer(() => [this.list]);

  private readonly resultAlert = viewChild<AdminAlert | AdminOfflineAlert>('resultAlert');

  private readonly promotion = injectWaitlistPromotion<EntryId>({
    send: (campWaitlistEntryId) => this.promoteEntry.run({ campWaitlistEntryId }),
    refusalCodes: REFUSAL_CODES,
    resultAlert: this.resultAlert,
    headingSelector: 'h4',
    paymentsViewer: this.paymentsViewer,
  });
  protected readonly online = this.promotion.online;
  protected readonly promoting = this.promotion.promoting;
  protected readonly result = this.promotion.result;
  protected readonly guardianLine = guardianLine;

  protected promote(row: { campWaitlistEntryId: EntryId; name: string }): Promise<void> {
    return this.promotion.promote({
      entryId: row.campWaitlistEntryId,
      name: row.name,
      promotedDescription: () => `Registered for ${this.sessionName()}.`,
    });
  }
}
