import { effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

/** What the address holds in place of the payment's id when the payer left Checkout. */
export const CANCELLED = 'cancelled';

/** What the address holds when a form registered the payer and its Checkout then did not open. */
export const NOT_OPENED = 'not_opened';
/** `NOT_OPENED`, for a captain who pays the player price as they register the team. */
export const REGISTER_NOT_OPENED = 'register_not_opened';

/** What the address says of the price of `id`: it names whose Checkout was left or did not open, while a payment's id names its own. */
export function returnedTo(
  returned: string | null,
  named: string | null,
  id: string,
): string | null {
  const needsName = returned === CANCELLED || returned === NOT_OPENED;
  return needsName && named !== id ? null : returned;
}

/**
 * What Checkout put in the address it came back to, by parameter. The parameters go once `answered`, so
 * Back and a reload do not replay them, and a reload before then still acts on them.
 */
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
