import { Location } from '@angular/common';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubSelectBrowserApis } from '../../ui/testing/select-browser-apis';
import { chooseOption, openSelect, selectOptions } from '../../ui/testing/select-driver';
import { AdminArea } from './admin-area';
import { AdminCamps } from './admin-camps';
import { AdminLeagues } from './admin-leagues';
import { AdminTournaments } from './admin-tournaments';
import { AdminTraining } from './admin-training';
import {
  adminRoutes,
  COASTAL,
  COASTAL_LOCATIONS,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  openAdmin,
  text,
} from './testing/admin-harness';
import { setBrowserOnline } from './testing/offline-tab';

const NOW = Date.parse('2027-03-10T18:00:00Z');
const PELICAN = { locationId: 'loc_pelican', name: 'Pelican Shoals Sand Courts' };
const REDFISH = { locationId: 'loc_redfish', name: 'Redfish Flats Fields' };

const NOT_STARTED = { startDate: '2027-04-10', endDate: '2027-04-11' };
const RUNNING = { startDate: '2027-03-01', endDate: '2027-03-20' };
const OVER = { startDate: '2027-01-16', endDate: '2027-01-17' };

interface Program {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
  sport: 'soccer' | 'softball';
  locations: (typeof PELICAN)[];
  dates?: { startDate: string; endDate: string };
}

const PROGRAMS: Program[] = [
  { id: 'p1', name: 'Alpha', status: 'draft', sport: 'soccer', locations: [PELICAN] },
  {
    id: 'p2',
    name: 'Bravo',
    status: 'published',
    sport: 'softball',
    locations: [REDFISH],
    dates: NOT_STARTED,
  },
  {
    id: 'p3',
    name: 'Charlie',
    status: 'published',
    sport: 'soccer',
    locations: [REDFISH, PELICAN],
    dates: RUNNING,
  },
  {
    id: 'p4',
    name: 'Delta',
    status: 'published',
    sport: 'softball',
    locations: [PELICAN],
    dates: OVER,
  },
];

const base = ({ id, name, status, sport, locations }: Program) => ({
  name,
  slug: id,
  status,
  sport,
  locations,
});

interface Tab {
  path: string;
  component: Type<unknown>;
  list: string;
  listId: string;
  one: string;
  many: string;
  emptyTitle: string;
  /** The status of a published program whose dates have all passed. */
  over: 'Ended' | 'Published';
  row: (program: Program) => object;
}

const TABS: Tab[] = [
  {
    path: 'leagues',
    component: AdminLeagues,
    list: 'leagues:listForAdmin',
    listId: 'leagues-list',
    one: 'league',
    many: 'leagues',
    emptyTitle: 'No leagues yet',
    over: 'Published',
    row: (program) => ({
      ...base(program),
      leagueId: program.id,
      sportName: program.sport === 'soccer' ? 'Soccer' : 'Softball',
      locationNames: program.locations.map((location) => location.name),
      seasonDates: program.dates ? [program.dates] : [],
    }),
  },
  {
    path: 'tournaments',
    component: AdminTournaments,
    list: 'tournaments:listForOrganization',
    listId: 'tournaments-list',
    one: 'tournament',
    many: 'tournaments',
    emptyTitle: 'No tournaments yet',
    over: 'Ended',
    // A tournament always has dates, so a draft has them too.
    row: (program) => ({
      ...base(program),
      tournamentId: program.id,
      programId: program.id,
      ...(program.dates ?? NOT_STARTED),
    }),
  },
  {
    path: 'camps',
    component: AdminCamps,
    list: 'camps:listForOrganization',
    listId: 'camps-list',
    one: 'camp',
    many: 'camps',
    emptyTitle: 'No camps yet',
    over: 'Ended',
    row: (program) => ({
      ...base(program),
      ...program.dates,
      campId: program.id,
      programId: program.id,
      minimumAge: 8,
      maximumAge: 12,
      sessionCount: program.dates ? 1 : 0,
    }),
  },
  {
    path: 'training',
    component: AdminTraining,
    list: 'trainings:listForOrganization',
    listId: 'training-list',
    one: 'training program',
    many: 'training programs',
    emptyTitle: 'No training yet',
    over: 'Ended',
    row: (program) => ({
      ...base(program),
      ...program.dates,
      trainingId: program.id,
      programId: program.id,
      coachNames: ['Dana Ruiz'],
    }),
  },
];

