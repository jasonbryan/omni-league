import { assertInInjectionContext, computed, type Signal } from '@angular/core';
import { injectOnline, type QueryRef } from '../core/data/convex';

export function injectOfflineWithoutAnswer(
  queries: () => readonly Pick<QueryRef<unknown>, 'value' | 'error'>[],
): Signal<boolean> {
  assertInInjectionContext(injectOfflineWithoutAnswer);
  const online = injectOnline();
  return computed(
    () =>
      !online() &&
      queries().some((query) => query.value() === undefined && query.error() === undefined),
  );
}
