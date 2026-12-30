import type { Type } from '@angular/core';
import type { Routes } from '@angular/router';
import { vi } from 'vitest';
import { appRouteTitle } from '../../shell/testing/app-route-title';
import { AdminArea } from './admin-area';
import { AdminCamps } from './admin-camps';
import { AdminTournaments } from './admin-tournaments';
import { AdminTraining } from './admin-training';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  Elsewhere,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  PRODUCTION_PROGRAM_TYPES,
  PUBLISHABLE_TYPES,
  text,
} from './testing/admin-harness';
import { CAMP, CAMP_ROUTES, CAMP_URL, GET_CAMP, LIST_SESSIONS } from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-view';
import {
  GET_TRAINING,
  LIST_CLASSES,
  TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from './testing/training-harness';
import { TournamentPage } from './tournament-page';

type Opened = Awaited<ReturnType<typeof openAdmin>>;
type Publishable = 'closed' | 'production' | 'all' | 'unanswered';

const ALL_TYPES = ['league', 'tournament', 'camp', 'training'];
/** Closes each type this file covers, whichever of them production opens. */
const LEAGUES_ONLY = ['league'];

async function openWith(routes: Routes, url: string, publishable: Publishable): Promise<Opened> {
  const o = await openAdmin(routes, url);
  if (publishable === 'closed') o.convex.answerEvery(PUBLISHABLE_TYPES, LEAGUES_ONLY);
  if (publishable === 'production')
    o.convex.answerEvery(PUBLISHABLE_TYPES, PRODUCTION_PROGRAM_TYPES);
  if (publishable === 'unanswered') o.convex.stopAnswering(PUBLISHABLE_TYPES);
  o.acceptToken();
  await o.flush();
  return o;
}

const note = (plural: string) => {
  const Plural = plural.charAt(0).toUpperCase() + plural.slice(1);
  return {
    title: `${Plural} can't be published yet.`,
    description: `Registration for ${plural} opens once online payments for them are ready. You can create and edit drafts now.`,
  };
};

interface ListPage {
  readonly name: string;
  readonly component: Type<unknown>;
  readonly path: string;
  readonly list: string;
  readonly listId: string;
  readonly plural: string;
  readonly loading: string;
  readonly empty: string;
  readonly row: Record<string, unknown>;
}

const LIST_PAGES: ListPage[] = [
  {
    name: 'Tournaments',
    component: AdminTournaments,
    path: 'tournaments',
    list: 'tournaments:listForOrganization',
    listId: 'tournaments-list',
    plural: 'tournaments',
    loading: 'Loading the tournaments.',
    empty: 'No tournaments yet',
    row: {
      tournamentId: 'tn_winter',
      name: 'Winter Doubles Classic',
      slug: 'winter-doubles-classic',
      startDate: '2027-01-16',
      endDate: '2027-01-17',
      status: 'draft',
      sport: 'beachVolleyball',
      locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
    },
  },
  {
    name: 'Camps',
    component: AdminCamps,
    path: 'camps',
    list: 'camps:listForOrganization',
    listId: 'camps-list',
    plural: 'camps',
    loading: 'Loading the camps.',
    empty: 'No camps yet',
    row: {
      campId: 'cp_junior',
      programId: 'pg_junior',
      name: 'Junior Beach Volleyball Camp',
      slug: 'junior-beach-volleyball-camp',
      minimumAge: 9,
      maximumAge: 14,
      status: 'draft',
      sport: 'beachVolleyball',
      locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
      sessionCount: 1,
    },
  },
  {
    name: 'Training',
    component: AdminTraining,
    path: 'training',
    list: 'trainings:listForOrganization',
    listId: 'training-list',
    plural: 'training programs',
    loading: 'Loading the training programs.',
    empty: 'No training yet',
    row: {
      trainingId: 'tr_serving',
      programId: 'pg_serving',
      name: 'Tuesday Serving Clinic',
      slug: 'tuesday-serving-clinic',
      coachNames: ['Dana Ruiz'],
      status: 'draft',
      sport: 'beachVolleyball',
      locations: [{ locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' }],
    },
  },
];

describe.each(LIST_PAGES)('the $name page', (spec) => {
  let o: Opened;
  const routes = adminRoutes(AdminArea, [{ path: spec.path, component: spec.component }]);
  const url = `/app/organizations/${COASTAL.slug}/${spec.path}`;
  const listCard = () =>
    o.page.querySelector<HTMLElement>(`section[aria-labelledby="${spec.path}-heading"]`)!;
  const noteAlert = () => listCard().querySelector<HTMLElement>('[data-slot="alert"]');
  const listStatus = () => text(listCard().querySelector('[role="status"]'));

  async function open(publishable: Publishable, rows: unknown[] = [spec.row]) {
    o = await openWith(routes, url, publishable);
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    o.subscription(spec.list)!.emit(rows);
    o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  it('while the type is closed, shows the note above the list, as an info alert with no role', async () => {
    await open('closed');
    const alert = noteAlert()!;
    expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(note(spec.plural).title);
    expect(text(alert.querySelector('[data-slot="alert-description"]'))).toBe(
      note(spec.plural).description,
    );
    expect(alert.getAttribute('role')).toBeNull();
    const list = listCard().querySelector(`#${spec.listId}`)!;
    expect(alert.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('while the type is closed, shows the note above the empty state', async () => {
    await open('closed', []);
    const alert = noteAlert()!;
    expect(text(alert.querySelector('[data-slot="alert-title"]'))).toBe(note(spec.plural).title);
    const empty = [...listCard().querySelectorAll('p')].find((p) => text(p) === spec.empty)!;
    expect(alert.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('on production, shows the note unless the type is tournaments', async () => {
    await open('production');
    expect(noteAlert() === null).toBe(spec.plural === 'tournaments');
  });

  it('with every type open, shows no note', async () => {
    await open('all');
    expect(noteAlert()).toBeNull();
    expect(listCard().querySelector(`#${spec.listId}`)).not.toBeNull();
  });

  it('keeps the list skeleton until the publishable types answer, then shows the note with the rows', async () => {
    await open('unanswered');
    expect(listStatus()).toBe(spec.loading);
    expect(listCard().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(listCard().querySelector(`#${spec.listId}`)).toBeNull();
    o.subscription(PUBLISHABLE_TYPES)!.emit(LEAGUES_ONLY);
    await o.flush();
    expect(noteAlert()).not.toBeNull();
    expect(listCard().querySelector(`#${spec.listId}`)).not.toBeNull();
    expect(listCard().querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it('shows the list with no note when the publishable types fail', async () => {
    await open('unanswered');
    o.subscription(PUBLISHABLE_TYPES)!.fail(new Error('Server Error'));
    await o.flush();
    expect(listCard().querySelector(`#${spec.listId}`)).not.toBeNull();
    expect(noteAlert()).toBeNull();
  });

  it('shows the list with no note when the device goes offline before the publishable types answer', async () => {
    await open('unanswered');
    setBrowserOnline(false);
    await o.flush();
    expect(listCard().querySelector(`#${spec.listId}`)).not.toBeNull();
    expect(noteAlert()).toBeNull();
  });
});

const TOURNAMENT_ROUTES: Routes = [
  {
    path: 'app/organizations/:orgSlug/tournaments/:tournamentSlug',
    title: appRouteTitle('organizations/:orgSlug/tournaments/:tournamentSlug'),
    component: TournamentPage,
  },
  { path: 'app/organizations/:slug', component: Elsewhere },
  { path: 'app', component: Elsewhere },
  { path: 'organizations/:orgSlug', component: Elsewhere },
];

const DRAFT_TOURNAMENT = {
  tournamentId: 'tn_winter',
  organizationId: COASTAL.organizationId,
  role: 'admin',
  status: 'draft',
  organization: { name: COASTAL.name, slug: COASTAL.slug },
  name: 'Winter Doubles Classic',
  slug: 'winter-doubles-classic',
  sportName: 'Beach volleyball',
  divisionLabel: 'Coed · 2v2 · Open',
  locations: [],
  startDate: '2027-01-16',
  endDate: '2027-01-17',
  registrationDeadline: '2027-01-09',
  minimumRosterSize: 2,
  maximumTeams: 16,
  sport: 'beachVolleyball',
  teamCount: 0,
  setsPerGame: 1,
  bracketCreated: false,
};

interface ManagementPage {
  readonly type: string;
  readonly routes: Routes;
  readonly url: string;
  readonly get: string;
  readonly draft: Record<string, unknown>;
  readonly answers: readonly (readonly [string, unknown])[];
  readonly draftTitle: string;
  readonly plural: string;
  readonly loading: string;
  readonly hint: string | null;
}

const MANAGEMENT_PAGES: ManagementPage[] = [
  {
    type: 'tournament',
    routes: TOURNAMENT_ROUTES,
    url: `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
    get: 'tournaments:getForManagement',
    draft: DRAFT_TOURNAMENT,
    answers: [['waitlist:listForTournament', { rows: [], waitlistCount: 0 }]],
    draftTitle: 'This tournament is a draft',
    plural: 'tournaments',
    loading: 'Loading the tournament.',
    hint: null,
  },
  {
    type: 'camp',
    routes: CAMP_ROUTES,
    url: CAMP_URL,
    get: GET_CAMP,
    draft: { ...CAMP, sessionCount: 0 },
    answers: [[LIST_SESSIONS, []]],
    draftTitle: 'This camp is a draft',
    plural: 'camps',
    loading: 'Loading the camp.',
    hint: 'Add a session first.',
  },
  {
    type: 'training',
    routes: TRAINING_ROUTES,
    url: TRAINING_URL,
    get: GET_TRAINING,
    draft: TRAINING,
    answers: [[LIST_CLASSES, []]],
    draftTitle: 'This training program is a draft',
    plural: 'training programs',
    loading: 'Loading the training program.',
    hint: 'Schedule the classes first.',
  },
];

describe.each(MANAGEMENT_PAGES)('a draft $type’s management page', (spec) => {
  let o: Opened;
  const main = () => o.page.querySelector('main')!;
  const publishButton = () =>
    [...main().querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')].find(
      (button) => text(button)?.startsWith('Publish'),
    ) ?? null;
  const draftAlert = () =>
    [...main().querySelectorAll<HTMLElement>('[data-slot="alert"]')].find(
      (alert) => text(alert.querySelector('[data-slot="alert-title"]')) === spec.draftTitle,
    ) ?? null;
  const draftText = () => text(draftAlert()?.querySelector('[data-slot="alert-description"]'));

  async function open(publishable: Publishable) {
    o = await openWith(spec.routes, spec.url, publishable);
    o.subscription(spec.get)!.emit(spec.draft);
    await o.flush();
    for (const [name, value] of spec.answers) o.subscription(name)?.emit(value);
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  it('while the type is closed, the draft alert keeps its title and shows the note, with no Publish button and no publish hint', async () => {
    await open('closed');
    expect(draftText()).toBe(`${note(spec.plural).title} ${note(spec.plural).description}`);
    expect(publishButton()).toBeNull();
    expect(main().querySelector('#publish-hint')).toBeNull();
    if (spec.hint) expect(main().textContent).not.toContain(spec.hint);
  });

  it('on production, shows Publish only for a tournament', async () => {
    await open('production');
    expect(publishButton() !== null).toBe(spec.type === 'tournament');
  });

  it('with every type open, shows Publish and the draft alert as today', async () => {
    await open('all');
    expect(text(publishButton())).toBe('Publish');
    expect(draftText()).toBe('Only your staff can see it. Publish it to put its page online.');
    if (spec.hint) expect(text(main().querySelector('#publish-hint'))).toBe(spec.hint);
  });

  it('keeps the loading view until the publishable types answer', async () => {
    await open('unanswered');
    expect(text(main().querySelector('[role="status"]'))).toBe(spec.loading);
    expect(main().querySelector('h1')).toBeNull();
    o.subscription(PUBLISHABLE_TYPES)!.emit(ALL_TYPES);
    await o.flush();
    for (const [name, value] of spec.answers) o.subscription(name)?.emit(value);
    await o.flush();
    expect(main().querySelector('h1')).not.toBeNull();
    expect(text(publishButton())).toBe('Publish');
  });

  it('shows the page as today, with Publish, when the publishable types fail', async () => {
    await open('unanswered');
    o.subscription(PUBLISHABLE_TYPES)!.fail(new Error('Server Error'));
    await o.flush();
    for (const [name, value] of spec.answers) o.subscription(name)?.emit(value);
    await o.flush();
    expect(text(publishButton())).toBe('Publish');
    expect(draftText()).toBe('Only your staff can see it. Publish it to put its page online.');
  });

  it('shows the page as today, with Publish, when the device goes offline before the publishable types answer', async () => {
    await open('unanswered');
    setBrowserOnline(false);
    await o.flush();
    for (const [name, value] of spec.answers) o.subscription(name)?.emit(value);
    await o.flush();
    expect(text(publishButton())).toBe('Publish');
    expect(draftText()).toBe('Only your staff can see it. Publish it to put its page online.');
  });
});
