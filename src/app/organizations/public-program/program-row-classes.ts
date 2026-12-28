// The camp's sessions, the training program's classes, and their skeleton share these.

const ROW_FROM_MD = 'md:flex md:items-center md:gap-6 md:px-5';

export const PROGRAM_ROW = `px-4 py-4 ${ROW_FROM_MD}`;

/** Room for a line that wraps beside the button, so the row keeps its height when the line arrives. */
export const PROGRAM_ROW_ACTIONS =
  'mt-3 flex min-h-10 items-center gap-3 pointer-coarse:min-h-11 md:mt-0 md:w-72 md:shrink-0 md:justify-end';

/** A row whose one action sits beside its text on a phone too. */
export const SHORT_ROW = 'flex items-center gap-4 px-4 py-3 md:gap-6 md:px-5';

export const SHORT_ROW_ACTIONS =
  'flex min-h-10 max-w-1/2 shrink-0 items-center justify-end gap-3 pointer-coarse:min-h-11 md:w-72';
