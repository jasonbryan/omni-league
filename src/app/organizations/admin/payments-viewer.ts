import { mayInOrganization } from '../../../../convex/lib/permissions';
import { adminPath } from './admin-path';

/** What the viewer may do about the organization's Stripe account and platform bills. */
export interface PaymentsViewer {
  /** The Payments page; `null` for a viewer who may not open it. */
  readonly href: string | null;
  readonly mayConnect: boolean;
  readonly mayPay: boolean;
}

export function paymentsViewer(
  role: string | null | undefined,
  organizationSlug: string,
): PaymentsViewer {
  return {
    href: mayInOrganization(role, 'viewPayments') ? adminPath(organizationSlug, 'payments') : null,
    mayConnect: mayInOrganization(role, 'connectStripe'),
    mayPay: mayInOrganization(role, 'payPlatformBill'),
  };
}
