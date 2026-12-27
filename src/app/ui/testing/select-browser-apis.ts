import { afterEach, beforeEach, vi } from 'vitest';

class IdleResizeObserver {
  readonly observe = (): undefined => undefined;
  readonly unobserve = (): undefined => undefined;
  readonly disconnect = (): undefined => undefined;
}

/** jsdom has neither `ResizeObserver` (brain's trigger measures its width with it) nor `scrollIntoView` (an active option scrolls into view). Call it in a `describe` that opens a select. */
export function stubSelectBrowserApis(): void {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', IdleResizeObserver);
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: () => undefined,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
}
