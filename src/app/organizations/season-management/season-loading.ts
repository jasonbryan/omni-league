import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HlmCard } from '../../ui/card';
import { HlmSkeleton } from '../../ui/skeleton';

const PANEL = 'overflow-hidden';

@Component({
  selector: 'app-season-loading',
  imports: [HlmCard, HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8' },
  template: `
    <p role="status" class="sr-only">Loading the season.</p>
    <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-56 max-w-full"></div>
    <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-8 w-44"></div>
    <div hlmSkeleton aria-hidden="true" class="rounded-md mt-3 h-5 w-64 max-w-full"></div>
    <div aria-hidden="true" hlmCard size="bare" class="${PANEL} mt-6">
      <div class="flex min-h-13 items-center border-b border-border px-4 py-3 md:px-5">
        <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-16"></div>
      </div>
      <div class="divide-y divide-border">
        @for (row of priceRows; track row) {
          <div class="flex justify-between gap-3 px-4 py-3.5 md:px-5">
            <div hlmSkeleton aria-hidden="true" class="rounded-md h-6 w-24"></div>
            <div hlmSkeleton aria-hidden="true" class="rounded-md h-6 w-16"></div>
          </div>
        }
      </div>
    </div>
    <div class="mt-6 grid grid-cols-2 gap-3 md:gap-4">
      @for (tile of tiles; track tile) {
        <div aria-hidden="true" hlmCard size="bare" class="px-3 py-3 md:px-4 md:py-4">
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-3.5 w-16"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md mt-2 h-7 w-8"></div>
        </div>
      }
    </div>
    <div class="mt-4 grid items-start gap-4 md:mt-6 md:gap-6 lg:grid-cols-3">
      <div aria-hidden="true" hlmCard size="bare" class="${PANEL} lg:col-span-2">
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-5"
        >
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-20"></div>
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-36"></div>
        </div>
        <div class="divide-y divide-border">
          @for (row of teamRows; track row) {
            <div class="flex gap-3 px-4 py-3.5 md:px-5">
              <div class="flex-1">
                <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-40 max-w-full"></div>
                <div
                  hlmSkeleton
                  aria-hidden="true"
                  class="rounded-md mt-2 h-3.5 w-48 max-w-full"
                ></div>
                <div
                  hlmSkeleton
                  aria-hidden="true"
                  class="rounded-md mt-2 h-3.5 w-32 max-w-full"
                ></div>
              </div>
            </div>
          }
        </div>
      </div>
      <div aria-hidden="true" hlmCard size="bare" class="${PANEL}">
        <div class="border-b border-border px-4 py-3 md:px-5">
          <div hlmSkeleton aria-hidden="true" class="rounded-md h-5 w-28"></div>
        </div>
        <div class="divide-y divide-border">
          @for (row of freeAgentRows; track row) {
            <div class="flex gap-3 px-4 py-3.5 md:px-5">
              <div class="flex-1">
                <div hlmSkeleton aria-hidden="true" class="rounded-md h-4 w-40 max-w-full"></div>
                <div
                  hlmSkeleton
                  aria-hidden="true"
                  class="rounded-md mt-2 h-3.5 w-48 max-w-full"
                ></div>
                <div
                  hlmSkeleton
                  aria-hidden="true"
                  class="rounded-md mt-2 h-3.5 w-32 max-w-full"
                ></div>
              </div>
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class SeasonLoading {
  protected readonly priceRows = [1, 2];
  protected readonly tiles = [1, 2];
  protected readonly teamRows = [1, 2, 3];
  protected readonly freeAgentRows = [1, 2];
}
