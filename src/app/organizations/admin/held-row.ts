import { linkedSignal, type Signal } from '@angular/core';

export function heldRow<Row>(
  rows: Signal<readonly Row[]>,
  id: (row: Row) => string,
  chosen: Signal<string | null>,
): Signal<Row | null> {
  return linkedSignal<{ id: string | null; found: Row | undefined }, Row | null>({
    source: () => ({ id: chosen(), found: rows().find((row) => id(row) === chosen()) }),
    computation: ({ id: wanted, found }, previous) => {
      if (found) return found;
      const held = previous?.value;
      return held && id(held) === wanted ? held : null;
    },
  });
}
