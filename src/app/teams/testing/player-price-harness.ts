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
import { SHARKS, TEAM_URL } from './team-payment-harness';

export type PlayerPayments = NonNullable<FunctionReturnType<typeof api.payments.playerPayments>>;
export type OwnPayment = PlayerPayments['own'][number];

export const PLAYER_PAYMENTS = 'payments:playerPayments';
export const OWN_ENTRY = 're_own' as Id<'rosterEntries'>;
export const MINOR_ENTRY = 're_leo' as Id<'rosterEntries'>;
export const CAPTAIN_ENTRY = 're_1' as Id<'rosterEntries'>;
export const PLAYER_PAYMENT_ID = 'payment_9' as Id<'payments'>;

const rosterRow = (rosterEntryId: string, name: string, more: object = {}) => ({
  rosterEntryId,
  name,
  isCaptain: false,
  isViewer: false,
  minor: null,
  viewerCanRename: false,
  viewerCanRemove: false,
  ...more,
});

/** Read by a player who is also the guardian of Leo R. */
export const PLAYER_TEAM = {
  ...SHARKS,
  hasTeamPayment: undefined,
  hasPlayerPrice: true,
  rosterCount: 3,
  roster: [
    rosterRow(CAPTAIN_ENTRY, 'Tasha Greene', { isCaptain: true }),
    rosterRow(OWN_ENTRY, 'Demo Player', { isViewer: true }),
    rosterRow(MINOR_ENTRY, 'Leo R.', { minor: { guardianName: 'Demo Player' } }),
  ],
  viewerIsCaptain: false,
  viewerCanManage: false,
};
export const TOURNAMENT_TEAM = {
  ...PLAYER_TEAM,
  league: undefined,
  season: undefined,
  tournament: {
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    startDate: '2027-01-09',
    hasPrice: true,
  },
};
export const MANAGED_TEAM = { ...PLAYER_TEAM, viewerCanManage: true, viewerOnTeam: false };

/** `PLAYER_TEAM` once its team price is paid, with the player and Leo R. added past the places it paid for. */
export const LATE_TEAM = { ...PLAYER_TEAM, inactiveEntryIds: [OWN_ENTRY, MINOR_ENTRY] };

/** `MANAGED_TEAM` as an organizer of the league reads it, with these entries' player price due. */
export const organizedTeam = (...dueEntryIds: Id<'rosterEntries'>[]) => ({
  ...MANAGED_TEAM,
  roster: MANAGED_TEAM.roster.map((row) => ({
    ...row,
    viewerCanRename: row.minor !== null,
    viewerCanRemove: !row.isCaptain,
    ...(dueEntryIds.some((id) => id === row.rosterEntryId) && { viewerCanMarkOffline: true }),
  })),
});

export const DUE: OwnPayment = {
  rosterEntryId: OWN_ENTRY,
  active: true,
  state: 'due',
  paymentId: null,
  priceCents: 6_000,
  amountCents: 6_000,
};
export const FEE_SHOWN: OwnPayment = { ...DUE, amountCents: 6_300, platformFeeCents: 300 };
export const PENDING: OwnPayment = { ...DUE, state: 'pending', paymentId: PLAYER_PAYMENT_ID };
export const PROCESSING: OwnPayment = { ...PENDING, state: 'processing' };
export const UNCONFIRMED: OwnPayment = { ...PENDING, unconfirmed: true };
export const PAID: OwnPayment = { ...PENDING, state: 'paid' };
export const PAID_OFFLINE: OwnPayment = { ...PAID, paymentId: null, paidOffline: true };
/** The most a payment can say: a refund and a dispute, after an earlier payment with both too. */
export const ADJUSTMENTS = [
  'Partly refunded ($20.00) · Disputed',
  'Earlier payment: Refunded · Dispute lost',
];
export const ADJUSTED: OwnPayment = { ...PAID, adjustments: ADJUSTMENTS };
export const FAILED: OwnPayment = { ...DUE, state: 'failed' };
export const TEAM_PAYING: OwnPayment = { ...DUE, state: 'team_payment_in_progress' };
export const inactive = (payment: OwnPayment): OwnPayment => ({ ...payment, active: false });
export const minors = (payment: OwnPayment): OwnPayment => ({
  ...payment,
  rosterEntryId: MINOR_ENTRY,
  minorName: 'Leo R.',
});

export const NEW_ENTRY: NonNullable<PlayerPayments['newEntry']> = {
  priceCents: 6_000,
  amountCents: 6_000,
  freePrepaidSlots: 0,
  teamPaymentInProgress: false,
};

export const ROWS: PlayerPayments['rows'] = [
  { rosterEntryId: CAPTAIN_ENTRY, state: 'paid' },
  { rosterEntryId: OWN_ENTRY, state: 'due' },
  { rosterEntryId: MINOR_ENTRY, state: 'processing' },
];

export const OFFLINE_ROWS: PlayerPayments['rows'] = [
  { rosterEntryId: CAPTAIN_ENTRY, state: 'paid', paidOffline: true },
  { rosterEntryId: OWN_ENTRY, state: 'due' },
  { rosterEntryId: MINOR_ENTRY, state: 'processing' },
];

export const ADJUSTED_ROWS: PlayerPayments['rows'] = [
  { rosterEntryId: CAPTAIN_ENTRY, state: 'paid', adjustments: ADJUSTMENTS },
  { rosterEntryId: OWN_ENTRY, state: 'due' },
  { rosterEntryId: MINOR_ENTRY, state: 'paid', adjustments: ['Dispute lost'] },
];

export const answerOf = (
  own: OwnPayment[],
  more: Partial<PlayerPayments> = {},
): PlayerPayments => ({
  own,
  availability: 'available',
  newEntry: own.length > 0 ? NEW_ENTRY : null,
  ...more,
});

/** Opens the page with the player payments unanswered. `opened` collects the addresses it leaves for. */
export async function openLoadingPlayerPrice(query = '', team: object = PLAYER_TEAM) {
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
  const answer = async (payments: PlayerPayments | null, configured: Partial<Payments> = {}) => {
    o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...configured });
    o.subscription(PLAYER_PAYMENTS)!.emit(payments);
    await o.flush();
  };
  return { ...o, opened, answer };
}

export async function openPlayerPrice(
  payments: PlayerPayments | null,
  { query, team, ...configured }: { query?: string; team?: object } & Partial<Payments> = {},
) {
  const o = await openLoadingPlayerPrice(query, team);
  await o.answer(payments, configured);
  return o;
}

/** Presses the page's Add a minor button, which opens the panel over the page. */
export async function openMinorPanel(o: Awaited<ReturnType<typeof openLoadingPlayerPrice>>) {
  [...o.page.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === 'Add a minor')!
    .click();
  await o.flush();
}
