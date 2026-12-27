import type { Routes } from '@angular/router';
import { appRouteTitle } from '../../../shell/testing/app-route-title';
import { COASTAL, openAdmin } from '../../admin/testing/admin-harness';
import {
  CLASSES,
  GET_TRAINING,
  LIST_CLASSES,
  PUBLISHED_TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from '../../admin/testing/training-harness';
import { TournamentPage } from '../../admin/tournament-page';

const GET_TOURNAMENT = 'tournaments:getForManagement';
const TOURNAMENT_ROUTES: Routes = [
  {
    path: 'app/organizations/:orgSlug/tournaments/:tournamentSlug',
    title: appRouteTitle('organizations/:orgSlug/tournaments/:tournamentSlug'),
    component: TournamentPage,
  },
];
const TOURNAMENT_URL = `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`;

const TOURNAMENT = {
  tournamentId: 'tn_winter',
  organizationId: COASTAL.organizationId,
  role: 'orgAdmin',
  status: 'published',
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 4v4 · Open',
  locations: [{ name: 'Pelican Shoals Sand Courts', address: '2150 Pelican Shoals Dr' }],
  startDate: '2027-01-16',
  endDate: '2027-01-17',
  registrationDeadline: '2027-01-09',
  minimumRosterSize: 4,
  maximumTeams: 16,
  sport: 'beachVolleyball',
  teamCount: 0,
  setsPerGame: 1,
  bracketCreated: false,
  pricesLocked: false,
  pricesAvailable: true,
  priceLimits: { floorCents: 200 },
};

type Opened = Awaited<ReturnType<typeof openAdmin>>;

/** One program type the shared Prices card is on, and its two prices. */
export interface PricedProgram {
  type: string;
  setPrices: string;
  /** The first field: its id, its key in the arguments, and its label. */
  first: { id: string; key: string; label: string };
  second: { id: string; key: string; label: string };
  target: Record<string, string>;
  /** The program with no price. */
  view: Record<string, unknown>;
  freeText: string;
  freeHint: string;
  lockedNote: string;
  lockedRefusal: string;
  minimums: [string, string];
  open: (view: unknown) => Promise<Opened>;
  emit: (o: Opened, view: unknown) => Promise<void>;
}

async function openAt(routes: Routes, url: string) {
  const o = await openAdmin(routes, url);
  o.acceptToken();
  await o.flush();
  return o;
}

export const emitTraining = async (o: Opened, view: unknown) => {
  o.subscription(GET_TRAINING)!.emit(view);
  await o.flush();
};

export async function openTraining(view: unknown, classes: readonly unknown[] = CLASSES) {
  const o = await openAt(TRAINING_ROUTES, TRAINING_URL);
  await emitTraining(o, view);
  o.subscription(LIST_CLASSES)!.emit(classes);
  await o.flush();
  return o;
}

export const PRICED_PROGRAMS: readonly PricedProgram[] = [
  {
    type: 'tournament',
    setPrices: 'tournaments:setPrices',
    first: { id: 'team-price', key: 'teamPriceCents', label: 'Team price' },
    second: { id: 'player-price', key: 'playerPriceCents', label: 'Player price' },
    target: { tournamentId: 'tn_winter' },
    view: TOURNAMENT,
    freeText: 'Free tournament',
    freeHint: 'Free tournaments: your organization is billed $2.00 per rostered player.',
    lockedNote: 'Prices are locked because a team has registered.',
    lockedRefusal: "Prices can't change after a team has registered.",
    minimums: ['$8.50', '$2.50'],
    open: async (view) => {
      const o = await openAt(TOURNAMENT_ROUTES, TOURNAMENT_URL);
      o.subscription(GET_TOURNAMENT)!.emit(view);
      await o.flush();
      o.subscription('waitlist:listForTournament')!.emit({ rows: [], waitlistCount: 0 });
      o.subscription('teams:listForTournamentOrganizer')!.emit({ rows: [], teamCount: 0 });
      o.subscription('tournamentGames:getSetup')!.emit({
        seeds: [],
        unconfirmedCount: 0,
        bracket: null,
      });
      await o.flush();
      return o;
    },
    emit: async (o, view) => {
      o.subscription(GET_TOURNAMENT)!.emit(view);
      await o.flush();
    },
  },
  {
    type: 'training program',
    setPrices: 'trainings:setPrices',
    first: { id: 'series-price', key: 'seriesPriceCents', label: 'Series price' },
    second: { id: 'class-price', key: 'classPriceCents', label: 'Class price' },
    target: { trainingId: 'tr_serving' },
    view: PUBLISHED_TRAINING,
    freeText: 'Free training',
    freeHint: 'Free training: your organization is billed $2.00 per registrant.',
    lockedNote: 'Prices are locked because someone has registered.',
    lockedRefusal: "Prices can't change after someone has registered.",
    minimums: ['$2.50', '$2.50'],
    open: (view) => openTraining(view),
    emit: emitTraining,
  },
];

/** The Prices card of an open page. */
export function pricesCard(o: Opened) {
  return o.page.querySelector<HTMLElement>('section[aria-labelledby="prices-heading"]')!;
}
