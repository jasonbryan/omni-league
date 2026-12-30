import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HlmSkeleton } from '../../ui/skeleton';

/** In the shape of `StaffRow`. */
@Component({
  selector: 'app-staff-rows-loading',
  imports: [HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', class: 'block divide-y divide-border' },
  template: `
    @for (placeholder of placeholders; track placeholder) {
      <div class="flex min-h-16 items-center gap-3 px-4 py-3 md:px-5">
        <div hlmSkeleton class="size-9 shrink-0 rounded-full"></div>
        <div class="min-w-0 flex-1 md:flex md:items-center md:justify-between md:gap-6">
          <div>
            <div hlmSkeleton class="h-5 w-40 max-w-full rounded-md"></div>
            <div hlmSkeleton class="mt-1 h-4 w-56 max-w-full rounded-md"></div>
          </div>
          <div hlmSkeleton class="h-4 w-32 rounded-md mt-1 md:mt-0"></div>
        </div>
      </div>
    }
  `,
})
export class StaffRowsLoading {
  protected readonly placeholders = [1, 2, 3];
}
