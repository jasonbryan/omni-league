import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  Injectable,
  PLATFORM_ID,
  afterNextRender,
  afterRenderEffect,
  inject,
} from '@angular/core';

const MAIN = '#main';
const RECORDED = `${MAIN}, [data-slot="form-panel-body"]`;
const PRESSABLE = 'a[href], button, input';

@Injectable({ providedIn: 'root' })
export class MainFocusRecord {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);
  private last: Element | null = null;
  private listening = false;

  listen(): void {
    if (!this.browser || this.listening) return;
    this.listening = true;
    const onFocusIn = (event: FocusEvent) => this.record(event.target);
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(RECORDED)) this.last = null;
      else this.record(target.closest(PRESSABLE) ?? this.document.activeElement);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget !== null) return;
      const left = event.target;
      queueMicrotask(() => {
        const lostFocusToNothing =
          left instanceof Element && left.isConnected && this.document.activeElement !== left;
        if (left === this.last && lostFocusToNothing) this.last = null;
      });
    };
    const options = { capture: true };
    this.document.addEventListener('focusin', onFocusIn, options);
    this.document.addEventListener('click', onClick, options);
    this.document.addEventListener('focusout', onFocusOut, options);
    this.destroyRef.onDestroy(() => {
      this.document.removeEventListener('focusin', onFocusIn, options);
      this.document.removeEventListener('click', onClick, options);
      this.document.removeEventListener('focusout', onFocusOut, options);
    });
  }

  focusFellWithRemovedElement(): boolean {
    const active = this.document.activeElement;
    const onBody = active === null || active === this.document.body;
    return onBody && this.last !== null && !this.last.isConnected;
  }

  lastIs(element: EventTarget | null): boolean {
    return element !== null && this.last === element;
  }

  lastIsInside(host: Element): boolean {
    return this.last !== null && host.contains(this.last);
  }

  focusMain(): void {
    this.document.querySelector<HTMLElement>(MAIN)?.focus();
  }

  private record(target: EventTarget | null): void {
    this.last = target instanceof Element && target.closest(RECORDED) ? target : null;
  }
}

export function focusWhenReplacing(heading: () => HTMLElement): void {
  focusHeadingIfPressedElementLeft(heading);
  const record = inject(MainFocusRecord);
  keepFocusWhenDestroyed(() => record.focusMain());
}

function focusHeadingIfPressedElementLeft(heading: () => HTMLElement): void {
  const record = inject(MainFocusRecord);
  afterNextRender({
    write: () => {
      if (record.focusFellWithRemovedElement()) heading().focus();
    },
  });
}

export function keepFocusWhenDestroyed(moveFocus: () => void): void {
  const record = inject(MainFocusRecord);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const environment = inject(EnvironmentInjector);
  inject(DestroyRef).onDestroy(() => {
    if (!record.lastIsInside(host)) return;
    afterNextRender(
      {
        read: () => {
          if (record.focusFellWithRemovedElement()) moveFocus();
        },
      },
      { injector: environment },
    );
  });
}

export function keepFocusWhenAlertGoes(
  alertHost: () => HTMLElement | undefined,
  fallback: () => HTMLElement | undefined,
): void {
  const record = inject(MainFocusRecord);
  let shownAlert: HTMLElement | undefined;
  afterRenderEffect(() => {
    const host = alertHost();
    if (host) {
      shownAlert = host;
      return;
    }
    const heldFocus = shownAlert && record.lastIsInside(shownAlert);
    shownAlert = undefined;
    if (heldFocus && record.focusFellWithRemovedElement()) {
      fallback()?.focus({ preventScroll: true });
    }
  });
}
