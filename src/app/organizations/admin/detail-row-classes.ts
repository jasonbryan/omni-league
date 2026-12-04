/** From sm these columns shrink to their content, so the name column, and the detail line under it, take the room. */
export const SHRUNK_COLUMN = 'sm:w-0';

/** From sm the detail row draws the entry's bottom border. */
export const ROW_ABOVE_DETAIL = 'sm:border-b-0';

/** From sm an entry and its detail row together keep the height of an entry on one row. */
export const CELL_ABOVE_DETAIL = 'sm:pt-0.5 sm:pb-0';

export const NAME_CELL_ABOVE_DETAIL = `sm:h-auto ${CELL_ABOVE_DETAIL}`;

/**
 * Hidden below sm, while its row stays in the table grid: a row left out of the grid lets the
 * Promote cell's `rowspan` run into the next entry's row.
 */
export const DETAIL_CELL =
  'pt-0 pb-px align-top text-xs whitespace-nowrap text-muted-foreground max-sm:hidden';
