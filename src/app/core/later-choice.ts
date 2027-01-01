const SCROLL_KEYS = new Set([
  ' ',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);
const CONTROL = 'a[href], button, input, select, textarea, label, summary';

export interface LaterChoiceOptions {
  readonly isOwnFocus: (element: Element) => boolean;
  readonly isOwnArea: (element: Element) => boolean;
  readonly signal: AbortSignal;
}

export function onLaterChoiceOrScroll(
  document: Document,
  { isOwnFocus, isOwnArea, signal }: LaterChoiceOptions,
  onChoice: () => void,
): void {
  const options = { capture: true, passive: true, signal };
  document.addEventListener(
    'focusin',
    (event) => {
      if (!isOwnFocus(event.target as Element)) onChoice();
    },
    options,
  );
  document.addEventListener(
    'click',
    (event) => {
      if (event.target instanceof Element && event.target.closest(CONTROL)) onChoice();
    },
    options,
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Element && !isOwnArea(event.target)) onChoice();
    },
    options,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' || SCROLL_KEYS.has(event.key)) onChoice();
    },
    options,
  );
  document.addEventListener('wheel', onChoice, options);
  document.addEventListener('touchmove', onChoice, options);
}
