import { mayInOrganization } from '../../../../convex/lib/permissions';
import { adminPath } from './admin-path';

export interface PaymentsViewer {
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
