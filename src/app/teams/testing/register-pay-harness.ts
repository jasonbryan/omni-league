import { onTestFinished, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../core/data/convex';
import { Elsewhere, openAdmin } from '../../organizations/admin/testing/admin-harness';
import {
  CONFIGURED,
  PAYMENTS,
  type Payments,
} from '../../organizations/admin/testing/payments-harness';
import { REPLACE_PAGE } from '../../payments/checkout-after-form';
import { LOAD_PAGE } from '../../shell/follow-link';
import { RegisterTeamPage } from '../register-team-page';

type Registration = NonNullable<FunctionReturnType<typeof api.seasons.getForRegistration>>;

export const GET_REGISTRATION = 'seasons:getForRegistration';
export const REGISTER = 'teams:register';
export const START = 'payments:start';
export const CHECKOUT = 'https://checkout.example.test/cs_1';
export const REGISTER_URL =
  '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/team';
export const SEASON_PATH =
  '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027';

export const PRICED: Registration = {
  organizationName: 'Gulf Coast Sport & Social',
  leagueName: 'Sunday Reverse Coed 4s',
  seasonName: 'Summer 2027',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  formatName: '4v4',
  minimumRosterSize: 4,
  isFull: false,
  team: null,
  freeAgent: null,
  waitlist: null,
  teamPayment: { priceCents: 40_000, amountCents: 40_000 },
  playerPayment: null,
  payments: 'available',
};
export const PRICED_FEE_SHOWN: Registration = {
  ...PRICED,
  teamPayment: { priceCents: 40_000, amountCents: 42_000, platformFeeCents: 2_000 },
};
export const PRICED_FULL: Registration = { ...PRICED, isFull: true, maxTeams: 8 };
export const PRICED_UNAVAILABLE: Registration = { ...PRICED, payments: 'unavailable' };
export const PRICED_NOT_CONFIGURED: Registration = { ...PRICED, payments: 'not_configured' };
export const PLAYER_PRICED: Registration = {
  ...PRICED,
  teamPayment: null,
  playerPayment: { priceCents: 6_000, amountCents: 6_000 },
};
export const PLAYER_PRICED_FEE_SHOWN: Registration = {
  ...PLAYER_PRICED,
  playerPayment: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
};
export const FREE: Registration = { ...PRICED, teamPayment: null, payments: null };

/** What the season answers once the press has registered the team, while Checkout opens. */
export const REGISTERED: Registration = {
  ...PRICED,
  team: { teamId: 'team_sharks' as never, name: 'Sand Sharks', isCaptain: true, rosterCount: 1 },
};

/** `replaced` and `loaded` collect the addresses the page leaves for, in place of itself and after itself. */
export async function openRegister(
  registration: Registration,
  payments: Partial<Payments> | null = {},
) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-05-01T18:00:00Z') });
  onTestFinished(() => {
    vi.useRealTimers();
  });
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
        path: 'app/register/:orgSlug/:leagueSlug/:seasonSlug/team',
        component: RegisterTeamPage,
      },
      { path: '**', component: Elsewhere },
    ],
    REGISTER_URL,
  );
  await o.flush();
  o.acceptToken();
  await o.flush();
  const answer = async (value: Registration) => {
    o.subscription(GET_REGISTRATION)!.emit(value);
    await o.flush();
  };
  if (payments !== null) o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...payments });
  await answer(registration);

  const submitButton = () => o.page.querySelector<HTMLButtonElement>('button[type="submit"]');
  const press = async (name = 'Sand Sharks') => {
    const input = o.page.querySelector<HTMLInputElement>('#team-name')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await o.harness.fixture.whenStable();
    submitButton()!.focus();
    submitButton()!.click();
    await o.flush();
  };
  const callsOf = (name: string) => o.convex.calls.filter((call) => call.name === name);
  /** The server registers the team; the season's own answer comes with it. */
  const registered = async () => {
    o.subscription(GET_REGISTRATION)!.emit(REGISTERED);
    callsOf(REGISTER).at(-1)!.resolve({
      status: 'registered',
      teamId: 'team_sharks',
      rosterEntryId: 're_1',
    });
    await o.flush();
  };
  return { ...o, replaced, loaded, answer, submitButton, press, callsOf, registered };
}
