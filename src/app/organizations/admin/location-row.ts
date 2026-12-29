import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMapPin, lucidePencil } from '@ng-icons/lucide';
import { OUTLINE_BUTTON } from './button-classes';
import type { AdminLocation } from './location-edit-form';

@Component({
  selector: 'app-location-row',
  imports: [NgIcon],
  providers: [provideIcons({ lucideMapPin, lucidePencil })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'listitem', class: 'flex items-start gap-3 px-4 py-3.5 md:px-5' },
  template: `
    <span
      class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"
      ><ng-icon name="lucideMapPin" class="text-lg" aria-hidden="true"
    /></span>
    <div class="min-w-0 flex-1">
      <h3 class="font-medium">{{ location().name }}</h3>
      <p class="mt-0.5 text-sm text-muted-foreground">{{ location().address }}</p>
    </div>
    <button
      #editButton
      type="button"
      data-slot="button"
      [class]="outlineButton"
      (click)="editRequested.emit(editButton)"
    >
      <ng-icon name="lucidePencil" data-icon="inline-start" aria-hidden="true" />Edit<span
        class="sr-only"
      >
        {{ location().name }}</span
      >
    </button>
  `,
})
export class LocationRow {
  readonly location = input.required<AdminLocation>();
  readonly editRequested = output<HTMLElement>();

  protected readonly outlineButton = OUTLINE_BUTTON;
}
