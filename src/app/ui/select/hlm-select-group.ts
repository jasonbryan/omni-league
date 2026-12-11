import { Directive } from '@angular/core';
import { BrnSelectGroup } from '@spartan-ng/brain/select';

@Directive({
  selector: '[hlmSelectGroup],hlm-select-group',
  exportAs: 'hlmSelectGroup',
  hostDirectives: [BrnSelectGroup],
  host: { 'data-slot': 'select-group', class: 'scroll-my-1 p-1' },
})
export class HlmSelectGroup {}
