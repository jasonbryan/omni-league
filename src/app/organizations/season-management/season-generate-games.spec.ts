import { ConvexError } from 'convex/values';
import { LEAGUE_GAME_MESSAGES } from '../../../../convex/lib/leagueGameInput';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { expectStickyFooterWithFocusFix } from '../admin/testing/sticky-footer-check';
import { COED } from '../league/testing/league-harness';
import { nextStartTime } from './season-generate-games-state';
import { EMPTY_SEASON, LIST_GAMES, openLoadingSeason, openSeason } from './testing/season-harness';

const GENERATE = 'leagueGames:generate';
const UNDO_GENERATE = 'leagueGames:undoGenerate';
const SEASON_ID = 'se_summer27';
const MOVED = 'The schedule changed, so no games were made. Check the games below and try again.';

const NAMES = ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Ember', 'Fjord', 'Gull', 'Heron'];

const teamsNamed = (names: readonly string[], unconfirmed: readonly string[] = []) =>
  names.map((name) => ({
    teamId: `t_${name.toLowerCase()}`,
    name,
    confirmed: !unconfirmed.includes(name),
    captainName: 'Remy Castillo',
    rosterCount: 4,
    pendingInviteCount: 0,
    reasons: [],
  }));

const seasonWith = (names: readonly string[], changes: object = {}) => ({
  ...EMPTY_SEASON,
  startDate: '2027-03-01',
  endDate: '2027-05-31',
  registrationDeadline: '2027-02-05',
  teams: teamsNamed(names),
  teamCount: names.length,
  ...changes,
});

const SEASON = seasonWith(NAMES);

const inGame = (name: string) => ({ teamId: `t_${name.toLowerCase()}`, name, confirmed: true });

const game = (gameId: string, teamA: string, teamB: string, changes: object = {}) => ({
  gameId,
  date: '2027-03-01',
  startTime: '18:00',
  teamA: inGame(teamA),
  teamB: inGame(teamB),
  locationId: 'loc_bayside',
  locationName: 'Bayside Athletic Complex',
  status: 'draft',
  result: null,
  reports: [],
  ...changes,
});

const TWO_LOCATIONS = {
  ...COED,
  locations: [
    { locationId: 'loc_bayside', name: 'Bayside Athletic Complex' },
    { locationId: 'loc_north', name: 'North Beach Sand Courts' },
  ],
};

const EIGHT_TEAMS_SUMMARY =
  '28 games on 7 game days, Mar 1, 2027 to Apr 12, 2027. Each team plays 7 games.';

