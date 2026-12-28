import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HlmCard } from '../ui/card';
import { HlmSkeleton } from '../ui/skeleton';
import { UNSEEN_OPEN_SEASON_COUNT } from './open-seasons-seen';
import { OPEN_SEASONS_INTRO } from './season-status';

const BAR = 'block rounded-md';

@Component({
  selector: 'app-organization-rows-skeleton',
  imports: [HlmCard, HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (kind() === 'league') {
      <div hlmCard size="bare" class="divide-y divide-border">
        @for (row of rows(); track row) {
          <div class="flex flex-col gap-2 px-4 py-4 md:px-5">
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-1/2"></span>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-4 w-1/3"></span>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-4 w-2/3"></span>
          </div>
        }
      </div>
    } @else {
      <div class="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        @for (row of rows(); track row) {
          <div class="flex flex-col gap-2">
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-1/2"></span>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-4 w-2/3"></span>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-3 w-1/4"></span>
          </div>
        }
      </div>
    }
  `,
})
export class OrganizationRowsSkeleton {
  readonly kind = input.required<'league' | 'location'>();

  protected readonly rows = computed(() => (this.kind() === 'league' ? [1, 2, 3] : [1, 2]));
}

@Component({
  selector: 'app-open-seasons-skeleton',
  imports: [HlmCard, HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (count() === 0) {
      <div hlmSkeleton class="${BAR} mt-1 w-fit text-sm">
        <span aria-hidden="true" class="invisible">{{ noOpenText() }}</span>
      </div>
    } @else {
      <div hlmSkeleton class="${BAR} mt-1 w-fit text-sm">
        <span aria-hidden="true" class="invisible">{{ intro }}</span>
      </div>
      <div class="mt-5 grid gap-4 md:mt-6 md:grid-cols-2 lg:grid-cols-3">
        @for (card of cards(); track card) {
          <div hlmCard size="bare" class="flex flex-col p-5">
            <span hlmSkeleton aria-hidden="true" class="block h-5.5 w-28 rounded-full"></span>
            <div class="mt-3 flex h-7 items-center pointer-coarse:h-11">
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-6 w-3/4"></span>
            </div>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-1/3"></span>
            <div class="mt-4 space-y-2">
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-2/3"></span>
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-1/2"></span>
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-1/3"></span>
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-3/5"></span>
            </div>
            <div class="mt-auto pt-5">
              <div class="flex items-center justify-between gap-3 border-t border-border pt-4">
                <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-24"></span>
                <span
                  hlmSkeleton
                  aria-hidden="true"
                  class="${BAR} h-9 w-28 shrink-0 pointer-coarse:h-11"
                ></span>
              </div>
            </div>
          </div>
        }
      </div>
    }
  `,
})
export class OpenSeasonsSkeleton {
  readonly count = input(UNSEEN_OPEN_SEASON_COUNT);
  readonly noOpenText = input('');

  protected readonly cards = computed(() => Array.from({ length: this.count() }, (_, i) => i));
  protected readonly intro = OPEN_SEASONS_INTRO;
}

@Component({
  selector: 'app-organization-skeleton',
  imports: [HlmSkeleton, OpenSeasonsSkeleton, OrganizationRowsSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-testid': 'organization-skeleton', 'data-page-loading': '' },
  template: `
    <p role="status" class="sr-only">Loading the organization.</p>
    <div class="mx-auto w-full max-w-6xl px-4 pt-6 pb-5 md:px-8 md:pt-10 md:pb-6">
      <div class="flex flex-col gap-5 md:flex-row md:items-center md:justify-between md:gap-8">
        <div class="min-w-0 flex-1">
          <div class="flex items-start gap-3 md:items-center md:gap-4">
            <span
              hlmSkeleton
              aria-hidden="true"
              class="block mt-0.5 size-8 shrink-0 rounded-lg md:mt-0 md:size-12 md:rounded-xl"
            ></span>
            <span hlmSkeleton aria-hidden="true" class="${BAR} h-8 w-3/4 md:h-10 md:w-2/3"></span>
          </div>
          <span
            hlmSkeleton
            aria-hidden="true"
            class="${BAR} mt-2 h-6 w-3/5 md:mt-3 md:w-1/3"
          ></span>
        </div>
        <span hlmSkeleton aria-hidden="true" class="${BAR} h-11 w-56 md:shrink-0"></span>
      </div>
    </div>
    <div class="border-b border-border pb-5 md:pb-6">
      <div class="mx-auto flex w-full max-w-6xl flex-wrap gap-2 px-4 md:px-8">
        @for (width of chipWidths; track $index) {
          <span
            hlmSkeleton
            aria-hidden="true"
            class="block h-9 rounded-full pointer-coarse:h-11"
            [class]="width"
          ></span>
        }
      </div>
      <div
        data-testid="filters-skeleton"
        class="mx-auto mt-4 flex w-full max-w-6xl flex-wrap items-center gap-x-4 px-4 md:px-8"
      >
        <span
          hlmSkeleton
          aria-hidden="true"
          class="block h-11 w-28 rounded-full md:h-9 pointer-coarse:h-11"
        ></span>
        <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-20"></span>
      </div>
    </div>
    <div class="mx-auto w-full max-w-6xl px-4 md:px-8">
      <div class="pt-8 md:pt-10">
        <span hlmSkeleton aria-hidden="true" class="${BAR} h-7 w-48"></span>
        <app-open-seasons-skeleton />
      </div>
      <div class="pb-10 md:pb-14">
        <div class="pt-10 md:pt-12">
          <span hlmSkeleton aria-hidden="true" class="${BAR} h-7 w-32"></span>
          <app-organization-rows-skeleton kind="league" class="mt-4 block" />
        </div>
        <div class="pt-10 md:pt-12">
          <span hlmSkeleton aria-hidden="true" class="${BAR} h-7 w-32"></span>
          <app-organization-rows-skeleton kind="location" class="mt-4 block" />
        </div>
      </div>
    </div>
  `,
})
export class OrganizationSkeleton {
  protected readonly chipWidths = ['w-28', 'w-40', 'w-24', 'w-24'];
}
