export function stubPopoverApi(): void {
  for (const method of ['showPopover', 'hidePopover'] as const) {
    Object.defineProperty(HTMLElement.prototype, method, {
      configurable: true,
      writable: true,
      value: () => undefined,
    });
  }
}

export function removePopoverApi(): void {
  for (const method of ['showPopover', 'hidePopover'] as const) {
    Reflect.deleteProperty(HTMLElement.prototype, method);
  }
}

export function overlayPanes(): { inContainer: boolean; inPopover: boolean }[] {
  return [...document.querySelectorAll('.cdk-overlay-pane')].map((pane) => ({
    inContainer: pane.closest('.cdk-overlay-container') !== null,
    inPopover: pane.closest('[popover]') !== null,
  }));
}
