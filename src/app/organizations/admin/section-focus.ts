import { Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { keepFocusWhenDestroyed } from '../../core/replaced-focus';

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

@Directive({ selector: '[appKeepFocusInSection]' })
export class KeepFocusInSection {
  constructor() {
    keepFocusInSection();
  }
}
