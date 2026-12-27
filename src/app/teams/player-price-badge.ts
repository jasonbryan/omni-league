import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck, lucideClock, lucideTriangleAlert } from '@ng-icons/lucide';
import { HlmBadge } from '../ui/badge';
import type { PlayerPayments } from './player-price-section';

type RowState = NonNullable<NonNullable<PlayerPayments>['rows']>[number]['state'];
export type PlayerPriceState = RowState | 'paid_offline';

const LOOKS = {
  paid: { text: 'Paid', icon: 'lucideCircleCheck', variant: 'outline-muted' },
  paid_offline: { text: 'Paid offline', icon: 'lucideCircleCheck', variant: 'outline-muted' },
  due: { text: 'Payment due', icon: 'lucideTriangleAlert', variant: 'outline-destructive' },
  processing: { text: 'Processing', icon: 'lucideClock', variant: 'outline-muted' },
} as const satisfies Record<PlayerPriceState, object>;

@Component({
  selector: 'app-player-price-badge',
  imports: [HlmBadge, NgIcon],
  providers: [provideIcons({ lucideCircleCheck, lucideClock, lucideTriangleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `
    <span hlmBadge [variant]="look().variant"
      ><ng-icon [name]="look().icon" data-icon="inline-start" aria-hidden="true" />{{
        look().text
      }}</span
    >
  `,
})
export class PlayerPriceBadge {
  readonly state = input.required<PlayerPriceState>();
  protected readonly look = computed(() => LOOKS[this.state()]);
}
