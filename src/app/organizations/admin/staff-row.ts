import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronRight, lucideMail } from '@ng-icons/lucide';

/** One person of the staff, or one invite. The whole row is the control that opens its panel. */
@Component({
  selector: 'app-staff-row',
  imports: [NgIcon],
  providers: [provideIcons({ lucideChevronRight, lucideMail })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <button
      type="button"
      aria-haspopup="dialog"
      class="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-start -outline-offset-2! hover:bg-muted md:px-5"
      [attr.data-row]="rowId()"
      (click)="opened.emit()"
    >
      <span
        aria-hidden="true"
        class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground"
      >
        @if (initials(); as initials) {
          {{ initials }}
        } @else {
          <ng-icon name="lucideMail" class="text-base" />
        }
      </span>
      <span
        class="min-w-0 flex-1 text-sm text-muted-foreground md:flex md:items-center md:justify-between md:gap-6"
      >
        <span class="block min-w-0">
          <span
            data-slot="row-title"
            class="block text-base font-medium text-foreground wrap-anywhere"
            >{{ heading() }}
            @if (isYou()) {
              <span class="text-sm font-normal text-muted-foreground">(you)</span>
            }
          </span>
          &ngsp;
          <span
            data-slot="row-detail"
            class="block wrap-anywhere"
            [class.text-destructive]="isDetailBad()"
            >{{ detail() }}</span
          >
        </span>
        &ngsp;
        <span
          data-slot="row-summary"
          class="block wrap-anywhere md:max-w-1/2 md:text-end md:text-balance"
          >{{ summary() }}</span
        >
      </span>
      <ng-icon
        name="lucideChevronRight"
        class="shrink-0 text-base text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  `,
})
export class StaffRow {
  readonly rowId = input.required<string>();
  readonly heading = input.required<string>();
  readonly detail = input.required<string>();
  readonly summary = input.required<string>();
  /** A row with none shows an envelope. */
  readonly initials = input<string>();
  readonly isYou = input(false);
  readonly isDetailBad = input(false);
  readonly opened = output();
}
