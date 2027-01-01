import { afterEach, beforeEach, vi } from 'vitest';

class IdleResizeObserver {
  readonly observe = (): undefined => undefined;
  readonly unobserve = (): undefined => undefined;
  readonly disconnect = (): undefined => undefined;
}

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
