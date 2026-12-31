import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { LEAGUE_GAME_MESSAGES } from '../../../../convex/lib/leagueGameInput';
import { LEAGUE_RESULT_MESSAGES } from '../../../../convex/lib/leagueResults';
import { MainFocusRecord } from '../../core/replaced-focus';
import { chooseOption, openSelect, selectOptions } from '../../ui/testing/select-driver';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { expectStickyFooterWithFocusFix } from '../admin/testing/sticky-footer-check';
import { COED, GULF } from '../league/testing/league-harness';
import {
  EMPTY_SEASON,
  GET_VIEW,
  LIST_GAMES,
  openLoadingSeason,
  openSeason,
} from './testing/season-harness';
import { expectQuestion, goAhead } from '../admin/testing/question';
import { gameName } from './season-schedule-text';

const CREATE = 'leagueGames:create';
const UPDATE = 'leagueGames:update';
const UNDO_UPDATE = 'leagueGames:undoUpdate';
const REMOVE = 'leagueGames:remove';
const CLEAR = 'leagueGames:clearResult';
const ENTER = 'leagueGames:enterResult';
const UNDO_REMOVE = 'leagueGames:undoRemove';
const PUBLISH = 'leagueGames:publishSchedule';
const REMOVE_DRAFTS = 'leagueGames:removeDrafts';
const UNDO_REMOVE_DRAFTS = 'leagueGames:undoRemoveDrafts';
const GENERATE = 'leagueGames:generate';

const SEASON_ID = 'se_summer27';
const SEASON_PATH = `/app/organizations/${GULF.slug}/leagues/${COED.slug}/seasons/summer-2027`;
const NOT_CONFIRMED = 'Sunburnt';

const team = (teamId: string, name: string, confirmed = true) => ({
  teamId,
  name,
  confirmed,
  captainName: 'Remy Castillo',
  rosterCount: 4,
  pendingInviteCount: 0,
  reasons: [],
});

const TEAMS = [
  team('t_driftline', 'Driftline'),
  team('t_sandstorm', 'Sandstorm'),
  team('t_shore', 'Shore Thing'),
  team('t_sunburnt', NOT_CONFIRMED, false),
  team('t_tide', 'Tide Pool'),
];

const SEASON = {
  ...EMPTY_SEASON,
  startDate: '2027-03-01',
  endDate: '2027-05-31',
  registrationDeadline: '2027-02-20',
  teams: TEAMS,
  teamCount: TEAMS.length,
};

const inGame = (teamId: string) => {
  const { name, confirmed } = TEAMS.find((each) => each.teamId === teamId)!;
  return { teamId, name, confirmed };
};

const game = (gameId: string, teamAId: string, teamBId: string, changes: object = {}) => ({
  gameId,
  date: '2027-02-20',
  startTime: '18:00',
  teamA: inGame(teamAId),
  teamB: inGame(teamBId),
  locationId: 'loc_bayside',
  locationName: 'Bayside Athletic Complex',
  status: 'draft',
  result: null,
  reports: [],
  ...changes,
});

const DRAFT = game('g_draft', 't_shore', 't_sandstorm');
const PUBLISHED = game('g_published', 't_driftline', 't_tide', { status: 'published' });
const HELD = game('g_held', 't_shore', 't_sunburnt', { date: '2027-03-06' });

const RESULT = {
  score: { kind: 'sets', sets: [{ a: 21, b: 17 }] },
  winnerTeamId: 't_driftline',
  forfeitTeamId: null,
  resultEnteredAt: 1,
};

const VALUES = {
  teamAId: 't_shore',
  teamBId: 't_sandstorm',
  date: '2027-02-20',
  startTime: '18:00',
  locationId: 'loc_bayside',
};

const refusal = (
  code: 'seasonGamesLimit' | 'changedSince' | 'scheduleChanged' | 'changedBeforeDelete',
) => new ConvexError({ code, message: LEAGUE_GAME_MESSAGES[code] });

