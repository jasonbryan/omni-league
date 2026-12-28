// The camp's sessions, the training program's classes, and their skeleton share these.

const ROW_FROM_MD = 'md:flex md:items-center md:gap-6 md:px-5';

export const PROGRAM_ROW = `px-4 py-4 ${ROW_FROM_MD}`;

/** Room for a line that wraps beside the button, so the row keeps its height when the line arrives. */
const ACTIONS =
  'mt-3 flex min-h-10 items-center gap-3 pointer-coarse:min-h-11 md:mt-0 md:shrink-0 md:justify-end';

export const SESSION_ACTIONS = `${ACTIONS} md:w-56`;

/** Wider than a session's, because a class has one line of text less to wrap beside. */
export const CLASS_ACTIONS = `${ACTIONS} md:w-80`;

/** A row whose one action sits beside its text on a phone too. */
export const SHORT_ROW = 'flex items-center gap-4 px-4 py-3 md:gap-6 md:px-5';

/** A fixed width, so the text beside it wraps the same whichever action or line it holds. */
export const SHORT_ROW_ACTIONS =
  'flex min-h-10 w-36 shrink-0 items-center justify-end gap-3 pointer-coarse:min-h-11 md:w-80';
