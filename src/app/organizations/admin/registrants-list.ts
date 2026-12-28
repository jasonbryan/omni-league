import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBanknote } from '@ng-icons/lucide';
import { OfflineLine } from '../../offline/offline-line';
import { HlmBadge } from '../../ui/badge';
import { HlmSkeleton } from '../../ui/skeleton';
import { HlmTableImports } from '../../ui/table';
import { AdminAlert } from './admin-alert';
import type { AlertText } from './alert-text';
import { OUTLINE_BUTTON } from './button-classes';
import { guardianLine } from './guardian-line';
import { formatDay } from './format-day';
import { RegistrantPayment, type RegistrantPaymentData } from './registrant-payment';

export const NO_REGISTRANTS_YET = 'No one has registered yet.';

export type RegistrantKind = 'series' | 'class';

export interface RegistrantRow {
  registrationId: string;
  name: string;
  kind?: RegistrantKind;
  guardian?: { name: string; email: string };
  registeredAt: number;
  payment?: RegistrantPaymentData;
}

/** As tall as the button that marks a price paid offline, so a row keeps its height as the list loads and as it is marked. */
const PAYMENT_CELL = 'flex min-h-9 items-center gap-3 pointer-coarse:min-h-11';

@Component({
  selector: 'app-registrants-list',
  imports: [
    AdminAlert,
    HlmBadge,
    HlmSkeleton,
    HlmTableImports,
    NgIcon,
    OfflineLine,
    RegistrantPayment,
  ],
  providers: [provideIcons({ lucideBanknote })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (marked(); as marked) {
      <app-admin-alert
        data-slot="registrant-marked"
        class="mb-3"
        kind="success"
        [title]="marked.title"
        [description]="marked.description"
      />
    }
    @if (failed()) {
      <app-admin-alert
        kind="error"
        title="The registrants could not be loaded."
        description="Check your connection and try again."
        ><a
          [href]="retryHref()"
          class="font-medium underline underline-offset-4 pointer-coarse:min-h-11"
          >Try again</a
        ></app-admin-alert
      >
    } @else if (rows(); as rows) {
      @if (rows.length > 0) {
        <div hlmTableContainer [attr.aria-label]="'Registrants of ' + subject()">
          <table hlmTable>
            <caption hlmCaption class="sr-only">
              Registrants of
              {{
                subject()
              }}
            </caption>
            <thead hlmTHead>
              <tr hlmTr>
                <th hlmTh scope="col" class="text-start">Name</th>
                @if (showKind()) {
                  <th hlmTh scope="col" class="text-start whitespace-nowrap">Registered for</th>
                }
                @if (showPayment()) {
                  <th hlmTh scope="col" class="text-start whitespace-nowrap">Payment</th>
                }
                <th hlmTh scope="col" class="text-end whitespace-nowrap">Registered</th>
              </tr>
            </thead>
            <tbody hlmTBody>
              @for (row of rows; track row.registrationId) {
                <tr hlmTr data-slot="registrant">
                  <th hlmTh scope="row" class="text-start whitespace-nowrap">
                    {{ row.name }}
                    @if (row.guardian; as guardian) {
                      <span
                        data-slot="registrant-guardian"
                        class="block text-xs font-normal text-muted-foreground"
                        >Guardian: {{ guardianLine(guardian) }}</span
                      >
                    }
                  </th>
                  @if (showKind()) {
                    <td hlmTd>
                      @if (row.kind; as kind) {
                        <span
                          hlmBadge
                          [variant]="kind === 'series' ? 'secondary' : 'outline'"
                          data-slot="registrant-kind"
                          >{{ kind === 'series' ? 'Series' : 'This class' }}</span
                        >
                      }
                    </td>
                  }
                  @if (showPayment()) {
                    <td hlmTd data-slot="registrant-payment" class="py-1">
                      <div [class]="paymentCell">
                        @if (row.payment; as payment) {
                          <app-registrant-payment [payment]="payment" />
                          @if (payment.state === 'due') {
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              data-slot="button"
                              [attr.data-mark-offline-registration-id]="row.registrationId"
                              [class]="outlineButton"
                              (click)="markOffline.emit(row)"
                            >
                              <ng-icon
                                name="lucideBanknote"
                                data-icon="inline-start"
                                aria-hidden="true"
                              />Mark paid offline<span class="sr-only"> for {{ row.name }}</span>
                            </button>
                          }
                        } @else if (row.kind && row.kind === unpricedKind()) {
                          <span class="whitespace-nowrap text-muted-foreground">No price</span>
                        }
                      </div>
                    </td>
                  }
                  <td hlmTd class="text-end whitespace-nowrap">{{ day(row.registeredAt) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p data-slot="registrants-empty" class="py-2 text-muted-foreground">
          {{ noRegistrants }}
        </p>
      }
    } @else if (offline()) {
      <app-offline-line class="py-2" text="The registrants show when you're connected." />
    } @else {
      <p role="status" class="sr-only">Loading the registrants.</p>
      @if (skeletonRows().length === 0) {
        <div aria-hidden="true" class="py-2">
          <div hlmSkeleton class="h-lh w-56 max-w-full rounded-md"></div>
        </div>
      } @else {
        <div aria-hidden="true" class="overflow-hidden">
          <table hlmTable>
            <caption hlmCaption class="sr-only">
              Registrants of
              {{
                subject()
              }}
            </caption>
            <thead hlmTHead>
              <tr hlmTr>
                <th hlmTh scope="col" class="text-start">Name</th>
                @if (showKind()) {
                  <th hlmTh scope="col" class="text-start whitespace-nowrap">Registered for</th>
                }
                @if (showPayment()) {
                  <th hlmTh scope="col" class="text-start whitespace-nowrap">Payment</th>
                }
                <th hlmTh scope="col" class="text-end whitespace-nowrap">Registered</th>
              </tr>
            </thead>
            <tbody hlmTBody>
              @for (row of skeletonRows(); track row) {
                <tr hlmTr>
                  <th hlmTh scope="row">
                    <div hlmSkeleton class="h-4 w-full max-w-40 rounded-md"></div>
                  </th>
                  @if (showKind()) {
                    <td hlmTd>
                      <div hlmSkeleton class="h-4 w-16 rounded-md"></div>
                    </td>
                  }
                  @if (showPayment()) {
                    <td hlmTd class="py-1">
                      <div [class]="paymentCell">
                        <div hlmSkeleton class="h-4 w-24 rounded-md"></div>
                      </div>
                    </td>
                  }
                  <td hlmTd class="text-end">
                    <div hlmSkeleton class="ms-auto h-4 w-20 rounded-md"></div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class RegistrantsList {
  /** `undefined` until the list answers. */
  readonly rows = input.required<readonly RegistrantRow[] | undefined>();
  readonly failed = input.required<boolean>();
  readonly offline = input(false);
  readonly subject = input.required<string>();
  readonly retryHref = input.required<string>();
  readonly showKind = input(false);
  /** Set where a place in the list has a price. */
  readonly showPayment = input(false);
  /** The kind of place with no price, in a list where the other kind has one. */
  readonly unpricedKind = input<RegistrantKind | null>(null);
  /** So the skeleton takes the room the rows will. */
  readonly registeredCount = input.required<number>();
  /** Says that a registrant of this list was marked paid offline. */
  readonly marked = input<AlertText | null>(null);
  /** The registrant whose price is to be marked paid offline. */
  readonly markOffline = output<RegistrantRow>();

  protected readonly paymentCell = PAYMENT_CELL;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly skeletonRows = computed(() =>
    Array.from({ length: this.registeredCount() }, (_, index) => index),
  );
  protected readonly day = formatDay;
  protected readonly noRegistrants = NO_REGISTRANTS_YET;

  protected readonly guardianLine = guardianLine;
}
