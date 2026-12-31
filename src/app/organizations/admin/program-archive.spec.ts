import type { Routes } from '@angular/router';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConvexOfflineError } from '../../core/data/convex';
import {
  COED,
  GET_ORGANIZER_CONTEXT,
  LEAGUE_ROUTES,
  LEAGUE_URL,
  LIST_FOR_ORGANIZER,
  SEASONS,
} from '../league/testing/league-harness';
import { COASTAL, openAdmin, text } from './testing/admin-harness';
import {
  CAMP_ROUTES,
  CAMP_URL,
  END_COACH_ACCESS,
  GET_CAMP,
  LIST_SESSIONS,
  PUBLISHED_CAMP,
  SESSIONS,
} from './testing/camp-harness';
import { setBrowserOnline } from './testing/offline-tab';
import {
  CLASSES,
  GET_TRAINING,
  LIST_CLASSES,
  PUBLISHED_TRAINING,
  TRAINING_ROUTES,
  TRAINING_URL,
} from './testing/training-harness';
import { TournamentPage } from './tournament-page';

const ARCHIVE = 'programs:archive';
const RESTORE = 'programs:restore';
const LIST_COACHES = 'programCoaches:listForManagement';

interface ManagedProgram {
  type: 'league' | 'tournament' | 'camp' | 'training';
  noun: string;
  routes: Routes;
  url: string;
  get: string;
  /** Published, as its owner reads it. */
  answer: { programId: string; name: string };
  /** What the page lists, so its rows would show their controls. */
  lists: Record<string, unknown>;
}

const COACH = {
  programCoachId: 'pc_dana',
  name: 'Dana Ruiz',
  access: { email: 'dana@example.com', keeps: 'nothing' },
};

const PROGRAMS: ManagedProgram[] = [
  {
    type: 'league',
    noun: 'league',
    routes: LEAGUE_ROUTES,
    url: LEAGUE_URL,
    get: GET_ORGANIZER_CONTEXT,
    answer: COED,
    lists: { [LIST_FOR_ORGANIZER]: SEASONS },
  },
  {
    type: 'tournament',
    noun: 'tournament',
    routes: [
      {
        path: 'app/organizations/:orgSlug/tournaments/:tournamentSlug',
        component: TournamentPage,
      },
    ],
    url: `/app/organizations/${COASTAL.slug}/tournaments/winter-doubles-classic`,
    get: 'tournaments:getForManagement',
    answer: {
      programId: 'pg_winter',
      name: 'Winter Doubles Classic',
      ...{
        tournamentId: 'tn_winter',
        organizationId: COASTAL.organizationId,
        role: 'owner',
        status: 'published',
        organization: { name: COASTAL.name, slug: COASTAL.slug },
        slug: 'winter-doubles-classic',
        sportName: 'Beach volleyball',
        divisionLabel: 'Coed · 2v2 · Open',
        locations: [{ name: 'Pelican Shoals Sand Courts', address: '2150 Pelican Shoals Dr' }],
        startDate: '2025-01-16',
        endDate: '2025-01-17',
        registrationDeadline: '2025-01-09',
        minimumRosterSize: 2,
        maximumTeams: 16,
        sport: 'beachVolleyball',
        teamCount: 4,
        setsPerGame: 1,
        bracketCreated: false,
        pricesLocked: false,
        pricesAvailable: true,
        priceLimits: { floorCents: 200 },
      },
    },
    lists: {
      'waitlist:listForTournament': { rows: [], waitlistCount: 0 },
      'teams:listForTournamentOrganizer': { rows: [], teamCount: 0 },
    },
  },
  {
    type: 'camp',
    noun: 'camp',
    routes: CAMP_ROUTES,
    url: CAMP_URL,
    get: GET_CAMP,
    answer: PUBLISHED_CAMP,
    lists: { [LIST_SESSIONS]: SESSIONS, [LIST_COACHES]: [COACH] },
  },
  {
    type: 'training',
    noun: 'training program',
    routes: TRAINING_ROUTES,
    url: TRAINING_URL,
    get: GET_TRAINING,
    answer: PUBLISHED_TRAINING,
    lists: { [LIST_CLASSES]: CLASSES, [LIST_COACHES]: [COACH] },
  },
];

