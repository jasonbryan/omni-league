import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  viewChildren,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { ProgramType } from '../../../../convex/lib/programs';
import type { ShownProgramStatus } from '../../../../convex/lib/programStatus';
import { sportName, sportSegment } from '../../../../convex/lib/sports';
import { injectNow } from '../../core/now';
import { OUTLINE_BUTTON } from '../../ui/button/button-classes';
import { HlmSelectImports } from '../../ui/select';
import { HlmSkeleton } from '../../ui/skeleton';
import {
  NO_PROGRAM_FILTERS,
  filterPrograms,
  filterQueryString,
  statusChoicesOf,
  type FilterOption,
  type FilteredPrograms,
  type ProgramFacts,
} from './program-filters';

/** The filters in the address, applied to a tab's programs, all of one type. */
export function injectProgramFilters<T extends ProgramFacts>(
  type: ProgramType,
  rows: () => readonly T[] | undefined,
): { view: Signal<FilteredPrograms<T> | undefined>; queryString: Signal<string> } {
  const route = inject(ActivatedRoute);
  const queryParams = toSignal(route.queryParamMap, { requireSync: true });
  const now = injectNow();
  const params = computed(() => ({
    status: queryParams().get('status'),
    sport: queryParams().get('sport'),
    location: queryParams().get('location'),
  }));
  return {
    view: computed(() => {
      const programs = rows();
      return programs && filterPrograms(type, programs, params(), now());
    }),
    queryString: computed(() => filterQueryString(params())),
  };
}

const CHIP =
  'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap pointer-coarse:min-h-11';
// Windows contrast themes replace the border and fill colours, so the current chip is also thicker.
const CURRENT_CHIP = `${CHIP} border-primary bg-accent text-accent-foreground forced-colors:border-[3px]`;
const OTHER_CHIP = `${CHIP} border-border hover:bg-muted`;

const EVERY = 'all';

const BAR = 'flex flex-col gap-3 border-b border-border px-4 py-3 md:px-5';
const CHIP_ROW = 'flex flex-wrap gap-2';
const SELECT_ROW = 'flex flex-col gap-2 sm:flex-row';

// The chips' widths, so the placeholders wrap onto the same number of lines.
const ALL_CHIP_WIDTH = 'w-16';
const CHIP_WIDTHS: Readonly<Record<ShownProgramStatus, string>> = {
  draft: 'w-20',
  published: 'w-28',
  inProgress: 'w-32',
  ended: 'w-20',
  archived: 'w-28',
};

type SelectName = 'sport' | 'location';

