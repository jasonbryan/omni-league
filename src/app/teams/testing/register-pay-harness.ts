import { onTestFinished, vi } from 'vitest';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../../../../convex/_generated/dataModel';
import type { api } from '../../core/data/convex';
import { Elsewhere, openAdmin } from '../../organizations/admin/testing/admin-harness';
import {
  CONFIGURED,
  PAYMENTS,
  type Payments,
} from '../../organizations/admin/testing/payments-harness';
import { REPLACE_PAGE } from '../../payments/checkout-after-form';
import { LOAD_PAGE } from '../../shell/follow-link';
import { RegisterFreeAgentPage } from '../register-free-agent-page';
import { RegisterTeamPage } from '../register-team-page';
import { RegisterTournamentTeamPage } from '../register-tournament-team-page';

type SeasonAnswer = NonNullable<FunctionReturnType<typeof api.seasons.getForRegistration>>;
type TournamentAnswer = NonNullable<FunctionReturnType<typeof api.tournaments.getForRegistration>>;
/** What both answers share, so one test can change either. */
type Prices = Pick<
  TournamentAnswer,
  'teamPayment' | 'playerPayment' | 'payments' | 'isFull' | 'team' | 'waitlist'
>;

export const START = 'payments:start';
export const CHECKOUT = 'https://checkout.example.test/cs_1';

export const FEE_SHOWN = {
  teamPayment: { priceCents: 40_000, amountCents: 42_000, platformFeeCents: 2_000 },
} satisfies Partial<Prices>;
export const FULL = { isFull: true } satisfies Partial<Prices>;
export const UNAVAILABLE = { payments: 'unavailable' } satisfies Partial<Prices>;
export const NOT_CONFIGURED = { payments: 'not_configured' } satisfies Partial<Prices>;
export const NO_PRICE = { teamPayment: null, payments: null } satisfies Partial<Prices>;
/** What the page's query answers once the press has registered the team, while Checkout opens. */
export const REGISTERED = {
  team: { teamId: 'team_sharks' as never, name: 'Sand Sharks', isCaptain: true, rosterCount: 1 },
} satisfies Partial<Prices>;

const PRICED = {
  organizationName: 'Gulf Coast Sport & Social',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  minimumRosterSize: 4,
  isFull: false,
  team: null,
  waitlist: null,
  teamPayment: { priceCents: 40_000, amountCents: 40_000 },
  playerPayment: null,
  payments: 'available',
} as const;

const PRICED_SEASON: SeasonAnswer = {
  ...PRICED,
  leagueName: 'Sunday Reverse Coed 4s',
  seasonName: 'Summer 2027',
  formatName: '4v4',
  freeAgent: null,
};

const PRICED_TOURNAMENT: TournamentAnswer = {
  ...PRICED,
  name: 'Gulf Coast Beach Open',
  divisionLabel: 'Coed · 4v4 · Open',
  maximumTeams: 16,
};

export const PLAYER_PRICED = {
  teamPayment: null,
  playerPayment: { priceCents: 6_000, amountCents: 6_000 },
} satisfies Partial<Prices>;
export const PLAYER_PRICED_FEE_SHOWN = {
  teamPayment: null,
  playerPayment: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
} satisfies Partial<Prices>;

interface RegisterPage<Answer> {
  subject: 'season' | 'tournament';
  priced: Answer;
  registration: string;
  register: string;
  route: string;
  component: Type<unknown>;
  url: string;
  /** The public page the form came from. */
  parentPath: string;
}

export const SEASON: RegisterPage<SeasonAnswer> = {
  subject: 'season',
  priced: PRICED_SEASON,
  registration: 'seasons:getForRegistration',
  register: 'teams:register',
  route: 'app/register/:orgSlug/:leagueSlug/:seasonSlug/team',
  component: RegisterTeamPage,
  url: '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/team',
  parentPath:
    '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027',
};

export const TOURNAMENT: RegisterPage<TournamentAnswer> = {
  subject: 'tournament',
  priced: PRICED_TOURNAMENT,
  registration: 'tournaments:getForRegistration',
  register: 'teams:registerForTournamentOrWaitlist',
  route: 'app/organizations/:orgSlug/tournaments/:tournamentSlug/register',
  component: RegisterTournamentTeamPage,
  url: '/app/organizations/gulf-coast-sport-social/tournaments/gulf-coast-beach-open/register',
  parentPath: '/organizations/gulf-coast-sport-social/tournaments/gulf-coast-beach-open',
};

/** A season with a player price and no team price. */
export const FREE_AGENT: RegisterPage<SeasonAnswer> = {
  ...SEASON,
  priced: {
    ...PRICED_SEASON,
    ...PLAYER_PRICED,
    freeAgentPayment: { priceCents: 6_000, amountCents: 6_000 },
  },
  register: 'freeAgents:register',
  route: 'app/register/:orgSlug/:leagueSlug/:seasonSlug/free-agent',
  component: RegisterFreeAgentPage,
  url: '/app/register/gulf-coast-sport-social/sunday-reverse-coed-4s/summer-2027/free-agent',
};

export const FREE_AGENT_ROW = {
  freeAgentId: 'fa_1' as Id<'freeAgents'>,
  status: 'waiting',
  registeredAt: Date.parse('2027-05-01T18:00:00Z'),
} as const;

/** `replaced` and `loaded` collect the addresses the page leaves for, in place of itself and after itself. */
export async function openRegister<Answer>(
  { priced, registration, register, route, component, url }: RegisterPage<Answer>,
  first: Partial<Answer> = {},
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
      { path: route, component },
      { path: '**', component: Elsewhere },
    ],
    url,
  );
  await o.flush();
  o.acceptToken();
  await o.flush();
  /** The page's query answers with the priced season or tournament, changed as given. */
  const answer = async (changes: Partial<Answer> = {}) => {
    o.subscription(registration)!.emit({ ...priced, ...changes });
    await o.flush();
  };
  if (payments !== null) o.convex.answerEvery(CONFIGURED, { ...PAYMENTS, ...payments });
  await answer(first);

  const submitButton = () => o.page.querySelector<HTMLButtonElement>('button[type="submit"]');
  const press = async (name = 'Sand Sharks') => {
    const input = o.page.querySelector<HTMLInputElement>('#team-name');
    if (input !== null) {
      input.value = name;
      input.dispatchEvent(new Event('input'));
      await o.harness.fixture.whenStable();
    }
    submitButton()!.focus();
    submitButton()!.click();
    await o.flush();
  };
  const callsOf = (name: string) => o.convex.calls.filter((call) => call.name === name);
  /** The server registers the team; the page's own answer comes with it. */
  const registered = async () => {
    o.subscription(registration)!.emit({ ...priced, ...REGISTERED });
    callsOf(register).at(-1)!.resolve({
      status: 'registered',
      teamId: 'team_sharks',
      rosterEntryId: 're_1',
    });
    await o.flush();
  };
  return { ...o, replaced, loaded, answer, submitButton, press, callsOf, registered };
}
