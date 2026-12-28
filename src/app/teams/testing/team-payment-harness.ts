import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { api } from '../../core/data/convex';
import { openAdmin } from '../../organizations/admin/testing/admin-harness';
import {
  CONFIGURED,
  PAYMENTS,
  type Payments,
} from '../../organizations/admin/testing/payments-harness';
import { LOAD_PAGE } from '../../shell/follow-link';
import { TeamPage } from '../team-page';

export type TeamPayment = NonNullable<FunctionReturnType<typeof api.payments.teamPayment>>;

export const TEAM_URL = '/app/teams/team_sharks';
export const TEAM_PAYMENT = 'payments:teamPayment';
export const PAYMENT_ID = 'payment_1' as Id<'payments'>;

export const SHARKS = {
  name: 'Sand Sharks',
  organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
  league: { name: 'Sunday Reverse Coed 4s', slug: 'sunday-reverse-coed-4s' },
  season: { name: 'Summer 2027', slug: 'summer-2027' },
  minimumRosterSize: 4,
  rosterCount: 1,
  roster: [{ rosterEntryId: 're_1', name: 'Tasha Greene', isCaptain: true, isViewer: true }],
  viewerIsCaptain: true,
  hasTeamPayment: true,
  viewerCanManage: true,
  viewerOnTeam: true,
  viewerTeamName: 'Sand Sharks',
};

export const DUE: TeamPayment = {
  state: 'due',
  paymentId: null,
  priceCents: 40_000,
  amountCents: 40_000,
  availability: 'available',
};
export const FEE_SHOWN: TeamPayment = { ...DUE, amountCents: 42_000, platformFeeCents: 2_000 };
export const PENDING: TeamPayment = { ...DUE, state: 'pending', paymentId: PAYMENT_ID };
export const PROCESSING: TeamPayment = { ...PENDING, state: 'processing' };
export const UNCONFIRMED: TeamPayment = { ...PENDING, unconfirmed: true };
export const PAID: TeamPayment = { ...PENDING, state: 'paid' };
export const PAID_OFFLINE: TeamPayment = { ...PAID, paymentId: null, paidOffline: true };
export const PARTLY_REFUNDED: TeamPayment = { ...PAID, adjustments: ['Partly refunded ($20.00)'] };
export const FAILED: TeamPayment = { ...DUE, state: 'failed' };

/** Opens the captain's page with the payment unanswered. `opened` collects the addresses it leaves for. */
export async function openLoadingTeamPayment(query = '', team: object = SHARKS) {
  const opened: string[] = [];
  TestBed.configureTestingModule({
    providers: [{ provide: LOAD_PAGE, useValue: (url: string) => opened.push(url) }],
  });
  const o = await openAdmin(
    [{ path: 'app/teams/:teamId', component: TeamPage }],
    `${TEAM_URL}${query}`,
  );
  o.acceptToken();
  await o.flush();
  o.subscription('teams:getForMember')!.emit(team);
  await o.flush();
  o.subscription('teamInvites:listPending')?.emit({ rows: [], total: 0 });
  o.subscription('teams:listForSeasonMember')!.emit({
    rows: [{ teamId: 'team_sharks', name: 'Sand Sharks', isViewerTeam: true }],
    total: 1,
  });
  await o.flush();
  const answer = async (payment: TeamPayment | null, payments: Partial<Payments> = {}) => {
    o.subscription(CONFIGURED)?.emit({ ...PAYMENTS, ...payments });
    o.subscription(TEAM_PAYMENT)!.emit(payment);
    await o.flush();
  };
  return { ...o, opened, answer };
}

export async function openTeamPayment(
  payment: TeamPayment | null,
  query?: string,
  payments?: Partial<Payments>,
  team?: object,
) {
  const o = await openLoadingTeamPayment(query, team);
  await o.answer(payment, payments);
  return o;
}