const countText = (tab: Tab, label: string, count: number) =>
  `${label} ${count} ${count === 1 ? tab.one : tab.many}`;

const urlOf = (tab: Tab, query = '') =>
  `/app/organizations/${COASTAL.slug}/${tab.path}${query && `?${query}`}`;

stubSelectBrowserApis();

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => vi.restoreAllMocks());

async function open(tab: Tab, query = '', programs: Program[] | null = PROGRAMS) {
  const o = await openAdmin(
    adminRoutes(AdminArea, [{ path: tab.path, component: tab.component }]),
    urlOf(tab, query),
  );
  // The testing harness leaves the router deaf to Back.
  TestBed.inject(Router).setUpLocationChangeListener();
  o.acceptToken();
  o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
  await o.flush();
  const emit = async (rows: Program[]) => {
    o.subscription(tab.list)!.emit(rows.map(tab.row));
    await o.flush();
  };
  o.subscription(LIST_FOR_ADMIN)!.emit(COASTAL_LOCATIONS);
  if (programs) await emit(programs);
  else await o.flush();
  const main = () => document.querySelector('main')!;
  const chips = () => [...main().querySelectorAll<HTMLAnchorElement>('nav[aria-label="Status"] a')];
  const chip = (label: string) => chips().find((a) => text(a)!.startsWith(label))!;
  const names = () =>
    [...main().querySelectorAll(`#${tab.listId} h3`)].map((heading) => text(heading));
  const trigger = (name: 'sport' | 'location') =>
    main().querySelector<HTMLButtonElement>(`#filter-${name}`);
  const choose = (name: 'sport' | 'location', value: string) =>
    chooseOption(trigger(name)!, value, o.flush);
  const press = async (element: HTMLElement) => {
    element.focus();
    element.click();
    await o.flush();
  };
  const url = () => TestBed.inject(Router).url;
  const announced = () => text(main().querySelector('app-program-filter-bar p[role="status"]'));
  return { ...o, emit, main, chips, chip, names, trigger, choose, press, url, announced };
}

