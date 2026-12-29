const UNDERLINED = 'underline underline-offset-4 hover:text-foreground';

/** No tap target: a link inside a line of text is exempt from the 44px rule. */
export const CONTEXT_LINK =
  'rounded-md font-medium text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-current';

/** A link that is the only content of a row, so it needs a tap target. */
export const ROW_LINK = `inline-flex items-center ${UNDERLINED} pointer-coarse:min-h-11`;
