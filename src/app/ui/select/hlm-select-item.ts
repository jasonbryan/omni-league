import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck } from '@ng-icons/lucide';
import { BrnSelectItem } from '@spartan-ng/brain/select';

@Component({
  selector: 'hlm-select-item',
  exportAs: 'hlmSelectItem',
  imports: [NgIcon],
  providers: [provideIcons({ lucideCheck })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [{ directive: BrnSelectItem, inputs: ['id', 'disabled', 'value'] }],
  host: {
    'data-slot': 'select-item',
    class:
      'relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 ps-1.5 pe-8 text-sm select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground',
  },
  template: `
    <ng-content />
    @if (active()) {
      <ng-icon
        name="lucideCheck"
        class="pointer-events-none absolute end-2 flex shrink-0 items-center justify-center text-base"
        aria-hidden="true"
      />
    }
  `,
})
export class HlmSelectItem {
  protected readonly active = inject(BrnSelectItem).active;
}