describe.each(TABS)('the filter bar on the $path tab', (tab) => {
  it('holds a place for the bar while the list loads', async () => {
    const o = await open(tab, '', null);
    const placeholder = () => o.main().querySelector('app-program-filter-bar-skeleton');
    expect(placeholder()?.getAttribute('aria-hidden')).toBe('true');
    await o.emit(PROGRAMS);
    expect(placeholder()).toBeNull();
    expect(o.main().querySelector('app-program-filter-bar')).not.toBeNull();
  });

  it('offers each status with its count, All current, above rows that show their status', async () => {
    const o = await open(tab);
    const counts: [string, number][] =
      tab.over === 'Ended'
        ? [
            ['All', 4],
            ['Draft', 1],
            ['Published', 1],
            ['In progress', 1],
            ['Ended', 1],
            ['Archived', 0],
          ]
        : [
            ['All', 4],
            ['Draft', 1],
            ['Published', 2],
            ['In progress', 1],
            ['Archived', 0],
          ];
    expect(o.chips().map((a) => text(a))).toEqual(
      counts.map(([label, count]) => countText(tab, label, count)),
    );
    const current = o.chips().filter((a) => a.hasAttribute('aria-current'));
    expect(current).toEqual([o.chip('All')]);
    expect(current[0].getAttribute('aria-current')).toBe('page');
    const badges = [...o.main().querySelectorAll('app-program-status-badge')].map(text);
    expect(badges).toEqual(['Draft', 'Published', 'In progress', tab.over]);
    const bar = o.main().querySelector('app-program-filter-bar')!;
    const list = o.main().querySelector(`#${tab.listId}`)!;
    expect(bar.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(o.announced()).toBe('');
  });

  it('keeps a status with no program in the bar, with 0', async () => {
    const o = await open(tab, '', [PROGRAMS[0]]);
    expect(o.chips()).toHaveLength(tab.over === 'Ended' ? 6 : 5);
    expect(text(o.chip('In progress'))).toBe(`In progress 0 ${tab.many}`);
  });

  it('shows only the chosen status, puts it in the address, and announces the number', async () => {
    const o = await open(tab);
    const running = o.chip('In progress');
    expect(running.getAttribute('href')).toBe(urlOf(tab, 'status=in-progress'));
    await o.press(running);
    expect(o.names()).toEqual(['Charlie']);
    expect(o.url()).toBe(urlOf(tab, 'status=in-progress'));
    expect(o.chip('In progress').getAttribute('aria-current')).toBe('page');
    expect(o.chip('All').getAttribute('aria-current')).toBeNull();
    expect(o.announced()).toBe(`Showing 1 ${tab.one}: In progress.`);
    expect(document.activeElement).toBe(running);
  });

  it('leaves archived programs out of All, and shows them under Archived with their badge', async () => {
    const o = await open(tab, '', [
      ...PROGRAMS,
      { ...PROGRAMS[3], id: 'p5', name: 'Echo', status: 'archived' },
    ]);
    expect(o.subscription(tab.list)!.args).toEqual({
      organizationId: COASTAL.organizationId,
      withArchived: true,
    });
    expect(text(o.chip('All'))).toBe(`All 4 ${tab.many}`);
    expect(o.names()).not.toContain('Echo');
    await o.press(o.chip('Archived'));
    expect(o.url()).toBe(urlOf(tab, 'status=archived'));
    expect(o.names()).toEqual(['Echo']);
    expect([...o.main().querySelectorAll('app-program-status-badge')].map(text)).toEqual([
      'Archived',
    ]);
    expect(text(o.main().querySelector(`#${tab.listId}`))).not.toContain('Publish');
  });

  it('filters by sport and location, matching any of a program’s locations, and counts within them', async () => {
    const o = await open(tab);
    await o.choose('sport', 'soccer');
    expect(o.names()).toEqual(['Alpha', 'Charlie']);
    expect(o.url()).toBe(urlOf(tab, 'sport=soccer'));
    await o.choose('location', 'loc_redfish');
    expect(o.names()).toEqual(['Charlie']);
    expect(o.url()).toBe(urlOf(tab, 'sport=soccer&location=loc_redfish'));
    expect(o.chips().map((a) => text(a)!.replace(/ (\d+) .*/, ' $1'))).toEqual([
      'All 1',
      'Draft 0',
      'Published 0',
      'In progress 1',
      ...(tab.over === 'Ended' ? ['Ended 0'] : []),
      'Archived 0',
    ]);
    expect(o.announced()).toBe(`Showing 1 ${tab.one}: All, Soccer, Redfish Flats Fields.`);
    expect(text(o.trigger('sport'))).toBe('Soccer');
  });

  it('offers no sport or location choice when the programs share one', async () => {
    const o = await open(tab, 'sport=soccer&location=loc_pelican', [PROGRAMS[0]]);
    expect(o.trigger('sport')).toBeNull();
    expect(o.trigger('location')).toBeNull();
    expect(o.names()).toEqual(['Alpha']);
  });

  it('keeps the filters of the address on a reload, and Back returns to the previous choice', async () => {
    const o = await open(tab, 'status=in-progress&sport=soccer');
    expect(o.names()).toEqual(['Charlie']);
    expect(text(o.trigger('sport'))).toBe('Soccer');
    await o.press(o.chip('All'));
    expect(o.names()).toEqual(['Alpha', 'Charlie']);
    TestBed.inject(Location).back();
    await o.flush();
    expect(o.url()).toBe(urlOf(tab, 'status=in-progress&sport=soccer'));
    expect(o.names()).toEqual(['Charlie']);
  });

  it('reads an unknown value as not set, and leaves other parameters in the address', async () => {
    const o = await open(tab, 'status=paused&sport=curling&location=nowhere&utm=x');
    expect(o.names()).toHaveLength(4);
    expect(o.chip('All').getAttribute('aria-current')).toBe('page');
    expect(text(o.trigger('sport'))).toBe('All sports');
    expect(text(o.trigger('location'))).toBe('All locations');
    await o.press(o.chip('Draft'));
    expect(o.url()).toContain('utm=x');
    expect(o.names()).toEqual(['Alpha']);
  });

  it('says when nothing matches, and Clear filters shows every program with focus on All', async () => {
    const o = await open(tab, 'status=published&sport=soccer');
    expect(o.names()).toEqual([]);
    expect(o.main().textContent).toContain(`No ${tab.many} match these filters.`);
    const clear = [...o.main().querySelectorAll('a')].find((a) => text(a) === 'Clear filters')!;
    await o.press(clear);
    expect(o.url()).toBe(urlOf(tab));
    expect(o.names()).toHaveLength(4);
    expect(document.activeElement).toBe(o.chip('All'));
    expect(o.announced()).toBe(`Showing 4 ${tab.many}: All.`);
  });

  it('says there is no current program when all are archived, and links to them with focus on Archived', async () => {
    const o = await open(tab, '', [{ ...PROGRAMS[3], status: 'archived' }]);
    expect(o.names()).toEqual([]);
    expect(o.main().textContent).toContain(`No current ${tab.many}.`);
    expect(o.main().textContent).not.toContain('match these filters');
    const links = [...o.main().querySelectorAll('a')];
    expect(links.map((a) => text(a))).not.toContain('Clear filters');
    await o.press(links.find((a) => text(a) === `Show archived ${tab.many}`)!);
    expect(o.url()).toBe(urlOf(tab, 'status=archived'));
    expect(o.names()).toEqual(['Delta']);
    expect(document.activeElement).toBe(o.chip('Archived'));
    expect(o.announced()).toBe(`Showing 1 ${tab.one}: Archived.`);
  });

  it('keeps today’s empty state, with no filter bar, for an organization with no program', async () => {
    const o = await open(tab, 'status=draft', []);
    expect(o.main().textContent).toContain(tab.emptyTitle);
    expect(o.main().querySelector('app-program-filter-bar')).toBeNull();
    expect(o.main().textContent).not.toContain('match these filters');
  });

  it('keeps the filters in the Try again link while offline', async () => {
    const o = await openAdmin(
      adminRoutes(AdminArea, [{ path: tab.path, component: tab.component }]),
      urlOf(tab, 'status=draft&utm=x'),
    );
    o.acceptToken();
    o.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
    await o.flush();
    setBrowserOnline(false);
    await o.flush();
    const retry = document.querySelector('main a[data-slot="button"]');
    expect(retry?.getAttribute('href')).toBe(urlOf(tab, 'status=draft'));
    setBrowserOnline(true);
  });
});

describe('the filters around creating and publishing', () => {
  const [leagues, tournaments] = TABS;

  it('clear once a program is created, so the new draft is in view', async () => {
    const o = await open(tournaments, 'status=ended&sport=softball');
    const create = [...o.main().querySelectorAll('button')].find(
      (button) => text(button) === 'Create a tournament',
    )!;
    await o.press(create);
    const field = async (id: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await o.harness.fixture.whenStable();
    };
    await field('name', 'Echo');
    for (const id of ['sport-softball', 'format-10', 'level-rec', 'location-1']) {
      document.querySelector<HTMLElement>(`#${id}`)!.click();
      await o.harness.fixture.whenStable();
    }
    await field('start-date', '2027-05-01');
    await field('end-date', '2027-05-01');
    await field('registration-deadline', '2027-04-20');
    await field('maximum-teams', '8');
    document.querySelector<HTMLButtonElement>('#create-tournament button[type="submit"]')!.click();
    await o.flush();
    o.convex.calls[0].resolve({ tournamentId: 'tn_echo' });
    await o.flush();
    await o.flush();
    expect(o.url()).toBe(urlOf(tournaments));
    expect(o.chip('All').getAttribute('aria-current')).toBe('page');
    expect(o.names()).toHaveLength(4);
  });

  it('keep the publish notice and its focus when the published league leaves the list', async () => {
    const o = await open(leagues, 'status=draft');
    const publish = o
      .main()
      .querySelector<HTMLButtonElement>('#leagues-list button[aria-haspopup="dialog"]')!;
    await o.press(publish);
    const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find((button) =>
      text(button)?.startsWith('Publish league'),
    ) as HTMLButtonElement;
    await o.press(confirm);
    o.convex.calls[0].resolve(null);
    await o.emit(PROGRAMS.map((p) => (p.id === 'p1' ? { ...p, status: 'published' } : p)));
    await o.flush();
    expect(o.names()).toEqual([]);
    expect(o.main().textContent).toContain('No leagues match these filters.');
    const notice = o.main().querySelector('app-admin-alert [role="status"]')!;
    expect(text(notice)).toContain('Alpha is published.');
    expect(notice.contains(document.activeElement)).toBe(true);
    expect(o.url()).toBe(urlOf(leagues, 'status=draft'));
  });

  it('keep the copy link of a tournament, whose closed form a filter does not reopen', async () => {
    const o = await open(tournaments, 'copyOf=alpha#create-tournament');
    o.subscription('tournaments:getForCopy')!.emit(null);
    await o.flush();
    const panel = () => document.querySelector('[role="dialog"]');
    expect(panel()).not.toBeNull();
    panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await o.flush();
    expect(panel()).toBeNull();
    await o.press(o.chip('Draft'));
    await o.flush();
    expect(o.url()).toBe(urlOf(tournaments, 'copyOf=alpha&status=draft#create-tournament'));
    expect(panel()).toBeNull();
  });

  it('list the choices of each select', async () => {
    const o = await open(leagues);
    await openSelect(o.trigger('location')!, o.flush);
    expect(selectOptions().map(text)).toEqual([
      'All locations',
      'Pelican Shoals Sand Courts',
      'Redfish Flats Fields',
    ]);
  });
});

describe('a league with several seasons', () => {
  const leagues = TABS[0];

  it('is In progress while any published season is, and Published otherwise, also once every one has ended', async () => {
    const o = await open(leagues, '', []);
    const row = (id: string, name: string, seasonDates: object[]) => ({
      ...leagues.row({ ...PROGRAMS[2], id, name }),
      seasonDates,
    });
    o.subscription(leagues.list)!.emit([
      row('a', 'Running', [OVER, RUNNING]),
      row('b', 'Between seasons', [NOT_STARTED, OVER]),
      row('c', 'Over', [OVER]),
      row('d', 'No season', []),
    ]);
    await o.flush();
    expect([...o.main().querySelectorAll('app-program-status-badge')].map(text)).toEqual([
      'In progress',
      'Published',
      'Published',
      'Published',
    ]);
  });

  it('is listed under Published once every one has ended, and an address that asks for Ended shows every league', async () => {
    const o = await open(leagues, 'status=ended');
    expect(o.chips().map((a) => text(a))).not.toContainEqual(expect.stringContaining('Ended'));
    expect(o.chip('All').getAttribute('aria-current')).toBe('page');
    expect(o.names()).toHaveLength(4);
    await o.press(o.chip('Published'));
    expect(o.names()).toEqual(['Bravo', 'Delta']);
  });
});
