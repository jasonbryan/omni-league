import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

export const GAP_ABOVE_FOOTER_PX = 16;

@Directive({
  selector: 'form[appStickyFooterFocus]',
  host: { '(window:focus)': 'noteWindowFocus()' },
})
export class StickyFooterFocus {
  private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyRef = inject(DestroyRef);
    const onFocus = () => this.checkAfterFocusScroll();
    this.form.addEventListener('focus', onFocus, true);
    destroyRef.onDestroy(() => this.form.removeEventListener('focus', onFocus, true));
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0) this.pressHeld = true;
    };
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
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.liftOrWaitForRelease('resize'));
      observer.observe(this.form);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  private windowRegainedFocus = false;

  protected noteWindowFocus(): void {
    this.windowRegainedFocus = true;
    setTimeout(() => (this.windowRegainedFocus = false));
  }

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
    const shownBox = (control.closest('label') ?? control).getBoundingClientRect();
    const panel = this.form.closest<HTMLElement>('[data-slot="form-panel-body"]');
    const scroller = panel ?? window;
    const view = panel?.getBoundingClientRect() ?? {
      top: htmlScrollPaddingTop(),
      bottom: window.innerHeight,
    };
    const topClearance = view.top;
    const heightAboveClearance = topClearance - shownBox.top;
    if (afterFocus && heightAboveClearance > 0 && shownBox.bottom <= topClearance) {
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
    const footerTopAfterScroll = Math.min(footerBox.top, view.bottom - footerBox.height);
    const lift = lowestBottom - footerTopAfterScroll + GAP_ABOVE_FOOTER_PX;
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
