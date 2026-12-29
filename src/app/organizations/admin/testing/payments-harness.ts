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

export type OpenDisputes = FunctionReturnType<typeof api.payments.openDisputes>;

export type OpenDispute = OpenDisputes['disputes'][number];

export type PlatformBill = FunctionReturnType<typeof api.billing.platformBills>[number];

type PlatformBillId = NonNullable<PlatformBill['platformBillId']>;

export const PAYMENTS_URL = `/app/organizations/${COASTAL.slug}/payments`;
export const PAYMENTS_ROUTES = adminRoutes(AdminArea, [
  { path: 'payments', component: AdminPayments },
]);
export const STATUS = 'stripeConnect:status';
export const CONFIGURED = 'payments:configured';
export const OPEN_DISPUTES = 'payments:openDisputes';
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

const paymentId = (id: string) => id as OpenDispute['paymentId'];

export const NO_DISPUTES: OpenDisputes = { disputes: [], capped: false };
export const TEAM_DISPUTE: OpenDispute = {
  paymentId: paymentId('pay_team'),
  name: 'Net Results',
  details: ['Coed 4s', 'Winter 2027', 'Team price'],
  amountCents: 24_000,
  needsResponse: true,
  respondBy: Date.parse('2099-01-11T18:00:00Z'),
};
export const CAMP_DISPUTE: OpenDispute = {
  paymentId: paymentId('pay_camp'),
  name: 'Junior Beach Volleyball Camp',
  details: ['Registration: Maya T.'],
  amountCents: 9_500,
  needsResponse: false,
};
/** Of an account the organization disconnected, past its date. */
export const OLD_ACCOUNT_DISPUTE: OpenDispute = {
  paymentId: paymentId('pay_old_account'),
  name: 'Free agent',
  details: ['Sunday Soccer', 'Fall 2026', 'Player price: Sam R.'],
  amountCents: 4_500,
  needsResponse: true,
  respondBy: Date.parse('2026-10-09T18:00:00Z'),
  disconnected: true,
};
export const DISPUTES: OpenDisputes = {
  disputes: [TEAM_DISPUTE, CAMP_DISPUTE, OLD_ACCOUNT_DISPUTE],
  capped: false,
};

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
export async function openLoadingPayments(
  query = '',
  overdueBills?: OverdueBills,
  role: AdminOrganization['role'] = 'owner',
) {
  const opened: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: LOAD_PAGE, useValue: (url: string) => opened.push(url) }],
  });
  const o = await openAdmin(PAYMENTS_ROUTES, `${PAYMENTS_URL}${query}`);
  const answerContextAs = async (as: AdminOrganization['role']) => {
    o.subscription(GET_ADMIN_CONTEXT)!.emit({ ...COASTAL, role: as, overdueBills });
    await o.flush();
  };
  o.acceptToken();
  await answerContextAs(role);
  const answer = async (account: Account, payments: Partial<Payments> = {}) => {
    o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, ...payments });
    o.subscription(STATUS)!.emit(account);
    await o.flush();
  };
  const answerDisputes = async (disputes: OpenDisputes) => {
    o.subscription(OPEN_DISPUTES)!.emit(disputes);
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
  return { ...o, opened, answer, answerContextAs, answerDisputes, answerBill, answerPlatformBills };
}

export async function openPayments(
  account: Account,
  {
    query,
    disputes = NO_DISPUTES,
    bill = NO_FEES,
    platformBills = [],
    overdueBills,
    role,
    ...payments
  }: {
    query?: string;
    disputes?: OpenDisputes;
    bill?: NextBill;
    platformBills?: PlatformBill[];
    overdueBills?: OverdueBills;
    role?: AdminOrganization['role'];
  } & Partial<Payments> = {},
) {
  const o = await openLoadingPayments(query, overdueBills, role);
  await o.answer(account, payments);
  await o.answerDisputes(disputes);
  await o.answerBill(bill);
  await o.answerPlatformBills(platformBills);
  return o;
}
