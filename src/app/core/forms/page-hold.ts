const holders = new Set<object>();
let held: Element[] = [];

/**
 * Makes the page behind an open panel `inert`, until every panel that holds it has released it.
 * A late reply on the page focuses its status, which would interrupt typing in the panel.
 */
export function holdPage(holder: object): void {
  const alreadyHeld = holders.size > 0;
  holders.add(holder);
  if (alreadyHeld) return;
  held = [
    ...document.querySelectorAll(
      'body > :not(.cdk-overlay-container, [aria-live], [inert], script, style)',
    ),
  ];
  for (const element of held) element.setAttribute('inert', '');
}

export function releasePage(holder: object): void {
  if (!holders.delete(holder) || holders.size > 0) return;
  for (const element of held) element.removeAttribute('inert');
  held = [];
}
