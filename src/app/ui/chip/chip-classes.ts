// Windows contrast themes replace fill and border colours, so the current chip is a Highlight fill,
// and the focus ring is a separate outline in a system colour: an outline for both would not show focus.
const FORCED_COLORS_FILL =
  'forced-colors:forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]';
const FORCED_COLORS_LINK_FOCUS = 'forced-colors:focus-visible:outline-[CanvasText]';
const FORCED_COLORS_CHECKED_FILL =
  'peer-checked:forced-colors:forced-color-adjust-none peer-checked:forced-colors:bg-[Highlight] peer-checked:forced-colors:text-[HighlightText]';
const FORCED_COLORS_CHOICE_FOCUS = 'peer-focus-visible:forced-colors:outline-[CanvasText]';

// WebKit gives a radio that an arrow key focuses no :focus-visible, and never focuses a radio on a
// click or tap, so there :focus is keyboard focus. Only WebKit supports -webkit-backdrop-filter.
const WEBKIT_CHOICE_FOCUS =
  'supports-[-webkit-backdrop-filter:none]:peer-focus:outline-2 supports-[-webkit-backdrop-filter:none]:peer-focus:outline-offset-2 supports-[-webkit-backdrop-filter:none]:peer-focus:outline-ring';

const WEBKIT_RADIO_CHIP_FOCUS =
  'supports-[-webkit-backdrop-filter:none]:has-[input:focus]:outline-2 supports-[-webkit-backdrop-filter:none]:has-[input:focus]:outline-offset-2 supports-[-webkit-backdrop-filter:none]:has-[input:focus]:outline-ring';

const CHIP_SHAPE =
  'inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium whitespace-nowrap pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center';
const CHIP = `${CHIP_SHAPE} gap-2`;

export function chipLinkClasses(current: boolean): string {
  return current
    ? `${CHIP} border-primary bg-primary text-primary-foreground ${FORCED_COLORS_FILL} ${FORCED_COLORS_LINK_FOCUS}`
    : `${CHIP} border-border hover:bg-muted ${FORCED_COLORS_LINK_FOCUS}`;
}

/** A chip that is a button holding its own checked state, as a check box. */
export function chipToggleClasses(checked: boolean): string {
  return checked
    ? `${chipLinkClasses(true)} cursor-pointer`
    : `${CHIP} cursor-pointer border-input hover:bg-muted ${FORCED_COLORS_LINK_FOCUS}`;
}

// A peer variant only matches a later sibling, so the input comes first in the wrapper.
export const CHIP_CHOICE_WRAPPER_CLASSES = 'relative inline-flex';
export const CHIP_CHOICE_INPUT_CLASSES = 'peer sr-only';
export const CHIP_CHOICE_LABEL_CLASSES = [
  CHIP,
  'cursor-pointer border-input select-none not-peer-checked:hover:bg-muted',
  'peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground',
  'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring',
  WEBKIT_CHOICE_FOCUS,
  FORCED_COLORS_CHECKED_FILL,
  FORCED_COLORS_CHOICE_FOCUS,
].join(' ');

// The helm radio classes come first and nothing merges classes: `mt-0!` beats their `mt-0.5`, which a plain zero margin sorts before,
// and the fill is `data-[checked=true]:` so it matches the specificity of their `has-checked:` fill and comes later in the stylesheet
// (spartan's `data-checked:` is a zero-specificity `:where()`). Their keyboard focus ring stays; this adds the WebKit and forced-colours cases.
export const RADIO_CHIP_CLASSES = [
  CHIP_SHAPE,
  'mt-0! w-fit cursor-pointer select-none hover:bg-muted',
  'data-[checked=true]:border-primary data-[checked=true]:bg-primary data-[checked=true]:text-primary-foreground',
  WEBKIT_RADIO_CHIP_FOCUS,
  'data-[checked=true]:forced-colors:forced-color-adjust-none data-[checked=true]:forced-colors:bg-[Highlight] data-[checked=true]:forced-colors:text-[HighlightText]',
  'has-[input:focus-visible]:forced-colors:outline-[CanvasText]',
].join(' ');
