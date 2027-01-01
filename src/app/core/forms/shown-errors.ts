import { linkedSignal, type Signal, type WritableSignal } from '@angular/core';

export class ShownUntilValid {
  private readonly state: WritableSignal<boolean>;

  readonly shown: Signal<boolean>;

  constructor(
    private readonly invalid: () => boolean,
    private readonly changed: () => boolean,
    private readonly rule: () => unknown = () => null,
  ) {
    this.state = linkedSignal<{ invalid: boolean; rule: unknown }, boolean>({
      source: () => ({ invalid: this.invalid(), rule: this.rule() }),
      computation: ({ invalid, rule }, previous) =>
        invalid && previous !== undefined && (previous.value || previous.source.rule !== rule),
    });
    this.shown = this.state.asReadonly();
  }

  left(): void {
    if (this.invalid() && this.changed()) this.state.set(true);
  }

  submitted(): void {
    this.state.set(this.invalid());
  }

  hide(): void {
    this.state.set(false);
  }
}

export function changedSince(value: () => unknown): WritableSignal<boolean> {
  const changed = linkedSignal<unknown, boolean>({
    source: value,
    computation: (_value, previous) => previous !== undefined,
  });
  changed();
  return changed;
}

export function focusLeftGroup(event: FocusEvent): boolean {
  const group = event.currentTarget as Node;
  const next = event.relatedTarget;
  return !(next instanceof Node && group.contains(next));
}
