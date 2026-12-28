import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import { TEAM_MESSAGES } from '../../../convex/lib/teamInput';
import { ConvexOfflineError } from '../core/data/convex';
import { openAdmin, text } from '../organizations/admin/testing/admin-harness';
import { TeamPage } from './team-page';

const GET = 'teams:getForMember';
const LIST_PENDING = 'teamInvites:listPending';
const REMOVE = 'rosterEntries:remove';
const URL = '/app/teams/team_sharks';
const ROUTES = [{ path: 'app/teams/:teamId', component: TeamPage }];

const ROW = { minor: null, viewerCanRename: false };
const ROSTER = [
  {
    ...ROW,
    rosterEntryId: 're_1',
    name: 'Tasha Greene',
    isCaptain: true,
    isViewer: true,
    viewerCanRemove: false,
  },
  {
    ...ROW,
    rosterEntryId: 're_2',
    name: 'Marcus Bell',
    isCaptain: false,
    isViewer: false,
    viewerCanRemove: true,
  },
  {
    ...ROW,
    rosterEntryId: 're_3',
    name: 'Elena Ruiz',
    isCaptain: false,
    isViewer: false,
    viewerCanRemove: true,
  },
];
const SHARKS = {
  name: 'Sand Sharks',
  organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
  league: { name: 'Sunday Reverse Coed 4s', slug: 'sunday-reverse-coed-4s' },
  season: { name: 'Summer 2027', slug: 'summer-2027' },
  minimumRosterSize: 4,
  rosterCount: 3,
  roster: ROSTER,
  viewerIsCaptain: true,
  viewerCanManage: true,
  viewerOnTeam: true,
  viewerTeamName: 'Sand Sharks',
};

