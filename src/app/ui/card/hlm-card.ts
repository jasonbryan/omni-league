import { computed, Directive, input } from '@angular/core';

export type HlmCardSize = 'bare' | 'default' | 'lg';

export const CARD_CLASSES =
  'group/card rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10';

const STACKED_CLASSES = `${CARD_CLASSES} flex flex-col gap-4 overflow-hidden py-(--card-spacing) text-sm [--card-spacing:--spacing(5)] data-[size=lg]:[--card-spacing:--spacing(6)]`;

const SIZES: Readonly<Record<HlmCardSize, string>> = {
  bare: CARD_CLASSES,
  default: STACKED_CLASSES,
  lg: STACKED_CLASSES,
};

@Directive({
  selector: '[hlmCard],hlm-card',
  exportAs: 'hlmCard',
  host: {
    'data-slot': 'card',
    '[attr.data-size]': 'size()',
    '[class]': 'classes()',
  },
})
export class HlmCard {
  public readonly size = input<HlmCardSize>('default');

  protected readonly classes = computed(() => SIZES[this.size()]);
}
