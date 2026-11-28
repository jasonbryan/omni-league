import { assertInInjectionContext, computed, type Signal } from '@angular/core';
import { injectOnline, type QueryRef } from '../core/data/convex';

/**
 * True while `online` is false and a listed query has neither a value nor an error.
 *
 * A query skipped with `skipToken` has no answer, whether it waits on auth (a kept session never sets
 * `convexAuthenticated` offline) or on anything else. A caller therefore lists a query that is skipped
 * for another reason (`tournaments.getForCopy` with no `?copyOf=`) only while it waits on it; otherwise a
 * page that loaded online would turn into the not-saved view when it goes offline.
 */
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
