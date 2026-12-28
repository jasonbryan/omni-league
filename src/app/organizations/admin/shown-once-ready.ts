import { linkedSignal, type Signal } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';

interface Readiness {
  organizationId: Id<'organizations'>;
  ready: boolean;
}

/**
 * Whether a section shows. It waits until the content above has its final height, so it does not show and
 * then move, and stays for an organization, because that content can load again when the connection returns.
 */
export function shownOnceReady(source: () => Readiness): Signal<boolean> {
  return linkedSignal<Readiness, boolean>({
    source,
    computation: ({ organizationId, ready }, before) =>
      ready || (before?.source.organizationId === organizationId && before.value),
  }).asReadonly();
}
