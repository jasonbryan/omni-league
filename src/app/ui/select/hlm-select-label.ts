import { Directive } from '@angular/core';
import { BrnSelectLabel } from '@spartan-ng/brain/select';

@Directive({
  selector: '[hlmSelectLabel],hlm-select-label',
  exportAs: 'hlmSelectLabel',
  hostDirectives: [{ directive: BrnSelectLabel, inputs: ['id'] }],
  host: { 'data-slot': 'select-label', class: 'flex px-1.5 py-1 text-xs text-muted-foreground' },
})
export class HlmSelectLabel {}
