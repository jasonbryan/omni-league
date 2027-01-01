import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideWifiOff } from '@ng-icons/lucide';

@Component({
  selector: 'app-offline-line',
  imports: [NgIcon],
  providers: [provideIcons({ lucideWifiOff })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <p data-slot="offline-line" class="flex items-start gap-1.5 text-sm text-muted-foreground">
      <ng-icon name="lucideWifiOff" class="mt-0.5 shrink-0 text-base" aria-hidden="true" />{{
        text()
      }}
    </p>
  `,
})
export class OfflineLine {
  readonly text = input.required<string>();
}