/** A league stays open for its next season, so the daily run never archives one. */
const AUTO_ARCHIVED = PROGRAMS.filter(({ type }) => type !== 'league');

async function open(program: ManagedProgram, change: object = {}) {
  const o = await openAdmin(program.routes, program.url);
  o.acceptToken();
  await o.flush();
  const emit = async (next: object) => {
    o.subscription(program.get)!.emit({ ...program.answer, ...next });
    await o.flush();
  };
  await emit(change);
  for (const [name, answer] of Object.entries(program.lists)) o.subscription(name)?.emit(answer);
  await o.flush();
  const main = () => o.page.querySelector('main')!;
  const buttons = (within: ParentNode = main()) => [
    ...within.querySelectorAll<HTMLElement>('button, a[data-slot="button"]'),
  ];
  const button = (label: string, within: ParentNode = main()) =>
    buttons(within).find((candidate) => text(candidate)?.startsWith(label)) ?? null;
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const press = async (element: HTMLElement | null) => {
    element!.focus();
    element!.click();
    await o.flush();
  };
  const notice = () => main().querySelector<HTMLElement>('app-archived-notice');
  const badge = () => text(main().querySelector('app-program-status-badge'));
  const archiveLine = () => text(main().querySelector('[data-slot="auto-archive"]'));
  const calls = () => o.convex.calls.map((call) => [call.name, call.args]);
  const openDialog = () => press(button('Archive'));
  const confirm = () => press(button(`Archive ${program.noun}`, dialog()!));
  return {
    ...o,
    emit,
    main,
    buttons,
    button,
    dialog,
    press,
    notice,
    badge,
    archiveLine,
    calls,
    openDialog,
    confirm,
  };
}

afterEach(() => setBrowserOnline(true));

describe.each(PROGRAMS)('archiving a $type', (program) => {
  const ARGS = { programId: program.answer.programId };

  it('asks first, naming the program, with focus on Cancel and nothing sent', async () => {
    const o = await open(program);
    await o.openDialog();
    const heading = o.dialog()!.querySelector('h2');
    expect(text(heading)).toBe(`Archive ${program.answer.name}?`);
    expect(text(o.dialog())).toContain('Nothing is deleted, and you can restore it at any time.');
    expect(document.activeElement?.id).toBe('archive-cancel');
    expect(o.calls()).toEqual([]);
  });

  it('Cancel closes the dialog and returns focus to Archive', async () => {
    const o = await open(program);
    await o.openDialog();
    await o.press(o.button('Cancel', o.dialog()!));
    expect(o.dialog()).toBeNull();
    expect(document.activeElement).toBe(o.button('Archive'));
    expect(o.calls()).toEqual([]);
  });

  it('sends one call for a repeated press, then shows it archived with focus on the notice', async () => {
    const o = await open(program);
    await o.openDialog();
    await o.confirm();
    expect(text(o.dialog())).toContain('Archiving…');
    await o.press(o.button('Archiving…', o.dialog()!));
    expect(o.calls()).toEqual([[ARCHIVE, ARGS]]);
    o.convex.calls[0].resolve({ status: 'archived' });
    await o.emit({ status: 'archived' });
    await o.flush();
    expect(o.dialog()).toBeNull();
    expect(o.badge()).toBe('Archived');
    expect(text(o.notice())).toContain(`This ${program.noun} is archived`);
    expect(o.notice()!.contains(document.activeElement)).toBe(true);
  });

  it('gives the reason in the dialog when the server refuses', async () => {
    const o = await open(program);
    await o.openDialog();
    await o.confirm();
    const message = `This ${program.noun} is in progress. You can archive it once it has ended.`;
    o.convex.calls[0].reject(new ConvexError({ code: 'archiveInProgress', message }));
    await o.flush();
    const alert = o.dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
    expect(text(alert)).toContain(`The ${program.noun} can’t be archived yet.`);
    expect(text(alert)).toContain(message);
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(o.badge()).toBe('Published');
  });

  it('says what to do about any other failure, never the error message', async () => {
    const o = await open(program);
    await o.openDialog();
    await o.confirm();
    o.convex.calls[0].reject(new Error('boom'));
    await o.flush();
    expect(text(o.dialog())).toContain('Check your connection and try again.');
    expect(text(o.dialog())).not.toContain('boom');
    await o.confirm();
    expect(o.calls()).toHaveLength(2);
  });

  it('sends nothing while offline, and says so in the dialog', async () => {
    const o = await open(program);
    await o.openDialog();
    setBrowserOnline(false);
    await o.flush();
    await o.confirm();
    expect(o.calls()).toEqual([]);
    expect(text(o.dialog())).toContain(`The ${program.noun} is not archived.`);
  });

  it('is offered for a draft too, and not to a manager', async () => {
    const o = await open(program, { status: 'draft' });
    expect(o.button('Archive')).not.toBeNull();
    await o.emit({ status: 'draft', role: 'manager' });
    expect(o.button('Archive')).toBeNull();
  });
});

