/** What a `CheckoutPanel` stands in: it takes focus when what held it inside the panel goes. */
export abstract class CheckoutFocusTarget {
  abstract focusTarget(): HTMLElement;
}
