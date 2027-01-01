import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export const PAGE_STALLED_ANNOUNCEMENT = 'This page is temporarily unavailable.';

@Component({
  selector: 'app-page-load-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `<p role="status" class="sr-only">{{ stalled() ? announcement : '' }}</p>`,
})
export class PageLoadStatus {
  readonly stalled = input.required<boolean>();

  protected readonly announcement = PAGE_STALLED_ANNOUNCEMENT;
}
