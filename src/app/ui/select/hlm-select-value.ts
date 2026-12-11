import { Directive } from '@angular/core';
import { BrnSelectValue } from '@spartan-ng/brain/select';

@Directive({
  selector: '[hlmSelectValue],hlm-select-value',
  exportAs: 'hlmSelectValue',
  hostDirectives: [{ directive: BrnSelectValue, inputs: ['placeholder'] }],
  host: { 'data-slot': 'select-value', class: 'min-w-0 truncate' },
})
export class HlmSelectValue {}
