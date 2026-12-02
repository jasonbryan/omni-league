import { effect, linkedSignal, type Signal } from '@angular/core';

/** Each opened row runs live queries, so the rows opened on load are capped. */
export const OPEN_ON_LOAD_LIMIT = 10;

interface Opened {
  readonly chosen: boolean;
  readonly ids: ReadonlySet<string>;
}

export interface OpenRows<Row> {
  isOpen(row: Row): boolean;
  toggle(row: Row): void;
}

/**
 * The rows that open on load are chosen once, from the first answer; after that only a press changes a row.
 * `rows` is `null` until that answer arrives.
 */
/** Called in an injection context. */
export function openRows<Row>(options: {
  rows: Signal<readonly Row[] | null>;
  id: (row: Row) => string;
  opensOnLoad: (row: Row) => boolean;
}): OpenRows<Row> {
  const { rows, id, opensOnLoad } = options;
  const opened = linkedSignal<readonly Row[] | null, Opened>({
    source: rows,
    computation: (answer, previous) => {
      if (previous?.value.chosen) return previous.value;
      if (answer === null) return { chosen: false, ids: new Set() };
      const ids = answer.filter(opensOnLoad).slice(0, OPEN_ON_LOAD_LIMIT).map(id);
      return { chosen: true, ids: new Set(ids) };
    },
  });
  // A linkedSignal computes when read, and an empty first answer renders no row to read it.
  effect(() => {
    opened();
  });
  return {
    isOpen: (row) => opened().ids.has(id(row)),
    toggle: (row) =>
      opened.update(({ chosen, ids }) => {
        const next = new Set(ids);
        if (!next.delete(id(row))) next.add(id(row));
        return { chosen, ids: next };
      }),
  };
}
