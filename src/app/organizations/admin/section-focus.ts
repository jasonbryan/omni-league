import { Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { keepFocusWhenDestroyed } from '../../core/replaced-focus';

/** For a control that can go while the user is still on it. Focus then moves to `next`, or to the section around the control. */
export function keepFocusInSection(next: () => HTMLElement | undefined = () => undefined): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  let section: HTMLElement | null = null;
  afterNextRender(() => {
    section = host.closest('section');
  });
  keepFocusWhenDestroyed(() => {
    const following = next();
    if (following) following.focus();
    else section?.focus({ preventScroll: true });
  });
}

/** On a link whose row can go. The section around it needs `tabindex="-1"`. */
@Directive({ selector: '[appKeepFocusInSection]' })
export class KeepFocusInSection {
  constructor() {
    keepFocusInSection();
  }
}
