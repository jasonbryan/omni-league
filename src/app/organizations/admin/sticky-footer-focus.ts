import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

export const GAP_ABOVE_FOOTER_PX = 16;

/**
 * The browser's focus scroll can leave the focused control under the footer (WCAG 2.4.11): an error
 * under the field just left pushes it down afterwards, an element without `STICKY_FOOTER_CLEARANCE`'s
 * scroll margin scrolls only to the viewport edge, and one behind the footer counts as in view and
 * stays. WebKit ignores the scroll margin of a text field and reveals only its caret line, and no
 * margin fits every description and error, so what is under a control (its field's descriptions and
 * errors, what its group's `fieldset` names in `aria-describedby`, or what `data-keep-in-view`
 * names) is measured here rather than left to a margin. The fix scrolls the body of a form panel, or
 * else the window, so a footer in another scrolling container would not be covered. WebKit has also
 * left a chip wholly above the viewport after a refused submit, when the errors render as it takes
 * focus, so a control above the top bar's clearance is scrolled back down to it.
 */
@Directive({
  selector: 'form[appStickyFooterFocus]',
  host: { '(window:focus)': 'noteWindowFocus()' },
})
export class StickyFooterFocus {
  private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyRef = inject(DestroyRef);
    // `focus` in the capture phase, not `focusin`: WebKit fires no `focusin` for a date input.
    const onFocus = () => this.checkAfterFocusScroll();
    this.form.addEventListener('focus', onFocus, true);
    destroyRef.onDestroy(() => this.form.removeEventListener('focus', onFocus, true));
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0) this.pressHeld = true;
    };
    // Capture phase, so a child's `stopPropagation` never skips the start or end of a press.
    // A context menu (ctrl-click on macOS) ends a press with no `pointerup` or `pointercancel`.
    this.form.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', this.endPress, true);
    window.addEventListener('pointercancel', this.endPress, true);
    window.addEventListener('contextmenu', this.endPress, true);
    destroyRef.onDestroy(() => {
      this.form.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', this.endPress, true);
      window.removeEventListener('pointercancel', this.endPress, true);
      window.removeEventListener('contextmenu', this.endPress, true);
    });
    afterNextRender(() => {
      // Every supported browser has ResizeObserver; jsdom (unit tests) does not.
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.liftOrWaitForRelease('resize'));
      observer.observe(this.form);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  private windowRegainedFocus = false;

  // A window regaining focus restores focus to its element and fires `focus` there as well.
  protected noteWindowFocus(): void {
    this.windowRegainedFocus = true;
    setTimeout(() => (this.windowRegainedFocus = false));
  }

  // A scroll between press and release moves the release off the pressed control, so no `click` fires.
  private pressHeld = false;
  private focusDuringPress = false;
  private resizeDuringPress = false;

  private readonly endPress = (): void => {
    if (!this.pressHeld) return;
    this.pressHeld = false;
    const { focusDuringPress, resizeDuringPress } = this;
    this.focusDuringPress = false;
    this.resizeDuringPress = false;
    if (!focusDuringPress && !resizeDuringPress) return;
    requestAnimationFrame(() => this.liftOrWaitForRelease(focusDuringPress ? 'focus' : 'resize'));
  };

  private liftOrWaitForRelease(cause: 'focus' | 'resize'): void {
    if (this.pressHeld) {
      if (cause === 'focus') this.focusDuringPress = true;
      else this.resizeDuringPress = true;
      return;
    }
    this.keepFocusClear(cause === 'focus' ? { afterFocus: true } : {});
  }

  private checkAfterFocusScroll(): void {
    if (this.windowRegainedFocus) return;
    requestAnimationFrame(() => this.liftOrWaitForRelease('focus'));
  }

  private keepFocusClear({ afterFocus = false } = {}): void {
    const control = document.activeElement;
    if (!(control instanceof HTMLElement) || !this.form.contains(control)) return;
    const footer = this.form.querySelector<HTMLElement>('[data-slot="form-footer"]');
    if (!footer || footer.contains(control) || getComputedStyle(footer).position !== 'sticky') {
      return;
    }
    // A chip's radio is visually hidden inside its label, which is what the user sees.
    const shownBox = (control.closest('label') ?? control).getBoundingClientRect();
    const panel = this.form.closest<HTMLElement>('[data-slot="form-panel-body"]');
    const scroller = panel ?? window;
    const view = panel?.getBoundingClientRect() ?? {
      top: htmlScrollPaddingTop(),
      bottom: window.innerHeight,
    };
    const topClearance = view.top;
    // Only on focus: on a resize the user may have scrolled past a control that keeps focus.
    const heightAboveClearance = topClearance - shownBox.top;
    if (afterFocus && heightAboveClearance > 0 && shownBox.bottom <= topClearance) {
      // Rounded up, so a fractional distance never leaves the control a fraction under the clearance.
      scroller.scrollBy({ top: -Math.ceil(heightAboveClearance), behavior: 'instant' });
      this.keepFocusClear();
      return;
    }
    const lowestBottom = Math.max(
      shownBox.bottom,
      ...this.keptInView(control).map((element) => element.getBoundingClientRect().bottom),
    );
    const footerBox = footer.getBoundingClientRect();
    if (lowestBottom <= footerBox.top) return;
    // Near the form's top, the form holds the footer below where it sticks; the scroll lifts it.
    const footerTopAfterScroll = Math.min(footerBox.top, view.bottom - footerBox.height);
    const lift = lowestBottom - footerTopAfterScroll + GAP_ABOVE_FOOTER_PX;
    // An answer too tall to fit must not push the control the user is typing in under the top bar,
    // which `html`'s scroll padding keeps clear, or out of the top of the panel.
    const scroll = Math.min(lift, shownBox.top - topClearance);
    if (scroll > 0) scroller.scrollBy({ top: scroll, behavior: 'instant' });
  }

  private keptInView(control: HTMLElement): HTMLElement[] {
    const ids = control.dataset['keepInView']?.split(' ') ?? [];
    const groupIds =
      control.closest('fieldset')?.getAttribute('aria-describedby')?.split(' ') ?? [];
    const named = [...ids, ...groupIds]
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => !!element && this.form.contains(element));
    const field = control.closest('[data-slot="field"]');
    const fieldErrors = field?.querySelectorAll<HTMLElement>('[data-slot="field-error"]') ?? [];
    // The web address description is too long to lift, so a control that names its answers skips it.
    const fieldDescriptions =
      ids.length > 0
        ? []
        : (field?.querySelectorAll<HTMLElement>('[data-slot="field-description"]') ?? []);
    return [...named, ...fieldErrors, ...fieldDescriptions];
  }
}

function htmlScrollPaddingTop(): number {
  return parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
}
