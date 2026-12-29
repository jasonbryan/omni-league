/** An open panel hides the page from a screen reader, so a late reply on the page must not take focus out of it. */
export function focusUnlessPanelOpen(focus: () => void): void {
  if (document.querySelector('[data-slot="form-panel-body"]') === null) focus();
}
