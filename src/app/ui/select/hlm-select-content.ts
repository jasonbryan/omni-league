import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BrnSelectContent, BrnSelectList } from '@spartan-ng/brain/select';

@Component({
  selector: 'hlm-select-content',
  exportAs: 'hlmSelectContent',
  imports: [BrnSelectList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [BrnSelectContent],
  host: {
    'data-slot': 'select-content',
    class:
      'pointer-events-auto relative flex max-h-72 min-w-36 w-(--brn-select-width) flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-closed:pointer-events-none data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0',
  },
  // The listbox scrolls rather than the host: axe exempts a combobox's popup from
  // scrollable-region-focusable, since focus stays on the trigger.
  template: `
    <div brnSelectList class="flex min-h-0 flex-col overflow-x-hidden overflow-y-auto">
      <ng-content />
    </div>
  `,
})
export class HlmSelectContent {}
