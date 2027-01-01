import { effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

export const CANCELLED = 'cancelled';

export const NOT_OPENED = 'not_opened';
export const REGISTER_NOT_OPENED = 'register_not_opened';

export function returnedTo(
  returned: string | null,
  named: string | null,
  id: string,
): string | null {
  const needsName = returned === CANCELLED || returned === NOT_OPENED;
  return needsName && named !== id ? null : returned;
}

export function injectCheckoutReturn<Name extends string>(
  names: readonly Name[],
  answered: () => boolean,
): Record<Name, string | null> {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const { queryParamMap } = route.snapshot;
  const returned = Object.fromEntries(
    names.map((name) => [name, queryParamMap.get(name)]),
  ) as Record<Name, string | null>;
  if (names.every((name) => returned[name] === null)) return returned;

  const cleaning = effect(() => {
    if (!answered()) return;
    cleaning.destroy();
    untracked(
      () =>
        void router.navigate([], {
          relativeTo: route,
          queryParams: Object.fromEntries(names.map((name) => [name, null])),
          queryParamsHandling: 'merge',
          replaceUrl: true,
        }),
    );
  });
  return returned;
}
