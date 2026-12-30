import type { Routes } from '@angular/router';
import { seasonPriceLimits } from '../../../../../convex/lib/seasonPricing';
import { appRouteTitle } from '../../../shell/testing/app-route-title';
import { Elsewhere, openAdmin } from '../../admin/testing/admin-harness';
import { COED, GULF } from '../../league/testing/league-harness';
import { SeasonPage } from '../season-page';

export const GET_VIEW = 'seasons:getOrganizerView';
export const SET_PRICES = 'seasons:setPrices';

const SEASON_SLUG = 'summer-2027';
const SEASON_URL = `/app/organizations/${GULF.slug}/leagues/${COED.slug}/seasons/${SEASON_SLUG}`;

const SEASON_ROUTES: Routes = [
  {
    path: 'app/organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug',
    title: appRouteTitle('organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug'),
    component: SeasonPage,
  },
  { path: '**', component: Elsewhere },
];

/** What the season's view says of its league. */
export const seasonLeague = (league: object = COED) => ({ viewerCanManage: true, ...league });

export const EMPTY_SEASON = {
  seasonId: 'se_summer27',
  name: 'Summer 2027',
  slug: SEASON_SLUG,
  status: 'published',
  startDate: '2027-06-06',
  endDate: '2027-08-29',
  registrationDeadline: '2027-05-23',
  formatName: '4v4',
  minimumRosterSize: 4,
  teams: [],
  teamCount: 0,
  pricesLocked: false,
  pricesAvailable: true,
  priceLimits: seasonPriceLimits(200, 4),
  league: seasonLeague(),
};

export async function openLoadingSeason(fragment?: string) {
  const o = await openAdmin(SEASON_ROUTES, fragment ? `${SEASON_URL}#${fragment}` : SEASON_URL);
  o.acceptToken();
  await o.flush();
  return o;
}

export const LIST_GAMES = 'leagueGames:listForOrganizer';

/** `'unanswered'` leaves the schedule loading. */
export async function openSeason(
  view: object = EMPTY_SEASON,
  { games = [], fragment, league }: { games?: unknown; fragment?: string; league?: object } = {},
) {
  const o = await openLoadingSeason(fragment);
  o.subscription(GET_VIEW)!.emit(league ? { ...view, league: seasonLeague(league) } : view);
  await o.flush();
  o.subscription('waitlist:listForOrganizer')!.emit({ rows: [], waitlistCount: 0 });
  o.subscription('freeAgents:listForOrganizer')!.emit({ rows: [], hasMore: false });
  await o.flush();
  if (games !== 'unanswered') {
    o.subscription(LIST_GAMES)!.emit(games);
    await o.flush();
  }
  return o;
}
