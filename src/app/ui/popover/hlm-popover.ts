import { Directive } from '@angular/core';
import { BrnOverlayService } from '@spartan-ng/brain/overlay';
import { BrnPopover } from '@spartan-ng/brain/popover';
import { provideSpartanOverlay } from '../utils/provide-spartan-overlay';

@Directive({
  selector: '[hlmPopover],hlm-popover',
  providers: [provideSpartanOverlay(BrnOverlayService)],
  hostDirectives: [
    {
      directive: BrnPopover,
      inputs: [
        'align',
        'attachTo',
        'autoFocus',
        'closeOnOutsidePointerEvents',
        'id',
        'offsetX',
        'role',
        'scrollStrategy',
        'sideOffset',
        'state',
      ],
      outputs: ['stateChanged', 'closed'],
    },
  ],
  host: { 'data-slot': 'popover' },
})
export class HlmPopover {}
