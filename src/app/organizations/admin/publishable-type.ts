import { assertInInjectionContext, computed, inject, type Signal } from '@angular/core';
import type { ProgramType } from '../../../../convex/lib/programs';
import { AuthService } from '../../core/auth/auth.service';
import { api, injectQuery, skipToken } from '../../core/data/convex';
import { injectOfflineWithoutAnswer } from '../../offline/offline-without-answer';

export interface PublishableType {
  /** A failed or offline answer stops the wait and leaves the type open, because the server still refuses a publish. */
  readonly waiting: Signal<boolean>;
  readonly closed: Signal<boolean>;
}

export function injectPublishableType(type: ProgramType): PublishableType {
  assertInInjectionContext(injectPublishableType);
  const auth = inject(AuthService);
  const query = injectQuery(api.programs.publishableTypes, () =>
    auth.convexAuthenticated() ? {} : skipToken,
  );
  const offline = injectOfflineWithoutAnswer(() => [query]);
  return {
    waiting: computed(
      () => query.value() === undefined && query.error() === undefined && !offline(),
    ),
    closed: computed(() => {
      const types = query.value();
      return types !== undefined && !types.includes(type);
    }),
  };
}
