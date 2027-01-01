import { linkedSignal, type Signal } from '@angular/core';
import type { Id } from '../../../../convex/_generated/dataModel';

interface Readiness {
  organizationId: Id<'organizations'>;
  ready: boolean;
}

export function shownOnceReady(source: () => Readiness): Signal<boolean> {
  return linkedSignal<Readiness, boolean>({
    source,
    computation: ({ organizationId, ready }, before) =>
      ready || (before?.source.organizationId === organizationId && before.value),
  }).asReadonly();
}