/** Sized for a bar with both selects: which of them a list offers is known only once it arrives. */
@Component({
  selector: 'app-program-filter-bar-skeleton',
  imports: [HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', 'aria-hidden': 'true' },
  template: `
    <div [class]="barClass">
      <div [class]="chipRow">
        @for (width of chipWidths(); track $index) {
          <div hlmSkeleton class="h-9 rounded-full pointer-coarse:h-11" [class]="width"></div>
        }
      </div>
      <div [class]="selectRow">
        <div hlmSkeleton class="h-9 rounded-lg pointer-coarse:h-11 sm:w-64"></div>
        <div hlmSkeleton class="h-9 rounded-lg pointer-coarse:h-11 sm:w-64"></div>
      </div>
    </div>
  `,
})
export class ProgramFilterBarSkeleton {
  readonly programType = input.required<ProgramType>();

  protected readonly barClass = BAR;
  protected readonly chipRow = CHIP_ROW;
  protected readonly selectRow = SELECT_ROW;
  protected readonly chipWidths = computed(() => [
    ALL_CHIP_WIDTH,
    ...statusChoicesOf(this.programType()).map(({ status }) => CHIP_WIDTHS[status]),
  ]);
}

@Component({
  selector: 'app-program-filter-bar',
  imports: [HlmSelectImports, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div [class]="barClass">
      <nav aria-label="Status">
        <ul role="list" [class]="chipRow">
          @for (chip of chips(); track chip.param) {
            <li>
              <a
                #chipLink
                [routerLink]="[]"
                [queryParams]="chip.query"
                queryParamsHandling="merge"
                preserveFragment
                [attr.aria-current]="chip.current ? 'page' : null"
                [class]="chip.current ? currentChip : otherChip"
                >{{ chip.label }}
                <span class="tabular-nums" [class.text-muted-foreground]="!chip.current"
                  >{{ chip.count }}<span class="sr-only"> {{ chip.noun }}</span></span
                ></a
              >
            </li>
          }
        </ul>
      </nav>
      @if (selects().length > 0) {
        <div [class]="selectRow">
          @for (select of selects(); track select.name) {
            <div class="min-w-0 sm:w-64">
              <label [for]="'filter-' + select.name" class="sr-only">{{ select.label }}</label>
              <hlm-select
                [value]="select.value"
                [itemToString]="select.text"
                (valueChange)="choose(select.name, $event)"
              >
                <button
                  type="button"
                  brnSelectTrigger
                  hlmSelectTrigger
                  [id]="'filter-' + select.name"
                >
                  <span hlmSelectValue></span>
                </button>
                <hlm-select-content *hlmSelectPortal>
                  @for (option of select.options; track option.value) {
                    <hlm-select-item [value]="option.value">{{ option.label }}</hlm-select-item>
                  }
                </hlm-select-content>
              </hlm-select>
            </div>
          }
        </div>
      }
    </div>
    @if (view().matching.length === 0) {
      <div class="flex flex-col items-center gap-4 px-6 py-10 text-center">
        @if (view().isSet) {
          <p class="font-medium">No {{ noun().many }} match these filters.</p>
          <a
            [routerLink]="[]"
            [queryParams]="cleared"
            queryParamsHandling="merge"
            preserveFragment
            data-slot="button"
            [class]="outlineButton"
            (click)="focusChip($event, undefined)"
            >Clear filters</a
          >
        } @else {
          <p class="font-medium">No current {{ noun().many }}.</p>
          <a
            [routerLink]="[]"
            [queryParams]="onlyArchived"
            queryParamsHandling="merge"
            preserveFragment
            data-slot="button"
            [class]="outlineButton"
            (click)="focusChip($event, 'archived')"
            >Show archived {{ noun().many }}</a
          >
        }
      </div>
    }
    <p role="status" class="sr-only">{{ announcement() }}</p>
  `,
})
export class ProgramFilterBar {
  readonly view = input.required<FilteredPrograms<unknown>>();
  readonly noun = input.required<{ one: string; many: string }>();

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly chipLinks = viewChildren<ElementRef<HTMLAnchorElement>>('chipLink');

  protected readonly barClass = BAR;
  protected readonly chipRow = CHIP_ROW;
  protected readonly selectRow = SELECT_ROW;
  protected readonly currentChip = CURRENT_CHIP;
  protected readonly otherChip = OTHER_CHIP;
  protected readonly outlineButton = OUTLINE_BUTTON;
  protected readonly cleared = NO_PROGRAM_FILTERS;
  protected readonly onlyArchived = { status: 'archived' };

  protected readonly chips = computed(() => {
    const { status, statusChoices, counts } = this.view();
    const { one, many } = this.noun();
    return [
      { status: undefined, param: null, label: 'All', count: counts.all },
      ...statusChoices.map((choice) => ({ ...choice, count: counts[choice.status] })),
    ].map((chip) => ({
      ...chip,
      query: { status: chip.param },
      current: chip.status === status,
      noun: chip.count === 1 ? one : many,
    }));
  });

  protected readonly selects = computed(() => {
    const { sport, sportOptions, location, locationOptions } = this.view();
    const select = (
      name: SelectName,
      label: string,
      every: string,
      value: string | undefined,
      offered: readonly FilterOption[],
    ) => {
      const options = [{ value: EVERY, label: every }, ...offered];
      return {
        name,
        label,
        options,
        value: value ?? EVERY,
        text: (key: string) => options.find((option) => option.value === key)?.label ?? '',
      };
    };
    return [
      ...(sportOptions.length > 0
        ? [select('sport', 'Sport', 'All sports', sport && sportSegment(sport), sportOptions)]
        : []),
      ...(locationOptions.length > 0
        ? [select('location', 'Location', 'All locations', location, locationOptions)]
        : []),
    ];
  });

  private readonly filterKey = computed(() => {
    const { status, sport, location } = this.view();
    return `${status} ${sport} ${location}`;
  });
  // Silent on arrival: only a change of filters is announced.
  private readonly filtersChanged = linkedSignal<string, boolean>({
    source: this.filterKey,
    computation: (key, previous) =>
      previous !== undefined && (previous.value || previous.source !== key),
  });

  protected readonly announcement = computed(() => {
    if (!this.filtersChanged()) return '';
    const { status, statusChoices, sport, location, locationOptions, matching } = this.view();
    const chosen = [
      statusChoices.find((choice) => choice.status === status)?.label ?? 'All',
      sport && sportName(sport),
      locationOptions.find((option) => option.value === location)?.label,
    ].filter(Boolean);
    const { one, many } = this.noun();
    const count = matching.length;
    return `Showing ${count} ${count === 1 ? one : many}: ${chosen.join(', ')}.`;
  });

  protected choose(name: SelectName, value: unknown): void {
    if (typeof value !== 'string') return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [name]: value === EVERY ? null : value },
      queryParamsHandling: 'merge',
      preserveFragment: true,
    });
  }

  /** The link in an empty list leaves with it, so focus goes to the chip it chose, which stays. */
  protected focusChip(event: MouseEvent, status: ShownProgramStatus | undefined): void {
    const plain =
      event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    if (!plain) return;
    const index = this.chips().findIndex((chip) => chip.status === status);
    this.chipLinks()[index]?.nativeElement.focus();
  }
}