describe('TeamPage: removing a player', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  afterEach(() => vi.restoreAllMocks());

  async function open(team: object = SHARKS) {
    o = await openAdmin(ROUTES, URL);
    o.acceptToken();
    await o.flush();
    o.subscription(GET)!.emit(team);
    await o.flush();
    o.subscription(LIST_PENDING)?.emit({ rows: [], total: 0 });
    await o.flush();
  }

  const main = () => o.harness.routeNativeElement!.querySelector('main')!;
  const rows = () => [
    ...main().querySelectorAll<HTMLElement>('section[aria-labelledby="roster-heading"] li'),
  ];
  const removeButton = (n: number) =>
    rows()[n].querySelector<HTMLButtonElement>('button[data-roster-entry-id]');
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const dialogButton = (label: string) =>
    [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      text(b)?.startsWith(label),
    )!;
  const status = () =>
    main().querySelector<HTMLElement>('section[aria-labelledby="roster-heading"] [role="status"]');
  const calls = () => o.convex.calls.map((c) => [c.name, c.args]);

  async function openDialog(n = 1) {
    await open();
    removeButton(n)!.click();
    await o.flush();
  }

  async function confirm() {
    dialogButton('Remove player').click();
    await o.flush();
  }

  it('gives each row but the captain’s a Remove named for the player and the team', async () => {
    await open();
    expect(removeButton(0)).toBeNull();
    expect([1, 2].map((n) => [text(removeButton(n)), removeButton(n)!.ariaHasPopup])).toEqual([
      ['Remove Marcus Bell from Sand Sharks', 'dialog'],
      ['Remove Elena Ruiz from Sand Sharks', 'dialog'],
    ]);
  });

  it('a member who cannot manage the team gets no Remove', async () => {
    await open({
      ...SHARKS,
      viewerIsCaptain: false,
      viewerCanManage: false,
      roster: ROSTER.map((player) => ({ ...player, viewerCanRemove: false })),
    });
    expect(main().querySelectorAll('button[data-roster-entry-id]')).toHaveLength(0);
  });

  it('opens an alert dialog titled for the player and team, with focus on Cancel', async () => {
    await openDialog();
    const box = dialog()!;
    expect(box.getAttribute('aria-modal')).toBe('true');
    expect(text(box.querySelector('h2'))).toBe('Remove Marcus Bell from Sand Sharks?');
    expect(box.getAttribute('aria-labelledby')).toBe(box.querySelector('h2')!.id);
    expect(text(box.querySelector('[data-slot="alert-dialog-description"]'))).toBe(
      'They’ll lose access to the team page. You can invite them again later.',
    );
    expect(document.activeElement).toBe(dialogButton('Cancel'));
    expect(calls()).toEqual([]);
  });

  describe('the paid place of the player', () => {
    const PRICED = { startDate: '2027-03-01', hasPrice: true };
    const LEAVES = 'They’ll lose access to the team page. You can invite them again later.';
    const PASSES_ON =
      'Their place is paid for, and the season hasn’t started (it starts Mar 1, 2027), so it passes to the next player who needs one.';
    const STAYS =
      'Their place is paid for, but the season has started, so it doesn’t pass to another player.';
    const says = async (at: string, more: object = {}) => {
      await open({ ...SHARKS, season: { ...SHARKS.season, ...PRICED }, ...more });
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at));
      removeButton(1)!.click();
      await o.flush();
      const lines = dialog()!.querySelectorAll('[data-slot="alert-dialog-description"] p');
      return [...lines].map(text);
    };

    it('passes on until the season’s start date has begun in every time zone', async () => {
      expect(await says('2027-03-01T11:59:59Z')).toEqual([LEAVES, PASSES_ON]);
    });

    it('stays with the player from then on', async () => {
      expect(await says('2027-03-01T12:00:00Z')).toEqual([LEAVES, STAYS]);
    });

    describe('in a season with a published game', () => {
      const withGameOn = (earliestPublishedGameDate: string) => ({
        season: { ...SHARKS.season, ...PRICED, earliestPublishedGameDate },
      });
      const BEFORE_FIRST_GAME =
        'Their place is paid for, and it’s before Feb 20, 2027, the first date a game was scheduled for, so it passes to the next player who needs one.';
      const FROM_FIRST_GAME =
        'Their place is paid for, but a game was scheduled for Feb 20, 2027, so it doesn’t pass to another player.';

      // The answer keeps Feb 20 after the game moves later, so these hold for a moved game too.
      it.each(['2027-02-15T12:00:00Z', '2027-02-19T12:00:00Z', '2027-02-20T11:59:59Z'])(
        'passes on before the first date a game was scheduled for: %s',
        async (at) => {
          expect(await says(at, withGameOn('2027-02-20'))).toEqual([LEAVES, BEFORE_FIRST_GAME]);
        },
      );

      it.each(['2027-02-20T12:00:00Z', '2027-02-21T12:00:00Z', '2027-03-02T12:00:00Z'])(
        'stays with the player from that date, also once the season has started: %s',
        async (at) => {
          expect(await says(at, withGameOn('2027-02-20'))).toEqual([LEAVES, FROM_FIRST_GAME]);
        },
      );

      it.each(['2027-03-01', '2027-03-03'])(
        'follows the start date when the first game is on %s',
        async (date) => {
          expect(await says('2027-03-01T11:59:59Z', withGameOn(date))).toEqual([LEAVES, PASSES_ON]);
        },
      );

      it.each(['2027-03-01', '2027-03-03'])(
        'says the season has started from its start date when the first game is on %s',
        async (date) => {
          expect(await says('2027-03-01T12:00:00Z', withGameOn(date))).toEqual([LEAVES, STAYS]);
        },
      );
    });

    describe('on a tournament team', () => {
      const team = (more: object = {}) => ({
        league: undefined,
        season: undefined,
        tournament: {
          name: 'Open',
          slug: 'open',
          startDate: '2027-01-09',
          hasPrice: true,
          ...more,
        },
      });
      const STARTED =
        'Their place is paid for, but the tournament has started, so it doesn’t pass to another player.';

      it('passes on until the tournament starts', async () => {
        expect(await says('2027-01-09T11:59:59Z', team())).toEqual([
          LEAVES,
          'Their place is paid for, and the tournament hasn’t started (it starts Jan 9, 2027), so it passes to the next player who needs one.',
        ]);
      });

      it('stays with the player once the games are made', async () => {
        expect(await says('2027-01-01T00:00:00Z', team({ gamesCreated: true }))).toEqual([
          LEAVES,
          'Their place is paid for, but the tournament’s games are made, so it doesn’t pass to another player.',
        ]);
      });

      it('stays with the player once a start date has come, though it has moved later', async () => {
        expect(await says('2027-01-01T00:00:00Z', team({ startMoved: true }))).toEqual([
          LEAVES,
          'Their place is paid for, but the tournament’s first start date has come, so it doesn’t pass to another player.',
        ]);
      });

      it.each([{}, { gamesCreated: true }, { startMoved: true }])(
        'stays with the player once the tournament has started, games made or not',
        async (more) => {
          expect(await says('2027-01-09T12:00:00Z', team(more))).toEqual([LEAVES, STARTED]);
        },
      );

      it('is not mentioned in a free tournament', async () => {
        expect(await says('2027-01-01T00:00:00Z', team({ hasPrice: undefined }))).toEqual([LEAVES]);
      });
    });

    describe('a placed free agent', () => {
      const BACK_TO_WAITING =
        'They’ll lose access to the team page and be a free agent again. An organizer can place them on a team.';
      const placed = (takesPayment: boolean) => ({
        roster: ROSTER.map((player, index) =>
          index === 1 ? { ...player, placement: { takesPayment } } : player,
        ),
      });

      it.each(['2027-03-01T11:59:59Z', '2027-03-01T12:00:00Z'])(
        'takes along what they paid, before and after the start: %s',
        async (at) => {
          expect(await says(at, placed(true))).toEqual([
            BACK_TO_WAITING,
            'What they paid goes with them, so their place doesn’t pass to another player.',
          ]);
        },
      );

      it('leaves behind a place the team paid for', async () => {
        expect(await says('2027-03-01T11:59:59Z', placed(false))).toEqual([
          BACK_TO_WAITING,
          PASSES_ON,
        ]);
      });

      it('is said to wait again once removed', async () => {
        await says('2027-03-01T11:59:59Z', placed(true));
        await confirm();
        o.convex.calls.at(-1)!.resolve(null);
        await o.flush();
        expect(text(status())).toContain(
          'They’re a free agent again, and an organizer can place them.',
        );
      });
    });

    it.each([
      ['a player who is not active', { inactiveEntryIds: ['re_2'] }],
      ['a free season', { season: { ...SHARKS.season, startDate: PRICED.startDate } }],
      [
        'a tournament team whose answer has no dates',
        { season: SHARKS.season, tournament: { name: 'Open', slug: 'open' } },
      ],
    ])('is not mentioned for %s', async (_, more) => {
      expect(await says('2027-02-01T00:00:00Z', more)).toEqual([LEAVES]);
    });
  });

  it('removes: "Removing…" while it runs, then a status above the roster with focus on it', async () => {
    await openDialog();
    await confirm();
    expect(calls()).toEqual([[REMOVE, { rosterEntryId: 're_2' }]]);
    const busy = dialogButton('Removing');
    expect(text(busy)).toBe('Removing…');
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(dialogButton('Cancel').getAttribute('aria-disabled')).toBe('true');
    o.convex.calls[0].resolve(null);
    await o.flush();
    expect(dialog()).toBeNull();
    expect(text(status())).toBe(
      'Marcus Bell was removed from Sand Sharks. They can no longer open this page. You can invite them again.',
    );
    expect(document.activeElement).toBe(status());
  });

  it('removing the only removable player still shows the status, because the roster update arrives before the dialog closes', async () => {
    const [captain, marcus] = ROSTER;
    const pair = { ...SHARKS, rosterCount: 2, roster: [captain, marcus] };
    await open(pair);
    removeButton(1)!.click();
    await o.flush();
    await confirm();
    o.subscription(GET)!.emit({ ...pair, rosterCount: 1, roster: [captain] });
    await o.flush();
    o.convex.calls[0].resolve(null);
    await o.flush();
    expect(rows()).toHaveLength(1);
    expect(text(status())).toBe(
      'Marcus Bell was removed from Sand Sharks. They can no longer open this page. You can invite them again.',
    );
    expect(document.activeElement).toBe(status());
  });

  it('an organizer of a tournament team removing its last removable player still sees the status and its focus', async () => {
    const [captain, marcus] = ROSTER;
    const crabs = {
      ...SHARKS,
      league: undefined,
      season: undefined,
      tournament: { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
      rosterCount: 2,
      roster: [{ ...captain, isViewer: false }, marcus],
      viewerIsCaptain: false,
      viewerOnTeam: false,
      viewerTeamName: null,
    };
    await open(crabs);
    removeButton(1)!.click();
    await o.flush();
    await confirm();
    o.subscription(GET)!.emit({ ...crabs, rosterCount: 1, roster: [crabs.roster[0]] });
    await o.flush();
    o.convex.calls[0].resolve(null);
    await o.flush();
    expect(rows()).toHaveLength(1);
    expect(text(status())).toContain('Marcus Bell was removed from Sand Sharks.');
    expect(document.activeElement).toBe(status());
  });

  it('Cancel closes it, sends nothing, and returns focus to that row’s Remove', async () => {
    await openDialog(2);
    dialogButton('Cancel').click();
    await o.flush();
    expect(dialog()).toBeNull();
    expect(calls()).toEqual([]);
    expect(document.activeElement).toBe(removeButton(2));
  });

  it('Escape closes it the same way', async () => {
    await openDialog(2);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await o.flush();
    expect(dialog()).toBeNull();
    expect(calls()).toEqual([]);
    expect(document.activeElement).toBe(removeButton(2));
  });

  it.each([
    [
      new ConvexError({ code: 'captainRequired', message: TEAM_MESSAGES.captainRequired }),
      'A team needs its captain.',
    ],
    [
      new ConvexError({ code: 'notRostered', message: TEAM_MESSAGES.notRostered }),
      'They’re no longer on the team.',
    ],
    [new Error('Server Error: secret'), 'Check your connection and try again.'],
  ])(
    'a refusal or failure shows its alert in the dialog, with focus on it, and no status',
    async (error, line) => {
      await openDialog();
      await confirm();
      o.convex.calls[0].reject(error);
      await o.flush();
      const alert = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
      expect(text(alert)).toBe(`Marcus Bell could not be removed. ${line}`);
      expect(document.activeElement).toBe(alert);
      expect(text(dialog())).not.toContain('secret');
      expect(dialogButton('Remove player').getAttribute('aria-disabled')).toBeNull();
      expect(status()).toBeNull();
    },
  );

  it('offline: a press shows the offline alert and sends nothing', async () => {
    await openDialog();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    TestBed.tick();
    await o.harness.fixture.whenStable();
    const button = dialogButton('Remove player');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    await o.flush();
    const alert = dialog()!.querySelector<HTMLElement>('[role="alert"]')!;
    expect(text(alert)).toBe(
      "You're offline. Nothing was sent. Marcus Bell is still on the team. Try again when you’re connected.",
    );
    expect(document.activeElement).toBe(alert);
    expect(calls()).toEqual([]);
  });

  it('a refusal from the adapter at call time shows the offline alert', async () => {
    await openDialog();
    await confirm();
    o.convex.calls[0].reject(new ConvexOfflineError());
    await o.flush();
    expect(text(dialog()!.querySelector('[role="alert"]'))).toContain(
      'Marcus Bell is still on the team.',
    );
  });
});
