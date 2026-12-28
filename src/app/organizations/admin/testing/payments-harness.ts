import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../../core/data/convex';
import { LOAD_PAGE } from '../../../shell/follow-link';
import { AdminArea } from '../admin-area';
import type { AdminOrganization } from '../admin-context';
import { AdminPayments } from '../admin-payments';
import { adminRoutes, COASTAL, GET_ADMIN_CONTEXT, openAdmin } from './admin-harness';

export type Account = FunctionReturnType<typeof api.stripeConnect.status>;

export type Payments = FunctionReturnType<typeof api.payments.configured>;

export type NextBill = FunctionReturnType<typeof api.billing.nextBill>;

export type PlatformBill = FunctionReturnType<typeof api.billing.platformBills>[number];

type PlatformBillId = NonNullable<PlatformBill['platformBillId']>;

export const PAYMENTS_URL = `/app/organizations/${COASTAL.slug}/payments`;
export const PAYMENTS_ROUTES = adminRoutes(AdminArea, [
  { path: 'payments', component: AdminPayments },
]);
export const STATUS = 'stripeConnect:status';
export const CONFIGURED = 'payments:configured';
export const NEXT_BILL = 'billing:nextBill';
export const PLATFORM_BILLS = 'billing:platformBills';

export const PAYMENTS: Payments = { configured: true, simulated: false };

export const NOT_CONNECTED: Account = {
  connected: false,
  status: null,
  requirementsAreDue: false,
  checking: false,
  checkFailed: false,
};
export const DISCONNECTED: Account = { ...NOT_CONNECTED, disconnected: true };
export const REVIEWING: Account = { ...NOT_CONNECTED, connected: true, status: 'onboarding' };
export const DETAILS_DUE: Account = { ...REVIEWING, requirementsAreDue: true };
export const RESTRICTED: Account = { ...DETAILS_DUE, status: 'restricted' };
export const ACTIVE: Account = { ...REVIEWING, status: 'active' };

export const NO_FEES: NextBill = { groups: [], totalCents: 0, more: false };
export const FEES: NextBill = {
  groups: [
    {
      leagueName: 'Coed 7v7 Rec',
      seasonName: 'Spring 2027',
      reason: 'free_season',
      count: 3,
      amountCents: 600,
    },
    {
      leagueName: 'Sunday Reverse Coed 4s',
      seasonName: 'Fall 2027',
      reason: 'shortfall',
      count: 1,
      amountCents: 400,
    },
  ],
  totalCents: 1_000,
  more: false,
};

export const UNDER_FIRST_BILL_LIMIT: NextBill = {
  ...FEES,
  firstBillLimit: { capCents: 10_000, owedCents: 9_600 },
};

const programFee = (name: string, count: number): NextBill['groups'][number] => ({
  leagueName: COASTAL.name,
  seasonName: name,
  programName: name,
  reason: 'free_season',
  count,
  amountCents: count * 200,
});
export const PROGRAM_FEES: NextBill = {
  groups: [programFee('Junior Beach Volleyball Camp', 3), programFee('Thursday Drop-in Clinic', 1)],
  totalCents: 800,
  more: false,
};

export const PAID_BILL: PlatformBill = {
  period: '2026-11',
  amountCents: 1_200,
  status: 'paid',
  dueAt: null,
  hostedInvoiceUrl: null,
};
export const OPEN_BILL: PlatformBill = {
  period: '2026-12',
  amountCents: 2_850,
  status: 'open',
  dueAt: Date.parse('2027-01-15T18:00:00Z'),
  hostedInvoiceUrl: 'https://invoice.example.test/in_december',
};

export const PAST_DUE_BILL: PlatformBill = {
  period: '2026-11',
  amountCents: 1_200,
  status: 'open',
  pastDue: true,
  dueAt: Date.parse('2026-12-15T18:00:00Z'),
  hostedInvoiceUrl: 'https://invoice.example.test/in_november',
};

/** The month's own bill, and the one closed when the organization disconnected its account in that month. */
export const TWO_BILLS_IN_A_MONTH: PlatformBill[] = [
  { ...PAID_BILL, period: '2026-12', platformBillId: 'bill_month' as PlatformBillId },
  {
    ...OPEN_BILL,
    platformBillId: 'bill_disconnect' as PlatformBillId,
    closedOnDisconnect: true,
  },
];

type OverdueBills = NonNullable<AdminOrganization['overdueBills']>;

export const ONE_OVERDUE: OverdueBills = {
  count: 1,
  amountCents: 1_200,
  hostedInvoiceUrl: 'https://invoice.example.test/in_november',
};

/** Opens the page with its queries unanswered. `opened` collects the addresses it leaves for. */
export async function openLoadingPayments(query = '', overdueBills?: OverdueBills) {
  const opened: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: LOAD_PAGE, useValue: (url: string) => opened.push(url) }],
  });
  const o = await openAdmin(PAYMENTS_ROUTES, `${PAYMENTS_URL}${query}`);
  o.acceptToken();
  o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, overdueBills });
  await o.flush();
  const answer = async (account: Account, payments: Partial<Payments> = {}) => {
    o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, ...payments });
    o.subscription(STATUS)!.emit(account);
    await o.flush();
  };
  const answerBill = async (bill: NextBill) => {
    o.subscription(NEXT_BILL)!.emit(bill);
    await o.flush();
  };
  const answerPlatformBills = async (bills: PlatformBill[]) => {
    o.subscription(PLATFORM_BILLS)!.emit(bills);
    await o.flush();
  };
  return { ...o, opened, answer, answerBill, answerPlatformBills };
}

export async function openPayments(
  account: Account,
  {
    query,
    bill = NO_FEES,
    platformBills = [],
    overdueBills,
    ...payments
  }: {
    query?: string;
    bill?: NextBill;
    platformBills?: PlatformBill[];
    overdueBills?: OverdueBills;
  } & Partial<Payments> = {},
) {
  const o = await openLoadingPayments(query, overdueBills);
  await o.answer(account, payments);
  await o.answerBill(bill);
  await o.answerPlatformBills(platformBills);
  return o;
}
