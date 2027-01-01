const FORCED_COLORS_FILL =
  'forced-colors:forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]';
const FORCED_COLORS_LINK_FOCUS = 'forced-colors:focus-visible:outline-[CanvasText]';
const FORCED_COLORS_CHECKED_FILL =
  'peer-checked:forced-colors:forced-color-adjust-none peer-checked:forced-colors:bg-[Highlight] peer-checked:forced-colors:text-[HighlightText]';
const FORCED_COLORS_CHOICE_FOCUS = 'peer-focus-visible:forced-colors:outline-[CanvasText]';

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

export function chipToggleClasses(checked: boolean): string {
  return checked
    ? `${chipLinkClasses(true)} cursor-pointer`
    : `${CHIP} cursor-pointer border-input hover:bg-muted ${FORCED_COLORS_LINK_FOCUS}`;
}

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

export const RADIO_CHIP_CLASSES = [
  CHIP_SHAPE,
  'mt-0! w-fit cursor-pointer select-none hover:bg-muted',
  'data-[checked=true]:border-primary data-[checked=true]:bg-primary data-[checked=true]:text-primary-foreground',
  WEBKIT_RADIO_CHIP_FOCUS,
  'data-[checked=true]:forced-colors:forced-color-adjust-none data-[checked=true]:forced-colors:bg-[Highlight] data-[checked=true]:forced-colors:text-[HighlightText]',
  'has-[input:focus-visible]:forced-colors:outline-[CanvasText]',
].join(' ');
