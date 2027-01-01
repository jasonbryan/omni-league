import { effect, linkedSignal, type Signal } from '@angular/core';

export const OPEN_ON_LOAD_LIMIT = 10;

interface Opened {
  readonly chosen: boolean;
  readonly key: string | null;
  readonly ids: ReadonlySet<string>;
}

export interface OpenRows<Row> {
  isOpen(row: Row): boolean;
  toggle(row: Row): void;
}

export function openRows<Row>(options: {
  key: Signal<string | null>;
  rows: Signal<readonly Row[] | null>;
  id: (row: Row) => string;
  opensOnLoad: (row: Row) => boolean;
}): OpenRows<Row> {
  const { key, rows, id, opensOnLoad } = options;
  const opened = linkedSignal<{ key: string | null; answer: readonly Row[] | null }, Opened>({
    source: () => ({ key: key(), answer: rows() }),
    computation: ({ key: program, answer }, previous) => {
      if (program !== null && previous?.value.chosen && previous.value.key === program) {
        return previous.value;
      }
      if (program === null || answer === null) {
        return { chosen: false, key: program, ids: new Set() };
      }
      const ids = answer.filter(opensOnLoad).slice(0, OPEN_ON_LOAD_LIMIT).map(id);
      return { chosen: true, key: program, ids: new Set(ids) };
    },
  });
  effect(() => {
    opened();
  });
  return {
    isOpen: (row) => opened().ids.has(id(row)),
    toggle: (row) =>
      opened.update((current) => {
        const next = new Set(current.ids);
        if (!next.delete(id(row))) next.add(id(row));
        return { ...current, ids: next };
      }),
  };
}