describe.each(PROGRAMS)('an archived $type', (program) => {
  const ARGS = { programId: program.answer.programId };
  const ARCHIVED = { status: 'archived' };

  it('has the badge and Restore, and no Publish, edit, or public link', async () => {
    const o = await open(program, ARCHIVED);
    expect(o.badge()).toBe('Archived');
    expect(o.button('Restore')).not.toBeNull();
    const labels = o.buttons().map((button) => text(button)!);
    expect(
      labels.filter((label) =>
        /^(Archive|Publish|Edit|Add|Delete|Schedule|Set|Cancel)/.test(label),
      ),
    ).toEqual([]);
    expect(labels.some((label) => label.includes('public page'))).toBe(false);
    expect(o.main().querySelector('input, select, textarea')).toBeNull();
    expect(text(o.main())).not.toContain('This is a draft');
  });

  it('does not say the run archived it when a person did', async () => {
    const o = await open(program, ARCHIVED);
    expect(text(o.notice())).toContain('It’s off your public page');
    expect(text(o.notice())).not.toContain('automatically');
  });

  it('tells a manager who can restore it, with no Restore', async () => {
    const o = await open(program, { ...ARCHIVED, role: 'manager' });
    expect(o.button('Restore')).toBeNull();
    expect(text(o.notice())).toContain('An owner or admin can restore it.');
  });

  it('Restore sends one call, then shows the earlier state with focus on the notice', async () => {
    const o = await open(program, ARCHIVED);
    await o.press(o.button('Restore'));
    await o.press(o.button('Restoring…'));
    expect(o.calls()).toEqual([[RESTORE, ARGS]]);
    o.convex.calls[0].resolve({ status: 'published' });
    await o.emit({ status: 'published' });
    await o.flush();
    expect(o.badge()).toBe('Published');
    expect(text(o.notice())).toContain(`${program.answer.name} is restored.`);
    expect(text(o.notice())).toContain('its page is public');
    expect(o.notice()!.contains(document.activeElement)).toBe(true);
    expect(o.button('Archive')).not.toBeNull();
  });

  it('says a restored draft is a draft', async () => {
    const o = await open(program, ARCHIVED);
    await o.press(o.button('Restore'));
    o.convex.calls[0].resolve({ status: 'draft' });
    await o.emit({ status: 'draft' });
    await o.flush();
    expect(o.badge()).toBe('Draft');
    expect(text(o.notice())).toContain('It’s a draft, as it was before.');
  });

  it.each([
    ['a failure', new Error('boom'), 'could not be restored.'],
    ['a lost connection', new ConvexOfflineError(), 'is still archived.'],
  ])('says so after %s, and Restore can be pressed again', async (_case, failure, sentence) => {
    const o = await open(program, ARCHIVED);
    await o.press(o.button('Restore'));
    o.convex.calls[0].reject(failure);
    await o.flush();
    const alert = [...o.notice()!.querySelectorAll('[data-slot="alert"]')].at(-1)!;
    expect(text(alert)).toContain(sentence);
    expect(text(alert)).not.toContain('boom');
    expect(alert.contains(document.activeElement)).toBe(true);
    await o.press(o.button('Restore'));
    expect(o.calls()).toHaveLength(2);
  });
});

