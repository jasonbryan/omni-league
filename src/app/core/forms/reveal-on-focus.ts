import { Directive, ElementRef, inject } from '@angular/core';

@Directive({
  selector: '[appRevealOnFocus]',
  host: { '(focus)': 'reveal()' },
})
export class RevealOnFocus {
  private readonly field = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected reveal(): void {
    this.field.scrollIntoView({ block: 'nearest' });
  }
}
