import { booleanAttribute, Directive, ElementRef, inject, input } from '@angular/core';

@Directive({
  selector: '[appMousePressKeepsFocus]',
  host: {
    '(pointerdown)': 'pointerType = $event.pointerType',
    '(mousedown)': 'keepFocus($event)',
    '(click)': 'focusButton($event)',
  },
})
export class MousePressKeepsFocus {
  readonly appTouchKeepsFocus = input(false, { transform: booleanAttribute });
  private readonly button = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected pointerType = '';
  private kept = false;

  protected keepFocus(event: MouseEvent): void {
    this.kept = this.pointerType === 'mouse' || this.appTouchKeepsFocus();
    if (this.kept) event.preventDefault();
  }

  protected focusButton(event: MouseEvent): void {
    const afterKeptPress = this.kept && event.detail > 0;
    this.kept = false;
    if (afterKeptPress) this.button.focus();
  }
}
