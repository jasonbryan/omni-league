import { onTestFinished } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';
import { captureTeamInviteToken } from '../../invites/capture-invite-token';
import { TEAM_INVITE_TOKEN_KEY } from '../../invites/invite-token-store';
import { Elsewhere, ME, openAdmin } from '../../organizations/admin/testing/admin-harness';
import {
  CONFIGURED,
  PAYMENTS,
  type Payments,
} from '../../organizations/admin/testing/payments-harness';
import { REPLACE_PAGE } from '../../payments/checkout-after-form';
import type { NewEntryQuote } from '../../payments/new-entry-payment';
import { LOAD_PAGE } from '../../shell/follow-link';
import { JoinTeamPage } from '../join-team-page';
import { MINOR_ENTRY, NEW_ENTRY, OWN_ENTRY } from './player-price-harness';

type Invite = Extract<FunctionReturnType<typeof api.teamInvites.getByToken>, { status: 'valid' }>;
type Joined = FunctionReturnType<typeof api.teamInvites.accept>;

export const TOKEN = 'teamtokenABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_abc';
export const GET_BY_TOKEN = 'teamInvites:getByToken';
export const ACCEPT = 'teamInvites:accept';
export const START = 'payments:start';
export const CHECKOUT = 'https://checkout.example.test/cs_1';

const FEE_QUOTE: NewEntryQuote = { ...NEW_ENTRY, amountCents: 6_300, platformFeeCents: 300 };
const SPLIT_QUOTE: NewEntryQuote = {
  ...NEW_ENTRY,
  priceCents: 3_000,
  amountCents: 3_150,
  platformFeeCents: 150,
  freePrepaidSlots: 1,
};

export const PRICED: Invite = {
  status: 'valid',
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  leagueName: 'Sunday Reverse Coed 4s',
  organizationName: 'Gulf Coast Sport & Social',
  expiresAt: Date.UTC(2027, 4, 20, 12),
  playerPayment: NEW_ENTRY,
  payments: 'available',
};
export const FEE_SHOWN: Invite = { ...PRICED, playerPayment: FEE_QUOTE };
export const TEAM_PAYING: Invite = {
  ...PRICED,
  playerPayment: { ...NEW_ENTRY, teamPaymentInProgress: true },
};
export const UNAVAILABLE: Invite = { ...PRICED, payments: 'unavailable' };
/** One place is paid for, while no payment can be taken. */
export const COVERED: Invite = {
  ...PRICED,
  playerPayment: SPLIT_QUOTE,
  payments: 'unavailable',
};
export const NOT_CONFIGURED: Invite = { ...PRICED, payments: 'not_configured' };
export const FREE: Invite = { ...PRICED, playerPayment: null, payments: null };

const JOINED = {
  teamId: 'team_sharks' as Joined['teamId'],
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  captainName: 'Tasha Greene',
};
export const JOINED_SELF: Joined = {
  ...JOINED,
  joinedSelf: true,
  minorName: null,
  rosterEntryId: OWN_ENTRY,
  minorRosterEntryId: null,
};
export const JOINED_MINOR: Joined = {
  ...JOINED,
  joinedSelf: false,
  minorName: 'Leo Ray',
  rosterEntryId: null,
  minorRosterEntryId: MINOR_ENTRY,
};
export const JOINED_BOTH: Joined = {
  ...JOINED_MINOR,
  joinedSelf: true,
  rosterEntryId: OWN_ENTRY,
};

/** `replaced` and `loaded` collect the addresses the page leaves for, in place of itself and after itself. */
export async function openJoin(
  invite: Invite,
  { signedIn = true, ...payments }: { signedIn?: boolean } & Partial<Payments> = {},
) {
  sessionStorage.setItem(TEAM_INVITE_TOKEN_KEY, TOKEN);
  onTestFinished(() => sessionStorage.clear());
  const replaced: string[] = [];
  const loaded: string[] = [];
  TestBed.configureTestingModule({
    providers: [
      { provide: REPLACE_PAGE, useValue: (url: string) => replaced.push(url) },
      { provide: LOAD_PAGE, useValue: (url: string) => loaded.push(url) },
    ],
  });
  const o = await openAdmin(
    [
      {
        path: 'teams/join',
        component: JoinTeamPage,
        canActivate: [captureTeamInviteToken],
        runGuardsAndResolvers: 'always',
      },
      { path: '**', component: Elsewhere },
    ],
    '/teams/join',
    { signedIn },
  );
  o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...payments });
  if (signedIn) o.acceptToken();
  o.convex.answerEvery(ME, { name: 'Demo Player' });
  const answer = async (value: Invite | { status: 'invalid' }) => {
    o.subscription(GET_BY_TOKEN)!.emit(value);
    await o.flush();
  };
  await answer(invite);

  const submitButton = () => o.page.querySelector<HTMLButtonElement>('button[type="submit"]');
  const press = async () => {
    submitButton()!.focus();
    submitButton()!.click();
    await o.flush();
  };
  const choose = async ({ self = true, minorName }: { self?: boolean; minorName?: string }) => {
    if (!self) o.page.querySelector<HTMLElement>('#join-self')!.click();
    if (minorName !== undefined) {
      o.page.querySelector<HTMLElement>('#join-minor')!.click();
      await o.flush();
      const input = o.page.querySelector<HTMLInputElement>('#minor-name')!;
      input.value = minorName;
      input.dispatchEvent(new Event('input'));
    }
    await o.flush();
  };
  const callsOf = (name: string) => o.convex.calls.filter((call) => call.name === name);
  /** The server uses the invite up; the invite's own answer comes first. */
  const joins = async (joined: Joined = JOINED_SELF) => {
    o.subscription(GET_BY_TOKEN)!.emit({ status: 'invalid' });
    callsOf(ACCEPT).at(-1)!.resolve(joined);
    await o.flush();
  };
  return { ...o, replaced, loaded, answer, submitButton, press, choose, callsOf, joins };
}
