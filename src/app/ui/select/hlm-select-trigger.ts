import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown } from '@ng-icons/lucide';
import { BrnSelect } from '@spartan-ng/brain/select';

export const SELECT_TRIGGER_CLASSES =
  'flex h-9 w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base whitespace-nowrap transition-colors data-placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 data-[matches-spartan-invalid=true]:border-destructive data-[matches-spartan-invalid=true]:ring-3 data-[matches-spartan-invalid=true]:ring-destructive/20 md:text-sm';

@Component({
  selector: 'button[hlmSelectTrigger]',
  exportAs: 'hlmSelectTrigger',
  imports: [NgIcon],
  providers: [provideIcons({ lucideChevronDown })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-slot': 'select-trigger', class: SELECT_TRIGGER_CLASSES },
  template: `
    <ng-content />
    <ng-icon
      name="lucideChevronDown"
      class="pointer-events-none ms-auto shrink-0 text-base text-muted-foreground"
      aria-hidden="true"
    />
  `,
})
export class HlmSelectTrigger {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // brain's select fires no DOM event, and PageSafety marks a field on `change`.
    const choice = inject(BrnSelect).value.subscribe(
      () => console.log('EMIT') ?? host.dispatchEvent(new Event('change', { bubbles: true })),
    );
    inject(DestroyRef).onDestroy(() => choice.unsubscribe());
  }
}