describe('SeasonSchedule', () => {
  type Opened = Awaited<ReturnType<typeof openSeason>>;
  let o: Opened;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  let scrolled: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2027-02-10T18:00:00Z'));
    // jsdom has no scrollIntoView.
    scrolled = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scrolled;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  async function open(games: unknown = [], view: object = SEASON) {
    o = await openSeason(view, { games });
  }
  async function show(games: unknown) {
    o.subscription(LIST_GAMES)!.emit(games);
    await o.flush();
  }

  const section = () => o.page.querySelector<HTMLElement>('section#schedule')!;
  const table = () => section().querySelector<HTMLElement>('table')!;
  const form = () => document.querySelector<HTMLElement>('#game-form');
  const generator = () => document.querySelector<HTMLElement>('#generate-form');
  const addLink = () => section().querySelector<HTMLAnchorElement>('a[data-add-link]')!;
  const openAdd = async () => {
    addLink().focus();
    addLink().click();
    await o.flush();
  };
  const closePanel = async () => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await o.flush();
  };
  async function openAdding(games: unknown = [], view: object = SEASON) {
    await open(games, view);
    await openAdd();
  }
  const calls = () => o.convex.calls.map(({ name, args }) => [name, args]);
  const buttonIn = (root: ParentNode, label: string | RegExp) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      typeof label === 'string'
        ? text(button) === label || text(button)!.startsWith(`${label} `)
        : label.test(text(button)!),
    );
  const press = async (root: ParentNode, label: string | RegExp) => {
    const button = buttonIn(root, label)!;
    button.focus();
    button.click();
    await o.flush();
  };
  const field = (id: string) => form()!.querySelector<HTMLInputElement>(`#game-${id}`)!;
  const fieldError = (id: string) => text(form()!.querySelector(`#game-${id}-error`)) ?? null;
  const type = async (id: 'date' | 'time', value: string) => {
    field(id).value = value;
    field(id).dispatchEvent(new Event('input'));
    await o.flush();
  };
  const choose = (id: 'team-a' | 'team-b' | 'location', key: string) =>
    chooseOption(field(id), key, o.flush);
  /** Focus moves on to the form's button, as Tab does in the end. */
  const leave = async (id: string) => {
    field(id).focus();
    form()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.focus();
    await o.flush();
  };
  const entered = () => ({
    teamA: text(field('team-a')),
    teamB: text(field('team-b')),
    date: field('date').value,
    time: field('time').value,
    location: text(field('location')),
  });
  const fill = async () => {
    await choose('team-a', 't_shore');
    await choose('team-b', 't_sandstorm');
    await type('date', '2027-02-20');
    await type('time', '18:00');
  };
  // The template drops the whitespace between elements, so `textContent` runs one into the next.
  const spaced = (element: Element | null) =>
    element?.innerHTML
      .replace(/<!--.*?-->|<[^>]*>/gs, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const formStatus = () => spaced(form()!.querySelector('[data-slot="game-status"]'));
  const status = () => spaced(section().querySelector('[data-slot="schedule-status"]'));
  const alertIn = (root: ParentNode) => root.querySelector<HTMLElement>('[data-slot="alert"]');
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const rows = () =>
    [...section().querySelectorAll('[data-slot="game"]')].map((row) => ({
      time: text(row.querySelector('[data-slot="game-time"]')),
      teams: text(row.querySelector('[data-slot="game-teams"] > span')),
      location: text(row.querySelector('[data-slot="game-location"]')),
      badges: [...row.querySelectorAll('[data-slot="badge"]')].map(text),
    }));
  const publishButton = () => buttonIn(section(), /^Publish schedule/);

  describe('the list', () => {
    it('invites the first game with both buttons, opening no form, and no Publish schedule, when the season has no games', async () => {
      await open([]);
      expect(text(section().querySelector('[data-slot="schedule-empty"]'))).toBe(
        'No games yet. Generate a round robin, or add games one at a time. Nobody sees them until you publish the schedule.',
      );
      const links = [...section().querySelectorAll<HTMLAnchorElement>('a[data-slot="button"]')];
      expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
        ['Generate games', `${SEASON_PATH}#generate-games`],
        ['Add a game', `${SEASON_PATH}#add-game`],
      ]);
      expect(form()).toBeNull();
      expect(generator()).toBeNull();
      expect(publishButton()).toBeUndefined();
    });

    it('says games wait for two teams, with no button, when fewer have registered', async () => {
      await open([], { ...SEASON, teams: TEAMS.slice(0, 1), teamCount: 1 });
      expect(text(section().querySelector('[data-slot="schedule-empty"]'))).toBe(
        'No games yet. You can add games once two teams have registered.',
      );
      expect(section().querySelector('a[data-slot="button"]')).toBeNull();
    });

    it('groups the games by date, each with its time, teams, location, and badges', async () => {
      vi.setSystemTime(Date.parse('2027-02-25T18:00:00Z'));
      await open([DRAFT, PUBLISHED, HELD]);
      expect(
        [...section().querySelectorAll('[data-slot="game-date"]')].map((date) => [
          text(date),
          date.getAttribute('rowspan'),
        ]),
      ).toEqual([
        ['Sat, Feb 20, 2027', '2'],
        ['Sat, Mar 6, 2027', '1'],
      ]);
      const location = 'Bayside Athletic Complex';
      expect(rows()).toEqual([
        {
          time: '6:00 PM',
          teams: 'Shore Thing v Sandstorm',
          location,
          badges: ['Draft', 'Date passed'],
        },
        { time: '6:00 PM', teams: 'Driftline v Tide Pool', location, badges: ['Published'] },
        {
          time: '6:00 PM',
          teams: 'Shore Thing v Sunburnt',
          location,
          badges: ['Not confirmed', 'Draft'],
        },
      ]);
    });

    it('offers the stat lines of a game with a played result only', async () => {
      const forfeited = { ...RESULT, forfeitTeamId: 't_tide' };
      await open([
        DRAFT,
        PUBLISHED,
        { ...PUBLISHED, gameId: 'g_played', result: RESULT },
        { ...PUBLISHED, gameId: 'g_forfeit', result: forfeited },
      ]);
      const toggles = [...section().querySelectorAll('app-game-stat-lines button')];
      expect(toggles.map((toggle) => text(toggle))).toEqual([
        'Stat lines of Driftline v Tide Pool, Sat, Feb 20, 2027, 6:00 PM',
      ]);
      (toggles[0] as HTMLButtonElement).click();
      await o.flush();
      expect(o.subscription('statLines:forGame')!.args).toEqual({ gameId: 'g_played' });
      o.subscription('statLines:forGame')!.fail(new Error('boom'));
      await o.flush();
      expect(section().querySelector('app-game-stat-lines a')!.getAttribute('href')).toBe(
        SEASON_PATH,
      );
    });

    it('names the game in each row’s buttons', async () => {
      await open([DRAFT]);
      const name = 'Shore Thing v Sandstorm, Sat, Feb 20, 2027, 6:00 PM';
      expect([...section().querySelectorAll('[data-slot="game"] button')].map(text)).toEqual([
        `Edit ${name}`,
        `Delete ${name}`,
      ]);
    });
  });

  describe('states', () => {
    it('shows a skeleton shaped like the rows, with a status, while the schedule loads', async () => {
      o = await openSeason(SEASON, { games: 'unanswered' });
      expect(section().querySelector('[data-slot="schedule-skeleton"]')).not.toBeNull();
      expect(text(section().querySelector('.sr-only[role="status"]'))).toBe(
        'Loading the schedule.',
      );
      expect(section().querySelector('a[data-add-link]')).toBeNull();
    });

    it('says the schedule could not be loaded, with Try again, and keeps the rest of the page', async () => {
      o = await openSeason(SEASON, { games: 'unanswered' });
      o.subscription(LIST_GAMES)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(alertIn(section()))).toContain("Couldn't load the schedule.");
      const retry = alertIn(section())!.querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(SEASON_PATH);
      expect(o.page.querySelector('#teams-heading')).not.toBeNull();
    });

    it('keeps the last answer offline', async () => {
      await open([DRAFT]);
      setBrowserOnline(false);
      await o.flush();
      expect(rows()).toHaveLength(1);
    });

    it('says the schedule needs a connection when it goes offline before it answers', async () => {
      o = await openSeason(SEASON, { games: 'unanswered' });
      setBrowserOnline(false);
      await o.flush();
      expect(text(section().querySelector('[data-slot="offline-line"]'))).toBe(
        "The schedule shows when you're connected.",
      );
    });
  });

  describe('adding a game', () => {
    it('preselects the only location, saves a draft, and keeps everything but the teams', async () => {
      await openAdding();
      expect(text(form()!.querySelector('h2'))).toBe('Add a game');
      expect(document.activeElement).toBe(field('team-a'));
      expect(entered().location).toBe('Bayside Athletic Complex');
      await fill();
      await press(form()!, 'Add game');
      expect(calls()).toEqual([[CREATE, { seasonId: SEASON_ID, ...VALUES }]]);
      o.convex.calls[0].resolve({ gameId: 'g_new' });
      await show([DRAFT]);
      expect(formStatus()).toBe('Game added. Add another, or publish the schedule.');
      expect(entered()).toEqual({
        teamA: 'Choose a team',
        teamB: 'Choose a team',
        date: '2027-02-20',
        time: '18:00',
        location: 'Bayside Athletic Complex',
      });
      expect(document.activeElement).toBe(field('team-a'));
      expect(form()!.querySelector('[data-slot="field-error"]')).toBeNull();

      await closePanel();
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(addLink());
    });

    it('leaves a modified click on Add a game to the browser, so the link opens in a new tab', async () => {
      await open([DRAFT]);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
      addLink().dispatchEvent(click);
      await o.flush();
      expect(click.defaultPrevented).toBe(false);
      expect(form()).toBeNull();
    });

    it('keeps the panel open while a game is being added', async () => {
      await openAdding();
      await fill();
      await press(form()!, 'Add game');
      await closePanel();
      field('team-a').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await o.flush();
      expect(form()).not.toBeNull();
    });

    it('leaves the location to choose when the league has several', async () => {
      o = await openLoadingSeason();
      const locations = [...COED.locations, { locationId: 'loc_pier', name: 'Pier Fields' }];
      o.subscription(GET_VIEW)!.emit({ ...SEASON, league: { ...COED, locations } });
      await o.flush();
      o.subscription('waitlist:listForOrganizer')!.emit({ rows: [], waitlistCount: 0 });
      o.subscription('freeAgents:listForOrganizer')!.emit({ rows: [], hasMore: false });
      await o.flush();
      await show([]);
      await openAdd();
      expect(entered().location).toBe('Choose a location');
      await leave('location');
      expect(fieldError('location')).toBe('Choose a location.');
      await choose('location', 'loc_pier');
      expect(fieldError('location')).toBeNull();
    });

    it('lists the season’s teams in both team selects', async () => {
      await openAdding();
      await openSelect(field('team-a'), o.flush);
      expect(selectOptions().map(text)).toEqual(TEAMS.map(({ name }) => name));
    });

    it('checks an empty field when focus moves on in the form, and not when it leaves the form', async () => {
      await openAdding();
      field('team-a').focus();
      document.querySelector<HTMLElement>('button[aria-label="Close"]')!.focus();
      await o.flush();
      expect(fieldError('team-a')).toBeNull();

      for (const id of ['team-a', 'team-b', 'date', 'time']) await leave(id);
      expect(['team-a', 'team-b', 'date', 'time'].map(fieldError)).toEqual([
        'Choose a team.',
        'Choose a team.',
        'Enter the date.',
        'Enter the start time.',
      ]);
      expect(field('date').getAttribute('aria-describedby')).toBe('game-date-error');
    });

    it('refuses the same team twice and a date outside the season, until each is put right', async () => {
      await openAdding();
      await choose('team-a', 't_shore');
      await choose('team-b', 't_shore');
      await leave('team-b');
      expect(fieldError('team-b')).toBe('Choose two different teams.');
      await choose('team-b', 't_sandstorm');
      expect(fieldError('team-b')).toBeNull();

      await type('date', '2027-02-09');
      expect(fieldError('date')).toBeNull();
      await leave('date');
      expect(fieldError('date')).toBe('Choose today or a later date.');
      await type('date', '2027-06-01');
      expect(fieldError('date')).toBe('Choose a date on or before May 31, 2027.');
      await type('date', '2027-05-31');
      expect(fieldError('date')).toBeNull();
    });

    it('names the team that already plays then, on leaving the time that clashes', async () => {
      await openAdding([DRAFT]);
      await choose('team-a', 't_tide');
      await choose('team-b', 't_sandstorm');
      await type('date', '2027-02-20');
      await type('time', '18:00');
      await leave('time');
      expect(fieldError('team-b')).toBe('Sandstorm already plays at 6:00 PM on Feb 20, 2027.');
      expect(fieldError('team-a')).toBeNull();
    });

    it('checks every field on Add game and focuses the first one to fix, sending nothing', async () => {
      await openAdding();
      await press(form()!, 'Add game');
      expect(document.activeElement).toBe(field('team-a'));
      expect(form()!.querySelectorAll('[data-slot="field-error"]')).toHaveLength(4);
      expect(calls()).toEqual([]);
    });

    it('shows the server’s refusal under its field, with the input kept', async () => {
      await openAdding();
      await fill();
      const before = entered();
      await press(form()!, 'Add game');
      const message = LEAGUE_GAME_MESSAGES.teamBusy('Sandstorm', '2027-02-20', '18:00');
      o.convex.calls[0].reject(new ConvexError({ field: 'teamBId', code: 'teamBusy', message }));
      await o.flush();
      expect(fieldError('team-b')).toBe('Sandstorm already plays at 6:00 PM on Feb 20, 2027.');
      expect(document.activeElement).toBe(field('team-b'));
      expect(entered()).toEqual(before);
    });

    it('says the season is full, with the input kept', async () => {
      await openAdding();
      await fill();
      const before = entered();
      await press(form()!, 'Add game');
      o.convex.calls[0].reject(refusal('seasonGamesLimit'));
      await o.flush();
      expect(text(alertIn(form()!))).toContain(
        'This season has 300 games, the most it can hold. Delete a game to add another.',
      );
      expect(document.activeElement).toBe(alertIn(form()!));
      expect(entered()).toEqual(before);
    });

    it('sends nothing offline, says so, and keeps the input', async () => {
      await openAdding();
      await fill();
      const before = entered();
      setBrowserOnline(false);
      await o.flush();
      expect(buttonIn(form()!, 'Add game')!.getAttribute('aria-disabled')).toBe('true');
      await press(form()!, 'Add game');
      expect(text(alertIn(form()!))).toContain("You're offline. Nothing was sent.");
      expect(entered()).toEqual(before);
      expect(calls()).toEqual([]);
    });

    it('keeps its action in a sticky footer that never hides the focused field', async () => {
      await openAdding();
      expectStickyFooterWithFocusFix(o.harness.routeDebugElement!, form()!.querySelector('form')!);
    });
  });

  describe('editing a game', () => {
    const saveEdit = async (row: object, stored: string) => {
      await open([row]);
      await press(section(), 'Edit');
      await type('date', '2027-03-05');
      await press(form()!, 'Save game');
      const written = { ...VALUES, date: '2027-03-05' };
      expect(calls()).toEqual([[UPDATE, { gameId: 'g_draft', ...written }]]);
      const result = { earlier: VALUES, written: { ...written, status: stored } };
      o.convex.calls[0].resolve(result);
      await show([{ ...row, date: '2027-03-05' }]);
      return result;
    };

    it('opens a panel named for the game, filled with it, with focus on the first team, and Cancel closes it', async () => {
      await open([DRAFT, HELD]);
      await press(section(), /^Edit Shore Thing v Sunburnt/);
      expect(text(form()!.querySelector('h2'))).toBe(
        'Edit Shore Thing v Sunburnt, Sat, Mar 6, 2027, 6:00 PM',
      );
      expect(entered()).toEqual({
        teamA: 'Shore Thing',
        teamB: 'Sunburnt',
        date: '2027-03-06',
        time: '18:00',
        location: 'Bayside Athletic Complex',
      });
      expect(document.activeElement).toBe(field('team-a'));
      expect(buttonIn(form()!, 'Save game')).toBeDefined();

      await press(form()!, 'Cancel');
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(buttonIn(section(), /^Edit Shore Thing v Sunburnt/));
      expect(calls()).toEqual([]);

      await openAdd();
      expect(entered()).toMatchObject({ teamA: 'Choose a team', date: '', time: '' });
      expect(buttonIn(form()!, 'Cancel')).toBeUndefined();
    });

    it('closes the panel on a save, says so on the schedule with focus, and undoes the save', async () => {
      const result = await saveEdit(DRAFT, 'draft');
      expect(form()).toBeNull();
      expect(status()).toBe('Game changed. Undo');
      expect(spaced(document.activeElement)).toBe('Game changed. Undo');

      await press(section(), 'Undo');
      expect(calls()[1]).toEqual([UNDO_UPDATE, { gameId: 'g_draft', ...result }]);
      o.convex.calls[1].resolve(null);
      await o.flush();
      expect(status()).toBe('Earlier details restored.');
      expect(text(document.activeElement)).toBe('Earlier details restored.');
    });

    it('keeps the panel open with what was typed when the save fails', async () => {
      await open([DRAFT]);
      await press(section(), 'Edit');
      await type('time', '19:30');
      await press(form()!, 'Save game');
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(text(alertIn(form()!))).toContain('The game could not be saved.');
      expect(field('time').value).toBe('19:30');
      expect(status()).toBe('');
    });

    it('says players see the new details of a published game', async () => {
      await saveEdit({ ...DRAFT, status: 'published' }, 'published');
      expect(status()).toBe('Game changed. Players see the new details. Undo');
    });

    it('offers Undo back to a date that has passed', async () => {
      vi.setSystemTime(Date.parse('2027-02-21T18:00:00Z'));
      const result = await saveEdit({ ...DRAFT, status: 'published' }, 'published');
      await press(section(), 'Undo');
      expect(calls()[1]).toEqual([UNDO_UPDATE, { gameId: 'g_draft', ...result }]);
    });

    it('says why an Undo after another organizer’s edit is refused', async () => {
      await saveEdit(DRAFT, 'draft');
      await press(section(), 'Undo');
      o.convex.calls[1].reject(refusal('changedSince'));
      await o.flush();
      expect(status()).toContain('The game changed since this save, so it cannot be undone.');
    });

    it('sends neither a save nor an Undo offline', async () => {
      await saveEdit(DRAFT, 'draft');
      setBrowserOnline(false);
      await press(section(), 'Undo');
      expect(status()).toContain("You're offline. Nothing was undone.");
      await press(section(), 'Edit');
      await press(form()!, 'Save game');
      expect(text(alertIn(form()!))).toContain("You're offline. Nothing was sent.");
      expect(entered().date).toBe('2027-03-05');
      expect(calls()).toHaveLength(1);
    });

    it('opens no form while an Undo runs', async () => {
      await saveEdit(DRAFT, 'draft');
      await press(section(), 'Undo');
      expect(addLink().getAttribute('aria-disabled')).toBe('true');
      await press(section(), 'Edit');
      expect(form()).toBeNull();
      await openAdd();
      expect(form()).toBeNull();
      section().querySelector<HTMLAnchorElement>('a[data-generate-link]')!.click();
      await o.flush();
      expect(generator()).toBeNull();

      o.convex.calls[1].resolve(null);
      await o.flush();
      await press(section(), 'Edit');
      expect(form()).not.toBeNull();
    });

    it('opens no form while a delete runs, and shows the buttons as unavailable', async () => {
      await open([DRAFT]);
      await press(table(), 'Delete');
      await goAhead(o);
      expect(addLink().getAttribute('aria-disabled')).toBe('true');
      expect(addLink().classList.contains('opacity-50')).toBe(true);
      await openAdd();
      await press(section(), 'Edit');
      expect(form()).toBeNull();
    });

    it('a delete that answers while another panel is open says so on the page, which cannot take focus', async () => {
      await open([DRAFT]);
      await press(table(), 'Delete');
      await goAhead(o);
      await press(o.page, 'Edit maximum teams');
      const limit = document.querySelector<HTMLInputElement>('#limit-form input')!;
      expect(document.activeElement).toBe(limit);
      o.convex.calls[0].resolve({ removed: { ...VALUES, status: 'draft' } });
      await show([]);
      expect(status()).toBe('Game deleted. Undo');
      expect(o.page.closest('[inert]')).not.toBeNull();
    });

    it.each(['draft', 'published'])(
      'takes back the Undo of a saved %s game once it is deleted',
      async (stored) => {
        await saveEdit({ ...DRAFT, status: stored }, stored);
        await press(table(), 'Delete');
        await press(dialog()!, 'Delete game');
        o.convex.calls[1].resolve({ removed: { ...VALUES, status: stored } });
        await show([]);
        expect(status()).toBe(stored === 'draft' ? 'Game deleted. Undo' : 'Game deleted.');
      },
    );

    it.each(['gameHasReports', 'gameHasResult'] as const)(
      'says under the first team why a game with %s keeps its teams',
      async (code) => {
        await open([PUBLISHED]);
        await press(section(), 'Edit');
        await press(form()!, 'Save game');
        const message = LEAGUE_RESULT_MESSAGES[code];
        o.convex.calls[0].reject(new ConvexError({ code, field: 'teamAId', message }));
        await o.flush();
        expect(fieldError('team-a')).toBe(message);
        expect(document.activeElement).toBe(field('team-a'));
      },
    );

    it('keeps the form when another organizer deletes the game, says it has gone, and Cancel leaves focus on the heading', async () => {
      await open([DRAFT]);
      await press(section(), 'Edit');
      await show([]);
      expect(text(form()!.querySelector('h2'))).toContain('Edit Shore Thing v Sandstorm');
      expect(entered().teamA).toBe('Shore Thing');
      await press(form()!, 'Save game');
      o.convex.calls[0].reject(new Error('Not allowed'));
      await o.flush();
      expect(text(alertIn(form()!))).toContain('It is no longer on the schedule.');

      await press(form()!, 'Cancel');
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(section().querySelector('#schedule-heading'));
    });

    it('leaves focus on the heading when the Close button leaves a game deleted meanwhile', async () => {
      await open([DRAFT]);
      await press(section(), 'Edit');
      await show([]);
      await closePanel();
      expect(document.activeElement).toBe(section().querySelector('#schedule-heading'));
    });
  });

  describe('deleting a game', () => {
    it('asks before it deletes a draft, then offers Undo, which adds it back', async () => {
      await open([DRAFT, HELD]);
      const pressDelete = () => press(section(), /^Delete Shore Thing v Sandstorm/);
      await expectQuestion(o, pressDelete, () => buttonIn(section(), /^Delete Shore Thing/), {
        heading: 'Delete the draft game?',
        body: `${gameName(DRAFT)} goes off the schedule. You can undo this right after.`,
        action: 'Delete game',
      });
      await pressDelete();
      await goAhead(o);
      expect(calls()).toEqual([[REMOVE, { gameId: 'g_draft', shownStatus: 'draft' }]]);
      o.convex.calls[0].resolve({ removed: { ...VALUES, status: 'draft' } });
      await show([HELD]);
      expect(status()).toBe('Game deleted. Undo');
      expect(spaced(document.activeElement)).toBe('Game deleted. Undo');

      // A day on, its date has passed.
      vi.setSystemTime(Date.parse('2027-02-21T18:00:00Z'));
      await press(section(), 'Undo');
      expect(calls()[1]).toEqual([UNDO_REMOVE, { seasonId: SEASON_ID, game: VALUES }]);
      o.convex.calls[1].resolve({ gameId: 'g_again' });
      await o.flush();
      expect(status()).toBe('Game restored as a draft.');
    });

    it('says why the Undo of a delete is refused', async () => {
      await open([DRAFT]);
      await press(table(), 'Delete');
      await goAhead(o);
      o.convex.calls[0].resolve({ removed: { ...VALUES, status: 'draft' } });
      await show([]);
      await press(section(), 'Undo');
      o.convex.calls[1].reject(refusal('seasonGamesLimit'));
      await o.flush();
      expect(status()).toContain(LEAGUE_GAME_MESSAGES.seasonGamesLimit);
    });

    it('asks before it deletes a published game, then offers no Undo', async () => {
      await open([{ ...DRAFT, status: 'published' }]);
      await press(table(), 'Delete');
      expect(spaced(dialog())).toContain(
        "Delete the game on Feb 20, 2027? Shore Thing v Sandstorm, Sat, Feb 20, 2027, 6:00 PM goes off the public schedule, and its score reports and stat lines are deleted. This can't be undone.",
      );
      expect(calls()).toEqual([]);
      await press(dialog()!, 'Delete game');
      expect(calls()).toEqual([[REMOVE, { gameId: 'g_draft', shownStatus: 'published' }]]);
      o.convex.calls[0].resolve({ removed: { ...VALUES, status: 'published' } });
      await show([]);
      expect(dialog()).toBeNull();
      expect(status()).toBe('Game deleted.');
      expect(text(document.activeElement)).toBe('Game deleted.');
    });

    it('puts focus back on Delete when the question is cancelled', async () => {
      await open([PUBLISHED]);
      await press(table(), 'Delete');
      await press(dialog()!, 'Cancel');
      expect(document.activeElement).toBe(buttonIn(section(), 'Delete'));
      expect(calls()).toEqual([]);
    });

    it('says in its row that a draft published meanwhile changed, and asks before the next delete', async () => {
      await open([DRAFT, HELD]);
      await press(section(), /^Delete Shore Thing v Sandstorm/);
      await goAhead(o);
      await show([{ ...DRAFT, status: 'published' }, HELD]);
      o.convex.calls[0].reject(refusal('changedBeforeDelete'));
      await o.flush();
      const note = alertIn(section().querySelector('[data-slot="game"]')!)!;
      expect(text(note)).toBe('This game changed, so it was not deleted.');
      expect(document.activeElement).toBe(note);
      expect(rows()[0].badges).toEqual(['Published']);
      expect(section().querySelectorAll('[data-slot="alert"]')).toHaveLength(1);
      expect(status()).toBe('');

      await press(section(), /^Delete Shore Thing v Sandstorm/);
      expect(alertIn(section())).toBeNull();
      expect(dialog()).not.toBeNull();
      expect(calls()).toHaveLength(1);
    });

    it('sends an organizer to clear the result first, and asks nothing', async () => {
      await open([{ ...PUBLISHED, result: RESULT }]);
      await press(table(), 'Delete');
      const note = alertIn(section().querySelector('[data-slot="game"]')!)!;
      expect(text(note)).toBe(LEAGUE_RESULT_MESSAGES.gameHasResult);
      expect(document.activeElement).toBe(note);
      expect(buttonIn(section(), 'Delete')!.getAttribute('aria-haspopup')).toBeNull();
      expect(dialog()).toBeNull();
      expect(calls()).toEqual([]);
    });

    it('drops the refusal once the result is cleared, and keeps it away when the clear is undone', async () => {
      await open([{ ...PUBLISHED, result: RESULT }]);
      await press(table(), 'Delete');
      await press(section(), 'Clear');
      await goAhead(o);
      expect(calls()).toEqual([[CLEAR, { gameId: 'g_published', expected: 1 }]]);
      const { score } = RESULT;
      o.convex.calls[0].resolve({ winnerName: null, resultEnteredAt: null, previous: { score } });
      await show([PUBLISHED]);
      const row = () => spaced(section().querySelector('[data-slot="game"]'));
      expect(row()).toContain('Result cleared');
      expect(row()).not.toContain(LEAGUE_RESULT_MESSAGES.gameHasResult);

      await press(section(), 'Undo');
      expect(calls()[1]).toEqual([ENTER, { gameId: 'g_published', score }]);
      o.convex.calls[1].resolve({ winnerName: 'Driftline', resultEnteredAt: 2, previous: null });
      await show([{ ...PUBLISHED, result: { ...RESULT, resultEnteredAt: 2 } }]);
      expect(row()).not.toContain(LEAGUE_RESULT_MESSAGES.gameHasResult);
    });

    it('moves focus from the refusal to the schedule when another organizer clears the result', async () => {
      await open([{ ...PUBLISHED, result: RESULT }]);
      o.page.id = 'main';
      TestBed.inject(MainFocusRecord).listen();
      await press(table(), 'Delete');
      expect(document.activeElement).toBe(alertIn(section()));
      await show([PUBLISHED]);
      expect(alertIn(section())).toBeNull();
      expect(document.activeElement).toBe(section());
    });

    it('says in the question that a result entered meanwhile keeps the game, and leaves only Cancel', async () => {
      await open([PUBLISHED]);
      await press(table(), 'Delete');
      await press(dialog()!, 'Delete game');
      const { gameHasResult } = LEAGUE_RESULT_MESSAGES;
      o.convex.calls[0].reject(new ConvexError({ code: 'gameHasResult', message: gameHasResult }));
      await o.flush();
      expect(spaced(dialog())).toContain(gameHasResult);
      expect(buttonIn(dialog()!, 'Delete game')).toBeUndefined();
    });

    it('says a draft another organizer deleted first is no longer on the schedule', async () => {
      await open([DRAFT]);
      await press(table(), 'Delete');
      await goAhead(o);
      await show([]);
      o.convex.calls[0].reject(new Error('Not allowed'));
      await o.flush();
      expect(text(alertIn(section()))).toContain('It is no longer on the schedule.');
      expect(document.activeElement).toBe(alertIn(section()));
    });

    it('says a published game another organizer deleted first is gone, and leaves only Cancel', async () => {
      await open([PUBLISHED]);
      await press(table(), 'Delete');
      await show([]);
      await press(dialog()!, 'Delete game');
      o.convex.calls[0].reject(new Error('Not allowed'));
      await o.flush();
      expect(spaced(dialog())).toContain('It is no longer on the schedule.');
      expect(spaced(dialog())).not.toContain('Check your connection');
      expect(buttonIn(dialog()!, 'Delete game')).toBeUndefined();
      await press(dialog()!, 'Cancel');
      expect(document.activeElement).toBe(section().querySelector('#schedule-heading'));
    });

    it('asks again about another game after one that had gone', async () => {
      await open([PUBLISHED]);
      await press(table(), 'Delete');
      await show([]);
      await press(dialog()!, 'Delete game');
      o.convex.calls[0].reject(new Error('Not allowed'));
      await o.flush();
      await press(dialog()!, 'Cancel');
      await show([{ ...DRAFT, status: 'published' }]);
      await press(table(), 'Delete');
      expect(buttonIn(dialog()!, 'Delete game')).toBeDefined();
    });

    it('deletes and undoes nothing offline, and says so', async () => {
      await open([DRAFT, HELD]);
      await press(table(), 'Delete');
      await goAhead(o);
      o.convex.calls[0].resolve({ removed: { ...VALUES, status: 'draft' } });
      await show([HELD]);
      setBrowserOnline(false);
      await press(section(), 'Undo');
      expect(status()).toContain("You're offline. Nothing was undone.");
      await press(table(), 'Delete');
      expect(text(alertIn(section()))).toContain("You're offline. Nothing was sent.");
      expect(document.activeElement).toBe(alertIn(section()));
      expect(calls()).toHaveLength(1);
    });
  });

  describe('deleting every draft', () => {
    const dayOf = (index: number) => `2027-03-${String(index + 1).padStart(2, '0')}`;
    const draftsOf = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        game(`g_${index}`, 't_shore', 't_sandstorm', { date: dayOf(index) }),
      );
    const DRAFTS = draftsOf(28);
    const KEPT = Array.from({ length: 6 }, (_, index) =>
      game(`g_kept_${index}`, 't_driftline', 't_tide', {
        date: dayOf(index),
        startTime: '20:00',
        status: 'published',
      }),
    );
    const removedOf = (drafts: readonly ReturnType<typeof game>[]) =>
      drafts.map(({ teamA, teamB, date, startTime, locationId }) => ({
        teamAId: teamA.teamId,
        teamBId: teamB.teamId,
        date,
        startTime,
        locationId,
      }));

    const bulkButton = () => buttonIn(section(), /^(Delete draft games|Deleting…)/);
    const askBulk = () => press(section(), /^Delete draft games/);
    const pressBulk = async () => {
      await askBulk();
      await goAhead(o);
    };
    async function deleteDrafts(drafts = DRAFTS, left: unknown[] = KEPT) {
      await pressBulk();
      await show(left);
      o.convex.calls[0].resolve({ removed: removedOf(drafts) });
      await o.flush();
    }

    it('asks first, with the count, and a dismissed question deletes nothing', async () => {
      await open([...DRAFTS, ...KEPT]);
      await expectQuestion(o, askBulk, bulkButton, {
        heading: 'Delete 28 draft games?',
        body: 'They go off the schedule, and published games stay. You can undo this right after.',
        action: 'Delete draft games',
      });
    });

    it('sends the count that was confirmed when a draft was added since', async () => {
      await open([DRAFT, HELD]);
      await askBulk();
      await show([DRAFT, HELD, ...DRAFTS]);
      await goAhead(o);
      expect(calls()).toEqual([[REMOVE_DRAFTS, { seasonId: SEASON_ID, expected: 2 }]]);
    });

    it('deletes them all once confirmed, keeps the published games, and offers Undo with focus', async () => {
      await open([...DRAFTS, ...KEPT]);
      expect(text(bulkButton())).toBe('Delete draft games (28)');

      await pressBulk();
      expect(calls()).toEqual([[REMOVE_DRAFTS, { seasonId: SEASON_ID, expected: 28 }]]);
      expect(text(bulkButton())).toBe('Deleting…');
      expect(bulkButton()!.getAttribute('aria-disabled')).toBe('true');
      bulkButton()!.click();
      await o.flush();
      expect(calls()).toHaveLength(1);
      await show(KEPT);
      o.convex.calls[0].resolve({ removed: removedOf(DRAFTS) });
      await o.flush();

      expect(dialog()).toBeNull();
      expect(rows()).toHaveLength(6);
      expect(bulkButton()).toBeUndefined();
      expect(status()).toBe('28 draft games deleted. Undo');
      expect(spaced(document.activeElement)).toBe('28 draft games deleted. Undo');
    });

    it('adds them back with Undo', async () => {
      await open([...DRAFTS, ...KEPT]);
      await deleteDrafts();

      await press(section(), 'Undo');
      expect(calls()[1]).toEqual([
        UNDO_REMOVE_DRAFTS,
        { seasonId: SEASON_ID, games: removedOf(DRAFTS) },
      ]);
      await show([...DRAFTS, ...KEPT]);
      o.convex.calls[1].resolve(null);
      await o.flush();

      expect(status()).toBe('28 draft games restored.');
      expect(text(document.activeElement)).toBe('28 draft games restored.');
    });

    it.each([
      [
        'a team is busy',
        {
          code: 'teamBusy',
          message: 'Sandstorm already plays at 6:00 PM on Mar 8, 2027.',
        },
      ],
      ['the season is full', refusal('seasonGamesLimit').data],
    ])('says why Undo restores nothing when %s', async (_label, data) => {
      await open([...DRAFTS, ...KEPT]);
      await deleteDrafts();

      await press(section(), 'Undo');
      o.convex.calls[1].reject(new ConvexError(data));
      await o.flush();

      expect(status()).toBe(`28 draft games deleted. Undo ${data.message}`);
    });

    it('says the draft games changed, and that none were deleted', async () => {
      await open([DRAFT, HELD]);
      await pressBulk();
      await show([DRAFT, HELD, ...KEPT]);
      const message = 'The draft games changed, so none were deleted. Check them and try again.';
      o.convex.calls[0].reject(new ConvexError({ code: 'draftsChanged', message }));
      await o.flush();

      expect(text(alertIn(section()))).toBe(message);
      expect(document.activeElement).toBe(alertIn(section()));
      expect(rows()).toHaveLength(8);
      expect(status()).toBe('');
    });

    it('says when they could not be deleted', async () => {
      await open([DRAFT, HELD]);
      await pressBulk();
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();

      expect(spaced(alertIn(section()))).toBe(
        'The draft games could not be deleted. Check your connection and try again.',
      );
      expect(document.activeElement).toBe(alertIn(section()));
      expect(text(bulkButton())).toBe('Delete draft games (2)');
    });

    it('says when they could not be restored', async () => {
      await open([DRAFT, HELD]);
      await deleteDrafts([DRAFT, HELD], []);
      await press(section(), 'Undo');
      o.convex.calls[1].reject(new Error('Server Error'));
      await o.flush();

      expect(status()).toContain('The draft games could not be restored. Try again.');
    });

    it.each([
      ['no draft', KEPT],
      ['one draft', [DRAFT, ...KEPT]],
    ])('has no button with %s', async (_label, games) => {
      await open(games);
      expect(bulkButton()).toBeUndefined();
    });

    it('deletes and undoes nothing offline, and says so', async () => {
      await open([DRAFT, HELD]);
      setBrowserOnline(false);
      await o.flush();
      expect(bulkButton()!.getAttribute('aria-disabled')).toBe('true');
      await askBulk();
      expect(text(alertIn(section()))).toContain("You're offline. Nothing was sent.");
      expect(text(alertIn(section()))).toContain('The draft games are still on the schedule.');
      expect(document.activeElement).toBe(alertIn(section()));
      expect(calls()).toEqual([]);

      setBrowserOnline(true);
      await o.flush();
      await deleteDrafts([DRAFT, HELD], []);
      setBrowserOnline(false);
      await press(section(), 'Undo');

      expect(status()).toContain("You're offline. Nothing was undone.");
      expect(calls()).toHaveLength(1);
    });

    const chosenIn = (group: string) => [
      ...generator()!.querySelectorAll(`#generate-${group} [aria-checked="true"]`),
    ];
    const startTimes = () =>
      [...generator()!.querySelectorAll<HTMLInputElement>('input[type="time"]')].map(
        ({ value }) => value,
      );

    const openGenerate = async () => {
      section().querySelector<HTMLAnchorElement>('a[data-generate-link]')!.click();
      await o.flush();
    };

    it('opens no form when no game is left, and Generate games then starts from their days, times, and locations', async () => {
      const north = { locationId: 'loc_north', locationName: 'North Beach Sand Courts' };
      const made = [
        game('g_1', 't_shore', 't_sandstorm', { date: '2027-03-02', ...north }),
        game('g_2', 't_driftline', 't_tide', { date: '2027-03-04', startTime: '19:30', ...north }),
      ];
      o = await openSeason(SEASON, {
        games: made,
        league: {
          ...COED,
          locations: [
            { locationId: 'loc_bayside', name: 'Bayside Athletic Complex' },
            { locationId: 'loc_north', name: 'North Beach Sand Courts' },
          ],
        },
      });
      await deleteDrafts(made, []);
      expect(generator()).toBeNull();
      expect(spaced(document.activeElement)).toBe('2 draft games deleted. Undo');
      await openGenerate();

      expect(chosenIn('weekdays').map(text)).toEqual(['Tuesday', 'Thursday']);
      expect(startTimes()).toEqual(['18:00', '19:30']);
      expect(chosenIn('locations').map(({ id }) => id)).toEqual(['generate-location-loc_north']);
      await press(generator()!, 'Make 10 draft games');
      const [name, args] = calls()[1];
      expect(name).toBe(GENERATE);
      expect(args).toMatchObject({
        settings: {
          weekdays: [2, 4],
          startTimes: ['18:00', '19:30'],
          locationIds: ['loc_north'],
          teamIds: TEAMS.map(({ teamId }) => teamId),
        },
      });
    });
  });

  describe('publishing the schedule', () => {
    const later = (gameId: string, startTime: string) =>
      game(gameId, 't_shore', 't_sandstorm', { date: '2027-03-05', startTime });
    const THREE = [DRAFT, later('g_2', '18:00'), later('g_3', '19:00')];

    it('asks with the count and what stays a draft, then publishes', async () => {
      await open([...THREE, HELD]);
      expect(text(publishButton())).toBe('Publish schedule (3)');
      await press(section(), /^Publish schedule/);
      expect(spaced(dialog())).toContain(
        'Publish 3 games? Players and visitors will see them. 1 game stays a draft until Sunburnt is confirmed.',
      );
      await press(dialog()!, 'Publish');
      expect(calls()).toEqual([[PUBLISH, { seasonId: SEASON_ID, expected: 3 }]]);
      o.convex.calls[0].resolve({ published: 3, heldTeamNames: [NOT_CONFIRMED], heldPastCount: 0 });
      await show([...THREE.map((each) => ({ ...each, status: 'published' })), HELD]);
      expect(dialog()).toBeNull();
      expect(status()).toBe('3 games published.');
      expect(text(document.activeElement)).toBe('3 games published.');
    });

    it('says a draft whose date has passed stays a draft', async () => {
      vi.setSystemTime(Date.parse('2027-02-25T18:00:00Z'));
      await open([DRAFT, later('g_2', '18:00')]);
      await press(section(), /^Publish schedule/);
      expect(spaced(dialog())).toContain(
        'Publish 1 game? Players and visitors will see it. 1 game stays a draft because its date has passed. Change its date to publish it.',
      );
    });

    it('names several held teams and several past games', async () => {
      vi.setSystemTime(Date.parse('2027-02-25T18:00:00Z'));
      const waiting = { teamId: 't_wave', name: 'Wave Riders', confirmed: false };
      await open([
        DRAFT,
        { ...DRAFT, gameId: 'g_2', startTime: '19:00' },
        later('g_3', '18:00'),
        HELD,
        { ...HELD, gameId: 'g_4', startTime: '19:00', teamA: waiting },
      ]);
      await press(section(), /^Publish schedule/);
      expect(spaced(dialog())).toContain(
        '2 games stay drafts until Sunburnt and Wave Riders are confirmed. 2 games stay drafts because their dates have passed. Change their dates to publish them.',
      );
    });

    it('publishes nothing when the schedule changed since the question, and leaves only Cancel', async () => {
      await open(THREE);
      await press(section(), /^Publish schedule/);
      await show([...THREE, later('g_4', '20:00')]);
      expect(spaced(dialog())).toContain('Publish 3 games?');
      await press(dialog()!, 'Publish');
      expect(calls()).toEqual([[PUBLISH, { seasonId: SEASON_ID, expected: 3 }]]);
      o.convex.calls[0].reject(refusal('scheduleChanged'));
      await o.flush();
      expect(spaced(dialog())).toContain(
        'The schedule changed since you opened this. Check the games and publish again.',
      );
      expect(buttonIn(dialog()!, 'Publish')).toBeUndefined();
      await press(dialog()!, 'Cancel');
      expect(document.activeElement).toBe(publishButton());
      expect(text(publishButton())).toBe('Publish schedule (4)');
    });

    it.each([
      [
        'every draft waits for a team',
        SEASON,
        "No draft game can be published yet: each has a team that isn't confirmed or a date that has passed.",
      ],
      ['the season is a draft', { ...SEASON, status: 'draft' }, 'Publish the season first.'],
    ])('is disabled, with the reason, while %s', async (_label, view, reason) => {
      await open(view === SEASON ? [HELD] : [DRAFT], view);
      const button = publishButton()!;
      expect(button.getAttribute('aria-disabled')).toBe('true');
      const described = button.getAttribute('aria-describedby')!;
      expect(text(section().querySelector(`#${described}`))).toBe(reason);
      await press(section(), /^Publish schedule/);
      expect(dialog()).toBeNull();
    });

    it('is not shown once every game is published', async () => {
      await open([PUBLISHED]);
      expect(publishButton()).toBeUndefined();
    });

    it('opens no question offline, and publishes nothing when the connection goes while it is open', async () => {
      await open(THREE);
      await press(section(), /^Publish schedule/);
      setBrowserOnline(false);
      await press(dialog()!, 'Publish');
      expect(spaced(dialog())).toContain("You're offline. Nothing was sent.");
      await press(dialog()!, 'Cancel');
      await press(section(), /^Publish schedule/);
      expect(dialog()).toBeNull();
      expect(text(alertIn(section()))).toContain("You're offline. Nothing was sent.");
      expect(calls()).toEqual([]);
    });
  });

  describe('landing', () => {
    const openAt = async (fragment: string, view: object = SEASON) => {
      o = await openSeason(view, { games: 'unanswered', fragment });
      expect(scrolled).not.toHaveBeenCalled();
    };

    it('scrolls to the section and focuses it once the schedule answers', async () => {
      await openAt('schedule');
      await show([DRAFT]);
      expect(scrolled.mock.contexts).toEqual([section()]);
      expect(document.activeElement).toBe(section());
    });

    it('opens the Add a game panel once the schedule answers, and not again', async () => {
      await openAt('add-game');
      expect(form()).toBeNull();
      await show([DRAFT]);
      expect(scrolled.mock.contexts).toContain(section());
      expect(document.activeElement).toBe(field('team-a'));
      await closePanel();
      expect(document.activeElement).toBe(addLink());
      scrolled.mockClear();
      await show([DRAFT, HELD]);
      expect(scrolled).not.toHaveBeenCalled();
      expect(form()).toBeNull();
      expect(TestBed.inject(Router).url).toBe(SEASON_PATH);
    });

    it('lands #add-game on the section when the season has too few teams for the form', async () => {
      await openAt('add-game', { ...SEASON, teams: [], teamCount: 0 });
      await show([]);
      expect(document.activeElement).toBe(section());
    });

    it.each([
      ['fails', () => o.subscription(LIST_GAMES)!.fail(new Error('Server Error'))],
      ['goes offline', () => setBrowserOnline(false)],
    ])('lands when the schedule %s', async (_label, end) => {
      await openAt('schedule');
      end();
      await o.flush();
      expect(document.activeElement).toBe(section());
    });
  });
});
