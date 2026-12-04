const EDGE = 'before:absolute before:inset-y-0 before:start-0 before:w-px before:bg-border';

/** The edge shows where the pinned column starts, so text that passes under it reads as covered, not as ended. */
export const PINNED_CELL = `sticky end-0 bg-card ${EDGE}`;

/** The skeleton's Promote column does not stick, but draws the same edge so the table looks the same when the list answers. */
export const PINNED_SKELETON_CELL = `relative ${EDGE}`;
