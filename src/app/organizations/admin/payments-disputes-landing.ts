import { Injectable, inject } from '@angular/core';
import { FragmentLanding } from '../../core/fragment-landing';
import { AdminContext } from './admin-context';
import { adminPath } from './admin-path';

export const DISPUTES_FRAGMENT = 'disputes';
const PAYMENTS = 'payments';

/** Provided by the admin area, as `CreateFormLanding` is and for the same reason. */
@Injectable()
export class PaymentsDisputesLanding extends FragmentLanding {
  constructor() {
    const context = inject(AdminContext);
    super({
      atLoad: (snapshot) =>
        snapshot.firstChild?.url.map((segment) => segment.path).join('/') === PAYMENTS &&
        snapshot.fragment === DISPUTES_FRAGMENT,
      atArrival: (path, fragment) =>
        path === adminPath(context.slug(), PAYMENTS) && fragment === DISPUTES_FRAGMENT,
    });
  }
}
