import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck, lucideClock, lucideTriangleAlert } from '@ng-icons/lucide';
import { HlmBadge } from '../../ui/badge';

export interface RegistrantPaymentData {
  state: 'due' | 'processing' | 'paid';
  paidOffline?: true;
  adjustments?: readonly string[];
}

const LOOKS = {
  paid_offline: { text: 'Paid offline', icon: 'lucideCircleCheck', variant: 'outline-muted' },
  paid: { text: 'Paid', icon: 'lucideCircleCheck', variant: 'outline-muted' },
  due: { text: 'Payment due', icon: 'lucideTriangleAlert', variant: 'outline-destructive' },
  processing: { text: 'Payment processing', icon: 'lucideClock', variant: 'outline-muted' },
} as const satisfies Record<RegistrantPaymentData['state'] | 'paid_offline', object>;

@Component({
  selector: 'app-registrant-payment',
  imports: [HlmBadge, NgIcon],
  providers: [provideIcons({ lucideCircleCheck, lucideClock, lucideTriangleAlert })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col items-start' },
  template: `
    <span hlmBadge [variant]="look().variant"
      ><ng-icon [name]="look().icon" data-icon="inline-start" aria-hidden="true" />{{
        look().text
      }}</span
    >
    @for (adjustment of payment().adjustments; track $index) {
      <span
        data-slot="registrant-payment-adjustment"
        class="text-xs whitespace-nowrap text-muted-foreground"
        >{{ adjustment }}</span
      >
    }
  `,
})
export class RegistrantPayment {
  readonly payment = input.required<RegistrantPaymentData>();
  protected readonly look = computed(() => {
    const { state, paidOffline } = this.payment();
    return LOOKS[paidOffline ? 'paid_offline' : state];
  });
}
