import { signal } from '@angular/core';
import type { SavedChange } from './saved-notice';

type Saves<Value extends string> = Partial<Record<Value, SavedChange>>;

/** What one opening of a row's panel saved, by value, for the row to say once the panel has closed. */
export class RowSaves<Value extends string> {
  private readonly shown = signal<{ rowId: string; saves: Saves<Value> } | null>(null);
  private made: Saves<Value> = {};

  clear(): void {
    this.made = {};
    this.shown.set(null);
  }

  add(value: Value, change: SavedChange): void {
    this.made = { ...this.made, [value]: change };
  }

  drop(value: Value): void {
    this.made = { ...this.made, [value]: undefined };
  }

  show(rowId: string): void {
    this.shown.set({ rowId, saves: this.made });
  }

  of(rowId: string, value: Value): SavedChange | null {
    const shown = this.shown();
    return shown?.rowId === rowId ? (shown.saves[value] ?? null) : null;
  }
}
