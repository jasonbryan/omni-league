import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../../core/data/convex';
import { LOAD_PAGE } from '../../../shell/follow-link';
import { AdminArea } from '../admin-area';
import { AdminPayments } from '../admin-payments';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin } from './admin-harness';

export type Account = FunctionReturnType<typeof api.stripeConnect.status>;

export type Payments = FunctionReturnType<typeof api.payments.configured>;

export const PAYMENTS_URL = `/app/organizations/${COASTAL.slug}/payments`;
export const PAYMENTS_ROUTES = adminRoutes(AdminArea, [
  { path: 'payments', component: AdminPayments },
]);
export const STATUS = 'stripeConnect:status';
export const CONFIGURED = 'payments:configured';

export const PAYMENTS: Payments = { configured: true, simulated: false };

export const NOT_CONNECTED: Account = {
  connected: false,
  status: null,
  requirementsAreDue: false,
  checking: false,
  checkFailed: false,
};
export const REVIEWING: Account = { ...NOT_CONNECTED, connected: true, status: 'onboarding' };
export const DETAILS_DUE: Account = { ...REVIEWING, requirementsAreDue: true };
export const RESTRICTED: Account = { ...DETAILS_DUE, status: 'restricted' };
export const ACTIVE: Account = { ...REVIEWING, status: 'active' };

/** Opens the page with its queries unanswered. `opened` collects the addresses it leaves for. */
export async function openLoadingPayments(query = '') {
  const opened: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: LOAD_PAGE, useValue: (url: string) => opened.push(url) }],
  });
  const o = await openAdmin(PAYMENTS_ROUTES, `${PAYMENTS_URL}${query}`);
  o.acceptToken();
  o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
  await o.flush();
  const answer = async (account: Account, payments: Partial<Payments> = {}) => {
    o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, ...payments });
    o.subscription(STATUS)!.emit(account);
    await o.flush();
  };
  return { ...o, opened, answer };
}

export async function openPayments(
  account: Account,
  { query, ...payments }: { query?: string } & Partial<Payments> = {},
) {
  const o = await openLoadingPayments(query);
  await o.answer(account, payments);
  return o;
}