describe.each(AUTO_ARCHIVED)('a $type that will be archived by itself', (program) => {
  const FINISHED = { autoArchive: { lastDay: '2027-01-05', finishDay: '2027-01-06' } };
  const lineFor = (day: string) => `This ${program.noun} has ended. It will be archived on ${day}.`;

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ['before its archive day', '2027-01-08T15:00:00Z', 'Jan 14'],
    ['on the day its latest result was entered', '2027-01-06T15:00:00Z', 'Jan 14'],
    ['once the run of that day has passed', '2027-01-14T12:11:00Z', 'Jan 15'],
    ['long after it finished', '2027-03-01T09:00:00Z', 'Mar 1'],
  ])('gives the date %s', async (_case, now, day) => {
    vi.setSystemTime(Date.parse(now));
    const o = await open(program, FINISHED);
    expect(o.archiveLine()).toBe(lineFor(day));
    await o.emit({ ...FINISHED, role: 'manager' });
    expect(o.archiveLine()).toBe(lineFor(day));
  });

  it('has no line until its last day has passed', async () => {
    vi.setSystemTime(Date.parse('2027-01-06T11:59:00Z'));
    const o = await open(program, FINISHED);
    expect(o.archiveLine()).toBeUndefined();
  });

  it('has no line without its days, which the server leaves out for a coach and a kept program', async () => {
    vi.setSystemTime(Date.parse('2027-01-08T15:00:00Z'));
    const o = await open(program, FINISHED);
    await o.emit({});
    expect(o.archiveLine()).toBeUndefined();
  });
});

describe.each(AUTO_ARCHIVED)('a $type the daily run archived', (program) => {
  const AUTOMATICALLY = 'It was archived automatically a week after it finished.';

  it('says so in its notice, with Restore for an owner', async () => {
    const o = await open(program, { status: 'archived', archivedAutomatically: true });
    expect(text(o.notice())).toContain(`This ${program.noun} is archived`);
    expect(text(o.notice())).toContain(AUTOMATICALLY);
    expect(o.button('Restore')).not.toBeNull();
    await o.emit({ status: 'archived', archivedAutomatically: true, role: 'manager' });
    expect(text(o.notice())).toContain(AUTOMATICALLY);
    expect(text(o.notice())).toContain('An owner or admin can restore it.');
    expect(o.button('Restore')).toBeNull();
  });
});

describe.each(PROGRAMS.slice(2))('the coaches of an archived $type', (program) => {
  it('can only have their access ended, with the same call as before', async () => {
    const o = await open(program, { status: 'archived' });
    const coaches = o.main().querySelector('app-program-coaches')!;
    expect(o.buttons(coaches).map((button) => text(button))).toEqual(['End access for Dana Ruiz']);
    await o.press(o.buttons(coaches)[0]);
    expect(text(o.dialog())).toContain('Dana Ruiz');
    await o.press(o.button('End coach access', o.dialog()!));
    expect(o.calls()).toEqual([
      [END_COACH_ACCESS, { programId: program.answer.programId, programCoachId: 'pc_dana' }],
    ]);
  });
});