describe('SeasonGenerateGames', () => {
  type Opened = Awaited<ReturnType<typeof openSeason>>;
  let o: Opened;
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2027-02-10T18:00:00Z'));
    // jsdom has no scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn<() => void>();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  async function open(
    games: unknown = [],
    view: unknown = SEASON,
    options: { fragment?: string; league?: object } = {},
  ) {
    o = await openSeason(view, { games, ...options });
  }
  async function openForm(
    games: unknown = [],
    view: unknown = SEASON,
    options: { league?: object } = {},
  ) {
    await open(games, view, options);
    await openPanel();
  }
  async function show(games: unknown) {
    o.subscription(LIST_GAMES)!.emit(games);
    await o.flush();
  }

  const form = () => document.querySelector<HTMLElement>('#generate-form')!;
  const link = () => section().querySelector<HTMLAnchorElement>('a[data-generate-link]')!;
  const openPanel = async () => {
    link().focus();
    link().click();
    await o.flush();
  };
  const closePanel = async () => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await o.flush();
  };
  const section = () => o.page.querySelector<HTMLElement>('section#schedule')!;
  const spaced = (element: Element | null) =>
    element?.innerHTML
      .replace(/<!--.*?-->|<[^>]*>/gs, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const summary = () =>
    [...form().querySelectorAll('[data-slot="generate-summary"] p')].map((line) => text(line));
  const button = (root: ParentNode, label: string | RegExp) =>
    [...root.querySelectorAll<HTMLElement>('button, a')].find((each) =>
      typeof label === 'string' ? spaced(each) === label : label.test(spaced(each)!),
    );
  const press = async (root: ParentNode, label: string | RegExp) => {
    const pressed = button(root, label)!;
    pressed.focus();
    pressed.click();
    await o.flush();
  };
  const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const submit = async () => {
    submitButton().focus();
    submitButton().click();
    await o.flush();
  };
  const input = (id: string) => form().querySelector<HTMLInputElement>(`#generate-${id}`)!;
  const type = async (id: string, value: string) => {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
    await o.flush();
  };
  const leave = async (id: string) => {
    input(id).focus();
    submitButton().focus();
    await o.flush();
  };
  const fieldError = (id: string) => text(form().querySelector(`#generate-${id}-error`)) ?? null;
  const checked = (group: string) =>
    [...form().querySelectorAll(`#generate-${group} [role="checkbox"]`)].map((box) => [
      box.id,
      box.getAttribute('aria-checked'),
    ]);
  const days = () =>
    [...form().querySelectorAll('#generate-weekdays [role="checkbox"]')]
      .filter((box) => box.getAttribute('aria-checked') === 'true')
      .map((box) => text(box));
  const chosenMeetings = () =>
    form().querySelector<HTMLInputElement>('#generate-meetings input:checked')?.value;
  const times = () =>
    [...form().querySelectorAll<HTMLInputElement>('input[type="time"]')].map((time) => time.value);
  const chooseTime = async (value = '18:00') => type('time-0', value);
  const eightTeamSettings = async () => {
    await chooseTime();
    await press(form(), 'Add a time');
    await type('games-at-once', '2');
  };
  const sent = () => o.convex.calls[0].args as { settings: object; expected: object[] };
  const madeOf = (expected: object[]) =>
    expected.map((planned, index) => ({ gameId: `g_${index}`, ...planned }));
  const listedOf = (expected: object[]) =>
    (expected as { teamAId: string; teamBId: string; date: string; startTime: string }[]).map(
      ({ teamAId, teamBId, date, startTime }, index) => {
        const name = (teamId: string) => NAMES.find((each) => inGame(each).teamId === teamId)!;
        return game(`g_${index}`, name(teamAId), name(teamBId), { date, startTime });
      },
    );
  /** Makes the games shown, and answers as the server would. */
  const make = async () => {
    await submit();
    const { expected } = sent();
    await show(listedOf(expected));
    o.convex.calls[0].resolve({ made: madeOf(expected) });
    await o.flush();
    return expected;
  };
  const status = () => spaced(section().querySelector('[data-slot="schedule-status"]'));
  const alert = () => spaced(form().querySelector('[data-slot="alert"]'));

  describe('opening', () => {
    it('opens by itself for no season, and from the empty state with its starting values', async () => {
      await open();
      expect(form()).toBeNull();
      expect(text(section().querySelector('[data-slot="schedule-empty"]'))).toBe(
        'No games yet. Generate a round robin, or add games one at a time. Nobody sees them until you publish the schedule.',
      );
      await openPanel();
      expect(text(form().querySelector('h2'))).toBe('Generate games');
      expect(document.activeElement).toBe(form().querySelector('#generate-weekdays button'));
      expect(days()).toEqual(['Monday']);
      expect(input('games-at-once').value).toBe('1');
      expect(chosenMeetings()).toBe('1');
      expect(times()).toEqual(['']);
      expect(input('first-date').value).toBe('2027-03-01');
      expect(input('last-date').value).toBe('2027-05-31');
      expect(checked('teams').map(([, on]) => on)).toEqual(Array<string>(8).fill('true'));
      expect(summary()).toEqual(['Enter a start time to see the games.']);
      expect(form().querySelector('details')!.open).toBe(false);
      expect(form().querySelector('#generate-locations')).toBeNull();
      expect(button(form(), 'Close')).toBeUndefined();
      expectStickyFooterWithFocusFix(o.harness.routeDebugElement!, form().querySelector('form')!);
    });

    it('opens from the link beside Add a game, with what the games use, and closing returns focus to it', async () => {
      await open([
        game('g1', 'Alpha', 'Bravo', { date: '2027-03-03', startTime: '19:00' }),
        game('g2', 'Cedar', 'Delta', { date: '2027-03-03', startTime: '19:00' }),
      ]);
      expect(form()).toBeNull();
      expect(link().getAttribute('href')).toMatch(/seasons\/summer-2027#generate-games$/);

      await openPanel();

      expect(days()).toEqual(['Wednesday']);
      expect(times()).toEqual(['19:00']);
      expect(input('games-at-once').value).toBe('2');
      expect(document.activeElement).toBe(form().querySelector('#generate-weekdays button'));
      await closePanel();
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(link());
    });

    it('stays open with what was entered when a game arrives from elsewhere, and leaves focus on the header link', async () => {
      await openForm();
      await chooseTime('20:00');
      await show([game('g1', 'Alpha', 'Bravo')]);
      expect(times()).toEqual(['20:00']);
      await closePanel();
      expect(document.activeElement).toBe(link());
    });

    it('stays open while the games are being made', async () => {
      await openForm();
      await eightTeamSettings();
      await submit();
      await closePanel();
      expect(form()).not.toBeNull();
    });

    it.each([
      ['with games', [game('g1', 'Alpha', 'Bravo')]],
      ['with none', []],
    ])('opens its panel from its fragment, %s', async (_label, games) => {
      await open(games, SEASON, { fragment: 'generate-games' });
      expect(document.activeElement).toBe(form().querySelector('#generate-weekdays button'));
    });

    it.each([
      ['has ended', seasonWith(NAMES, { startDate: '2027-01-01', endDate: '2027-02-09' })],
      ['has one team', seasonWith(['Alpha'])],
    ])(
      'has no form and no link, and lands on the schedule, when the season %s',
      async (_, view) => {
        await open([], view, { fragment: 'generate-games' });
        expect(form()).toBeNull();
        expect(button(section(), 'Generate games')).toBeUndefined();
        expect(document.activeElement).toBe(section());
      },
    );

    it('waits for the schedule, and is not shown when it fails or cannot be asked', async () => {
      o = await openSeason(SEASON, { games: 'unanswered' });
      expect(form()).toBeNull();
      setBrowserOnline(false);
      await o.flush();
      expect(form()).toBeNull();
      setBrowserOnline(true);
      o.subscription(LIST_GAMES)!.fail(new Error('Server Error'));
      await o.flush();
      expect(form()).toBeNull();
      expect(button(section(), 'Generate games')).toBeUndefined();
    });

    it('is not shown while the page loads', async () => {
      const loading = await openLoadingSeason();
      expect(loading.page.querySelector('a[data-generate-link]')).toBeNull();
    });

    it('starts today in a season that has started', async () => {
      vi.setSystemTime(Date.parse('2027-03-10T18:00:00Z'));
      await openForm();
      expect(input('first-date').value).toBe('2027-03-10');
    });
  });

  describe('the preview', () => {
    it('shows the games before anything is saved, the first day first and all on request', async () => {
      await openForm();
      await eightTeamSettings();

      expect(summary()).toEqual([EIGHT_TEAMS_SUMMARY]);
      expect(times()).toEqual(['18:00', '19:00']);
      expect(spaced(submitButton())).toBe('Make 28 draft games');
      expect(o.convex.calls).toEqual([]);
      const listed = () => form().querySelectorAll('[data-slot="generate-day"]');
      expect(listed()).toHaveLength(1);
      expect(text(listed()[0].querySelector('h3'))).toBe('Mon, Mar 1, 2027');
      expect(listed()[0].querySelectorAll('li')).toHaveLength(4);
      expect(spaced(listed()[0].querySelector('li'))).toMatch(
        /^6:00 PM \w+ v \w+ Bayside Athletic Complex$/,
      );

      const all = button(form(), 'Show all 28 games')!;
      expect(all.getAttribute('aria-expanded')).toBe('false');
      await press(form(), 'Show all 28 games');
      expect(listed()).toHaveLength(7);
      expect(form().querySelectorAll('[data-slot="generate-games-list"] li')).toHaveLength(28);
      expect(all.getAttribute('aria-expanded')).toBe('true');
      expect(spaced(all)).toBe('Show fewer games');
      expect(form().querySelector('#generate-games-list')!.closest('[role="status"]')).toBeNull();
    });

    it('names the teams with no game that day in the full list', async () => {
      await openForm([], seasonWith(NAMES.slice(0, 5)));
      await chooseTime();
      await press(form(), 'Add a time');
      expect(form().textContent).not.toContain('Bye:');
      await press(form(), 'Show all 10 games');
      const byes = [...form().querySelectorAll('[data-slot="generate-day"]')].map((day) =>
        spaced(day.querySelector(':scope > p')),
      );
      expect(new Set(byes)).toEqual(new Set(NAMES.slice(0, 5).map((name) => `Bye: ${name}`)));
    });

    it('leaves out the games per team once there are games, and says when teams must play twice', async () => {
      await openForm([game('g1', 'Alpha', 'Bravo')], seasonWith(NAMES.slice(0, 4)));
      await press(form(), 'Add a time');
      await type('last-date', '2027-03-15');
      expect(summary()[0]).toBe('5 games on 3 game days, Mar 1, 2027 to Mar 15, 2027.');

      await type('last-date', '2027-03-08');
      await type('games-at-once', '2');
      expect(summary()).toContain('To fit, some teams play 2 games on a day.');
    });

    it('says how many games fit, with a button that is disabled and says why', async () => {
      await openForm();
      await chooseTime();
      expect(summary()).toEqual([
        '14 of 28 games fit on 14 game days. Add a game day or a start time, raise games at the same time, or choose a later last game date.',
      ]);
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
      expect(submitButton().getAttribute('aria-describedby')).toBe('generate-summary');
      await submit();
      expect(o.convex.calls).toEqual([]);
    });

    it('says the season has no room for so many games', async () => {
      const many = Array.from({ length: 27 }, (_, index) => `Team ${index + 10}`);
      await openForm([], seasonWith(many));
      await chooseTime();
      expect(summary()).toEqual([
        'That makes 351 games, and this season has room for 300. Choose fewer teams, or fewer times for each pair to play.',
      ]);
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    });

    it('says every pair has its games, with a button that is disabled', async () => {
      await openForm([game('g1', 'Alpha', 'Bravo')], seasonWith(['Alpha', 'Bravo']));
      expect(summary()).toEqual(['Every pair of these teams already has its games.']);
      expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    });

    it('says which team’s games stay drafts, and that registration is still open', async () => {
      await openForm(
        [],
        seasonWith(['Alpha', 'Sunburnt'], {
          registrationDeadline: '2027-02-20',
          teams: teamsNamed(['Alpha', 'Sunburnt'], ['Sunburnt']),
        }),
      );
      await chooseTime();
      expect(summary()).toEqual([
        '1 game on 1 game day, Mar 1, 2027. Each team plays 1 game.',
        "Sunburnt isn't confirmed yet. Its games stay drafts until it is.",
        'Registration is open until Feb 20, 2027. If a team joins later, generate again to add its games.',
      ]);
      expect(button(form(), /^Show all/)!.textContent.trim()).toBe('Show all games');
      const badge = form().querySelector('#generate-teams [data-slot="badge"]');
      expect(text(badge)).toBe('Not confirmed');
    });

    it('keeps the teams left out, and includes a team that joins while it is open', async () => {
      await openForm([], seasonWith(NAMES.slice(0, 4)));
      await chooseTime();
      form().querySelector<HTMLButtonElement>('#generate-team-t_alpha')!.click();
      await o.flush();
      expect(summary()[0]).toContain('3 games on');

      o.subscription('seasons:getOrganizerView')!.emit(seasonWith(NAMES.slice(0, 5)));
      await o.flush();

      expect(summary()[0]).toContain('6 games on');
    });

    it('offers the locations when the league has more than one', async () => {
      await openForm([], SEASON, { league: TWO_LOCATIONS });
      await eightTeamSettings();
      expect(checked('locations').map(([, on]) => on)).toEqual(['true', 'true']);
      expect(summary()[0]).toContain('28 games on 7 game days');
    });
  });

  describe('fields', () => {
    it('shows a bad value under its field once left, and the preview asks for it', async () => {
      await openForm();
      await chooseTime();
      await type('games-at-once', '40');
      expect(fieldError('games-at-once')).toBeNull();
      expect(summary()).toEqual(['Enter the games at the same time to see the games.']);
      await leave('games-at-once');
      expect(fieldError('games-at-once')).toBe('Enter a whole number from 1 to 20.');
      expect(spaced(submitButton())).toBe('Make draft games');
    });

    it('refuses a time already in the list', async () => {
      await openForm();
      await chooseTime();
      await press(form(), 'Add a time');
      await type('time-1', '18:00');
      await leave('time-1');
      expect(fieldError('time-1')).toBe('This time is already in the list.');
      expect(fieldError('time-0')).toBeNull();
      await press(form(), /^Remove start time 2$/);
      expect(times()).toEqual(['18:00']);
      expect(fieldError('time-0')).toBeNull();
    });

    it('focuses the first invalid field on submit, opening the disclosure when it is inside', async () => {
      await openForm();
      await submit();
      expect(fieldError('time-0')).toBe('Enter the start time.');
      expect(document.activeElement).toBe(input('time-0'));

      await chooseTime();
      await type('last-date', '2027-02-28');
      expect(form().querySelector('details')!.open).toBe(false);
      await submit();
      expect(form().querySelector('details')!.open).toBe(true);
      expect(fieldError('last-date')).toBe(
        'Choose a date on or after the first game date, Mar 1, 2027.',
      );
      expect(document.activeElement).toBe(input('last-date'));
      expect(o.convex.calls).toEqual([]);
    });

    it('focuses the time that is wrong, which keeps the look and size of an input', async () => {
      await openForm();
      await chooseTime();
      await press(form(), 'Add a time');
      await type('time-1', '');
      await submit();
      expect(document.activeElement).toBe(input('time-1'));
      expect(input('time-1').dataset['slot']).toBe('input');
    });

    it('asks for a game day and for two teams', async () => {
      await openForm([], seasonWith(['Alpha', 'Bravo']));
      await chooseTime();
      await press(form(), 'Monday');
      await submit();
      expect(fieldError('weekdays')).toBe('Choose at least one game day.');
      expect(summary()).toEqual(['Choose a game day to see the games.']);

      await press(form(), 'Monday');
      form().querySelector<HTMLButtonElement>('#generate-team-t_alpha')!.click();
      await submit();
      expect(fieldError('teams')).toBe('Choose at least two teams.');
      expect(summary()).toEqual(['Choose at least two teams to see the games.']);
    });

    it.each([
      [['18:00'], '19:00'],
      [['18:00', '18:45'], '19:30'],
      [['23:30'], ''],
      [[''], ''],
      [['09:00', '00:15'], ''],
    ])('fills the time after %o with "%s"', (startTimes, next) => {
      expect(nextStartTime(startTimes)).toBe(next);
    });
  });

  describe('making and undoing', () => {
    it('sends the games shown, closes, and says what was made with Undo', async () => {
      await openForm();
      await eightTeamSettings();

      await submit();

      expect(o.convex.calls.map(({ name }) => name)).toEqual([GENERATE]);
      expect(sent()).toMatchObject({
        seasonId: SEASON_ID,
        settings: {
          weekdays: [1],
          startTimes: ['18:00', '19:00'],
          gamesAtOnce: 2,
          locationIds: ['loc_bayside'],
          meetings: 1,
          firstDate: '2027-03-01',
          lastDate: '2027-05-31',
        },
      });
      expect(sent().expected).toHaveLength(28);
      expect(spaced(submitButton())).toBe('Making games…');
      await show(listedOf(sent().expected));
      expect(summary()).toEqual([EIGHT_TEAMS_SUMMARY]);
      o.convex.calls[0].resolve({ made: madeOf(sent().expected) });
      await o.flush();

      expect(form()).toBeNull();
      expect(status()).toBe('28 draft games made. Check them, then publish the schedule. Undo');
      expect(document.activeElement).toBe(
        section().querySelector('[data-slot="schedule-status"] [tabindex="-1"]'),
      );
    });

    it('sends one request for a double press', async () => {
      await openForm();
      await eightTeamSettings();
      await submit();
      await submit();
      expect(o.convex.calls).toHaveLength(1);
    });

    it('removes the games on Undo, opening no form, and Generate games then has the settings it had', async () => {
      await openForm();
      await eightTeamSettings();
      const expected = await make();

      await press(section(), 'Undo');
      expect(o.convex.calls[1]).toMatchObject({
        name: UNDO_GENERATE,
        args: { seasonId: SEASON_ID, made: madeOf(expected) },
      });
      await show([]);
      o.convex.calls[1].resolve({
        removedIds: expected.map((_, index) => `g_${index}`),
        keptCount: 0,
      });
      await o.flush();

      expect(status()).toBe('28 draft games removed.');
      expect(form()).toBeNull();
      await openPanel();
      expect(times()).toEqual(['18:00', '19:00']);
      expect(input('games-at-once').value).toBe('2');
      expect(summary()).toEqual([EIGHT_TEAMS_SUMMARY]);
      await closePanel();
      await openPanel();
      expect(times()).toEqual(['18:00', '19:00']);
    });

    it('starts afresh after closing once the season has games again', async () => {
      await openForm();
      await eightTeamSettings();
      await make();
      await press(section(), 'Undo');
      await show([game('g1', 'Alpha', 'Bravo', { date: '2027-03-03', startTime: '20:30' })]);
      o.convex.calls[1].resolve({ removedIds: [], keptCount: 0 });
      await o.flush();

      await openPanel();
      expect(times()).toEqual(['18:00', '19:00']);
      await closePanel();
      await openPanel();
      expect(times()).toEqual(['20:30']);
    });

    it('says how many games changed since and stay', async () => {
      await openForm();
      await eightTeamSettings();
      const expected = await make();
      await press(section(), 'Undo');
      o.convex.calls[1].resolve({
        removedIds: expected.slice(2).map((_, index) => `g_${index + 2}`),
        keptCount: 2,
      });
      await o.flush();
      expect(status()).toBe('26 draft games removed. 2 games changed since, so they stay.');
    });

    it('keeps the settings, with a new preview, when the schedule changed', async () => {
      await openForm();
      await eightTeamSettings();
      await submit();
      await show([game('g1', 'Alpha', 'Bravo')]);
      o.convex.calls[0].reject(
        new ConvexError({ code: 'scheduleMoved', message: LEAGUE_GAME_MESSAGES.scheduleMoved }),
      );
      await o.flush();

      expect(alert()).toBe(MOVED);
      expect(document.activeElement).toBe(form().querySelector('[data-slot="alert"]'));
      expect(times()).toEqual(['18:00', '19:00']);
      expect(summary()[0]).toContain('27 games on');
    });

    it('shows a refusal about a field under it', async () => {
      await openForm();
      await eightTeamSettings();
      await submit();
      o.convex.calls[0].reject(
        new ConvexError({
          code: 'invalidSettings',
          field: 'firstDate',
          message: LEAGUE_GAME_MESSAGES.dateInPast,
        }),
      );
      await o.flush();
      expect(fieldError('first-date')).toBe('Choose today or a later date.');
      expect(document.activeElement).toBe(input('first-date'));
    });

    it('says the games could not be made, and keeps the settings', async () => {
      await openForm();
      await eightTeamSettings();
      await submit();
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(alert()).toBe('The games could not be made. Check your connection and try again.');
      expect(times()).toEqual(['18:00', '19:00']);
    });

    it('previews offline, and sends nothing for Make or Undo', async () => {
      await openForm();
      setBrowserOnline(false);
      await eightTeamSettings();
      expect(summary()).toEqual([EIGHT_TEAMS_SUMMARY]);
      await submit();
      expect(o.convex.calls).toEqual([]);
      expect(alert()).toContain("You're offline. Nothing was sent.");
      expect(times()).toEqual(['18:00', '19:00']);

      setBrowserOnline(true);
      await o.flush();
      await make();
      setBrowserOnline(false);
      await press(section(), 'Undo');
      expect(o.convex.calls).toHaveLength(1);
      expect(status()).toContain("You're offline. Nothing was undone.");
    });

    it('says the games could not be removed when Undo fails', async () => {
      await openForm();
      await eightTeamSettings();
      await make();
      await press(section(), 'Undo');
      o.convex.calls[1].reject(new Error('Server Error'));
      await o.flush();
      expect(status()).toContain('The games could not be removed. Try again.');
    });
  });
});
