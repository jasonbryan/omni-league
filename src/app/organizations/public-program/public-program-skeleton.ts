import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronRight } from '@ng-icons/lucide';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';
import {
  CRUMB_BOX,
  CRUMB_LIST,
  LEAGUE_HEADING,
} from '../public-league/public-league-header-classes';
import type { PublicProgramNames, PublicProgramType } from './public-program-names';

const BAR = 'block rounded-md';

interface ProgramText {
  crumb: string;
  loading: string;
}

const TEXT: Record<PublicProgramType, ProgramText> = {
  tournament: { crumb: 'Tournaments', loading: 'Loading the tournament.' },
  camp: { crumb: 'Camps', loading: 'Loading the camp.' },
  training: { crumb: 'Training', loading: 'Loading the training program.' },
};

const FACT_COUNTS: Record<PublicProgramType, number> = { tournament: 4, camp: 2, training: 3 };
const SESSION_ROWS = [1, 2, 3];

/** Its heading sits where the page's `h1` does, so the page replaces it without a jump. */
@Component({
  selector: 'app-public-program-skeleton',
  imports: [HlmCard, HlmSkeleton, NgIcon, NgTemplateOutlet],
  providers: [provideIcons({ lucideChevronRight })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block',
    '[attr.data-testid]': 'type() + "-skeleton"',
    'data-page-loading': '',
  },
  template: `
    <p role="status" class="sr-only">{{ text().loading }}</p>
    <div class="mx-auto w-full max-w-6xl px-4 pt-4 pb-6 md:px-8 md:pt-8 md:pb-10">
      @if (names(); as names) {
        <ol data-testid="skeleton-breadcrumb" aria-hidden="true" class="${CRUMB_LIST}">
          <li>
            <span class="${CRUMB_BOX}">{{ names.organization.name }}</span>
          </li>
          <li>
            <ng-icon name="lucideChevronRight" class="translate-y-0.5 text-sm" />
          </li>
          <li>
            <span class="${CRUMB_BOX}">{{ text().crumb }}</span>
          </li>
        </ol>
        <p data-testid="skeleton-heading" aria-hidden="true" class="${LEAGUE_HEADING}">
          {{ programName() }}
        </p>
      } @else {
        <div
          data-testid="skeleton-breadcrumb-row"
          class="flex h-5 items-center pointer-coarse:h-11"
        >
          <span hlmSkeleton aria-hidden="true" class="${BAR} h-4 w-64 md:h-5"></span>
        </div>
        <span
          hlmSkeleton
          data-testid="skeleton-heading"
          aria-hidden="true"
          class="${BAR} mt-4 h-9 w-4/5 md:mt-6 md:h-12 md:w-1/2"
        ></span>
      }
      @if (type() === 'tournament') {
        <span hlmSkeleton aria-hidden="true" class="${BAR} mt-2 h-6 w-40 md:mt-3 md:h-7"></span>
      } @else {
        <span hlmSkeleton aria-hidden="true" class="${BAR} mt-2 h-6 w-32 md:mt-3 md:h-7"></span>
      }
      <span hlmSkeleton aria-hidden="true" class="${BAR} mt-1 h-6 w-3/5 md:h-7 md:w-1/3"></span>
    </div>
    <div class="border-t border-border">
      <div class="mx-auto grid w-full max-w-6xl gap-x-12 px-4 md:px-8 lg:grid-cols-3">
        @if (type() === 'tournament') {
          <div class="pt-2 lg:col-start-3 lg:row-start-1 lg:pt-10">
            <div hlmCard size="bare" class="p-5 md:p-6">
              <span hlmSkeleton aria-hidden="true" class="${BAR} h-7 w-full"></span>
              <span hlmSkeleton aria-hidden="true" class="${BAR} mt-2 h-5 w-2/3"></span>
            </div>
          </div>
          <div class="py-8 md:py-10 lg:col-span-2 lg:row-start-1">
            <div class="grid sm:grid-cols-2 sm:gap-x-8">
              @for (fact of facts(); track fact) {
                <ng-container [ngTemplateOutlet]="factTemplate" />
              }
            </div>
          </div>
        } @else {
          <div class="py-8 md:py-10 lg:col-span-2 lg:row-start-1">
            <div aria-hidden="true" hlmCard size="bare" class="overflow-hidden">
              <div class="border-b border-border px-4 py-3 md:px-5">
                <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-24"></span>
              </div>
              <div class="divide-y divide-border">
                @for (row of sessionRows; track row) {
                  <div class="px-4 py-4 md:px-5">
                    <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-24"></span>
                    <span
                      hlmSkeleton
                      aria-hidden="true"
                      class="${BAR} mt-2 h-4 w-48 max-w-full"
                    ></span>
                    <span hlmSkeleton aria-hidden="true" class="${BAR} mt-1.5 h-4 w-32"></span>
                  </div>
                }
              </div>
            </div>
          </div>
          <div class="pb-6 md:pb-10 lg:col-start-3 lg:row-start-1 lg:pt-10">
            @for (fact of facts(); track fact) {
              <ng-container [ngTemplateOutlet]="factTemplate" />
            }
          </div>
        }
      </div>
    </div>
    <ng-template #factTemplate>
      <div class="flex gap-4 py-4">
        <span hlmSkeleton aria-hidden="true" class="block size-10 shrink-0 rounded-lg"></span>
        <div class="flex-1 space-y-2">
          <span hlmSkeleton aria-hidden="true" class="${BAR} h-4 w-20"></span>
          <span hlmSkeleton aria-hidden="true" class="${BAR} h-5 w-40"></span>
        </div>
      </div>
    </ng-template>
  `,
})
export class PublicProgramSkeleton {
  readonly type = input.required<PublicProgramType>();
  readonly names = input<PublicProgramNames>();
  protected readonly sessionRows = SESSION_ROWS;
  protected readonly text = computed(() => TEXT[this.type()]);
  protected readonly facts = computed(() =>
    Array.from({ length: FACT_COUNTS[this.type()] }, (_, index) => index),
  );
  protected readonly programName = computed(() => this.names()?.[this.type()]?.name);
}
