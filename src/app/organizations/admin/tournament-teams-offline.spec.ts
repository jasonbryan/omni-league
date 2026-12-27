import type { Routes } from '@angular/router';
import {
  MARK_OFFLINE,
  OFFLINE_QUOTE,
  offlineQuote,
  refusedQuote,
} from '../../payments/testing/offline-quote';
import { COASTAL, Elsewhere, openAdmin, text } from './testing/admin-harness';
import { TournamentPage } from './tournament-page';

const ROUTES: Routes = [
  { path: 'app/organizations/:orgSlug/tournaments/:tournamentSlug', component: TournamentPage },
  { path: '**', component: Elsewhere },
];
const URL = `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`;
const LIST_TEAMS = 'teams:listForTournamentOrganizer';

const TOURNAMENT = {
  tournamentId: 'tn_winter',
  organizationId: COASTAL.organizationId,
  role: 'leagueOrganizer',
  status: 'published',
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 2v2 · Open',
  locations: [],
  startDate: '2099-01-16',
  endDate: '2099-01-17',
  registrationDeadline: '2099-01-09',
  minimumRosterSize: 2,
  maximumTeams: 16,
  sport: 'beachVolleyball',
  teamCount: 2,
  setsPerGame: 1,
  bracketCreated: false,
  teamPriceCents: 8_000,
};
const team = (id: string, name: string, more: object = {}) => ({
  teamId: `tm_${id}`,
  name,
  captainName: 'Tasha Greene',
  rosterCount: 2,
  pendingInviteCount: 0,
  confirmed: true,
  reasons: [],
  teamPrice: 'paid',
  ...more,
});
const NET = team('net', 'Net Results');
const CRABS_DUE = team('crabs', 'Sand Crabs', {
  confirmed: false,
  teamPrice: 'due',
  reasons: [{ kind: 'team_price_due', text: 'Team price due' }],
});
const CRABS_MARKED = team('crabs', 'Sand Crabs', { teamPricePaidOffline: true });
const listed = (...rows: object[]) => ({ rows, teamCount: rows.length });

describe('marking a tournament team paid offline', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;

  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const inDialog = (label: string) =>
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => text(button) === label,
    )!;
  const markButton = () => o.page.querySelector<HTMLButtonElement>('#teams-list button');
  const row = (name: string) =>
    [...o.page.querySelectorAll('#teams-list > li')].find(
      (item) => text(item.querySelector('h3')) === name,
    )!;
  const notice = () => o.page.querySelector<HTMLElement>('#teams [data-slot="alert"]');
  const inert = () => o.page.querySelector('app-tournament-management')!.hasAttribute('inert');

  beforeEach(async () => {
    o = await openAdmin(ROUTES, URL);
    o.acceptToken();
    await o.flush();
    o.subscription('tournaments:getForManagement')!.emit(TOURNAMENT);
    await o.flush();
    o.subscription('waitlist:listForTournament')!.emit({ rows: [], waitlistCount: 0 });
    o.subscription(LIST_TEAMS)!.emit(listed(NET, CRABS_DUE));
    await o.flush();
    markButton()!.focus();
    markButton()!.click();
    await o.flush();
  });

  const answer = async (quote: object) => {
    o.subscription(OFFLINE_QUOTE)!.emit(quote);
    await o.flush();
  };

  it('asks with the price and the fee of the server, the page behind it inert', async () => {
    await answer(offlineQuote({ name: 'Sand Crabs', priceCents: 8_000, feeCents: 400 }));
    expect(o.subscription(OFFLINE_QUOTE)!.args).toEqual({ teamId: 'tm_crabs' });
    expect(text(dialog()!.querySelector('h2'))).toBe('Mark Sand Crabs paid offline?');
    expect(text(dialog())).toContain('the $80.00 team price');
    expect(text(dialog())).toContain("$4.00 is added to your organization's next platform bill.");
    expect(inert()).toBe(true);
  });

  it('a mark confirms the team, says so on its row, and moves focus to a status with the fee', async () => {
    await answer(offlineQuote({ name: 'Sand Crabs', feeCents: 400 }));
    inDialog('Mark paid offline').click();
    await o.flush();
    expect(o.convex.calls.map(({ name, args }) => [name, args])).toEqual([
      [MARK_OFFLINE, { teamId: 'tm_crabs' }],
    ]);
    o.subscription(LIST_TEAMS)!.emit(listed(NET, CRABS_MARKED));
    o.convex.calls[0].resolve({ feeCents: 400 });
    await o.flush();
    expect(dialog()).toBeNull();
    expect(inert()).toBe(false);
    expect(text(notice())).toBe(
      'Sand Crabs marked paid offline. $4.00 added to the next platform bill.',
    );
    expect(notice()!.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe(notice());
    expect(text(row('Sand Crabs').querySelector('[data-slot="team-price"]'))).toBe(
      'Team price paid offline',
    );
    expect(text(row('Sand Crabs').querySelector('[data-slot="badge"]'))).toBe('Confirmed');
    expect(markButton()).toBeNull();
  });

  it('Cancel marks nothing and returns focus to the row’s button', async () => {
    await answer(offlineQuote({ name: 'Sand Crabs' }));
    inDialog('Cancel').click();
    await o.flush();
    expect(dialog()).toBeNull();
    expect(o.convex.calls).toEqual([]);
    expect(notice()).toBeNull();
    expect(document.activeElement).toBe(markButton());
  });

  it('Cancel after the team paid online moves focus to the Teams heading', async () => {
    await answer(refusedQuote('Sand Crabs', { code: 'already_paid' }));
    o.subscription(LIST_TEAMS)!.emit(listed(NET, team('crabs', 'Sand Crabs')));
    await o.flush();
    inDialog('Cancel').click();
    await o.flush();
    expect(document.activeElement).toBe(o.page.querySelector('#teams-heading'));
  });

  it('says that the tournament has no team price once it has none', async () => {
    await answer(refusedQuote('Sand Crabs', { code: 'not_priced' }));
    expect(text(dialog()!.querySelector('[role="status"]'))).toBe(
      'This tournament has no team price.',
    );
  });
});
