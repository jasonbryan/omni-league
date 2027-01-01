import { Directive, inject } from '@angular/core';
import { StickyFooterFocus } from './sticky-footer-focus';

const STICKY_FOOTER =
  'sticky bottom-0 z-10 -mx-4 -mb-4 mt-6 border-t border-border bg-card px-4 py-3 md:static md:mx-0 md:mb-0 md:mt-6 md:border-0 md:bg-transparent md:p-0';

export const STICKY_FOOTER_CLEARANCE =
  '[&_:is(input,button,select,textarea,a)]:scroll-mb-24 md:[&_:is(input,button,select,textarea,a)]:scroll-mb-0';

@Directive({
  selector: '[appStickyFooter]',
  host: { 'data-slot': 'form-footer', class: STICKY_FOOTER },
})
export class StickyFooter {
  constructor() {
    inject(StickyFooterFocus);
  }
}
