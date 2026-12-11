import { Directive } from '@angular/core';
import { BrnOverlayService } from '@spartan-ng/brain/overlay';
import {
  BrnPopover,
  provideBrnPopoverConfig,
  provideBrnPopoverDefaultOptions,
} from '@spartan-ng/brain/popover';
import { BrnSelect } from '@spartan-ng/brain/select';
import { provideSpartanOverlay } from '../utils/provide-spartan-overlay';

// Vendored from spartan helm 1.11.0 (`@spartan-ng/cli` select template). Local changes, to keep when re-copying from upstream:
// - the host provides the overlay default with `provideSpartanOverlay`, as `HlmPopover` does;
// - `block` is a static host class in place of `classes()`.
@Directive({
  selector: '[hlmSelect],hlm-select',
  exportAs: 'hlmSelect',
  providers: [
    provideSpartanOverlay(BrnOverlayService),
    provideBrnPopoverConfig({ align: 'start', sideOffset: 6 }),
    provideBrnPopoverDefaultOptions({ role: null }),
  ],
  hostDirectives: [
    {
      directive: BrnSelect,
      inputs: ['disabled', 'value', 'isItemEqualToValue', 'itemToString'],
      outputs: ['valueChange'],
    },
    {
      directive: BrnPopover,
      inputs: [
        'align',
        'closeOnOutsidePointerEvents',
        'sideOffset',
        'state',
        'offsetX',
        'scrollStrategy',
      ],
      outputs: ['stateChanged', 'closed'],
    },
  ],
  host: { 'data-slot': 'select', class: 'block' },
})
export class HlmSelect {}
