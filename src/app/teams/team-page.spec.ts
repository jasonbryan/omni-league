import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MAX_TEAM_NAME_LENGTH } from '../../../convex/lib/teamInput';
import { appRouteTitle } from '../shell/testing/app-route-title';
import { expectBar } from '../shell/testing/bar-title';
import { forbiddenError, openAdmin, text } from '../organizations/admin/testing/admin-harness';
import { expectBareCard, expectBareCards, MESSAGE_CARD_LAYOUT } from '../ui/testing/card';
import { allRadiusClasses } from '../ui/testing/radius-classes';
import { expectSkeletonBoxes } from '../ui/testing/skeleton-boxes';
import {
  expectNoNotSavedView,
  expectNotSavedView,
  setBrowserOnline,
  SIGNED_IN_BODY,
} from '../offline/testing/not-saved';
import { TeamPage } from './team-page';
import { routerLinkState } from '../ui/testing/router-link-state';
import { NO_TEAM_GAMES, TEAM_GAMES } from './testing/team-games';

@Component({ template: '<a id="go" href="/app/teams/team_sharks">go</a>' })
class Start {}

const GET = 'teams:getForMember';
const URL = '/app/teams/team_sharks';
const ROUTES = [
  { path: 'app/teams/:teamId', title: appRouteTitle('teams/:teamId'), component: TeamPage },
  { path: 'start', component: Start },
];
const SHARKS = {
  name: 'Sand Sharks',
  organization: { name: 'Gulf Coast Sport & Social', slug: 'gulf-coast-sport-social' },
  league: { name: 'Sunday Reverse Coed 4s', slug: 'sunday-reverse-coed-4s' },
  season: { name: 'Summer 2027', slug: 'summer-2027' },
  minimumRosterSize: 4,
  rosterCount: 1,
  roster: [{ rosterEntryId: 're_1', name: 'Tasha Greene', isCaptain: true, isViewer: true }],
  viewerIsCaptain: true,
  viewerCanManage: true,
  viewerTeamName: 'Sand Sharks',
};

describe('TeamPage', () => {
  type Opened = Awaited<ReturnType<typeof openAdmin>>;
  let o: Opened;

  async function open(url = URL) {
    o = await openAdmin(ROUTES, url);
    o.convex.answerEvery(TEAM_GAMES, NO_TEAM_GAMES);
    o.acceptToken();
    await o.flush();
  }

  async function answer(value: unknown) {
    o.subscription(GET)!.emit(value);
    await o.flush();
  }

  const main = () => o.harness.routeNativeElement!.querySelector('main')!;
  const rosterRows = () =>
    [...main().querySelectorAll('section[aria-labelledby="roster-heading"] ul > li')].map((li) =>
      [
        text(li.querySelector('[aria-hidden="true"]')),
        text(li.querySelector('h3')),
        text(li.querySelector('[data-slot="badge"]')),
      ].filter(Boolean),
    );

  it('asks teams.getForMember with the id from the path once the token is accepted, behind a skeleton', async () => {
    await open();
    expect(o.subscription(GET)?.args).toEqual({ teamId: 'team_sharks' });
    expect(text(main().querySelector('[role="status"]'))).toBe('Loading the team.');
  });

  it('while loading, every placeholder is drawn through the skeleton, each with its own radius', async () => {
    await open();
    expectSkeletonBoxes(main(), { 'rounded-full': 3, 'rounded-md': 11 });
  });

  it('while loading, each roster avatar placeholder is rounded-full and its text bars are rounded-md', async () => {
    await open();
    const rows = main().querySelectorAll('[aria-hidden="true"] .divide-y > div');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(allRadiusClasses(row.querySelectorAll('[class*="animate-pulse"]'))).toEqual([
        ['rounded-full'],
        ['rounded-md'],
        ['rounded-md'],
      ]);
    }
  });

  it('draws the loading placeholder as a bare helm card, as the roster it stands for', async () => {
    await open();
    expectBareCards(main(), ['overflow-hidden lg:col-span-2']);
  });

  it('draws the roster as a bare helm card', async () => {
    await open();
    await answer(SHARKS);
    expectBareCard(
      main().querySelector('section[aria-labelledby="roster-heading"]'),
      'overflow-hidden',
    );
  });

  it('draws the no-access message in a bare helm card, with the panel overflow', async () => {
    await open();
    o.subscription(GET)!.fail(forbiddenError());
    await o.flush();
    expectBareCards(main(), [`${MESSAGE_CARD_LAYOUT} overflow-hidden`]);
  });

  it('sets no navigation state on its season link, so the season page shows the bars', async () => {
    await open();
    await answer(SHARKS);

    expect(routerLinkState(o.harness.fixture, main().querySelector('h1 + p a'))).toBeUndefined();
  });

  it('shows the team, its links, the captain line, and the roster against the minimum', async () => {
    await open();
    await answer(SHARKS);
    expect(text(main().querySelector('h1'))).toBe('Sand Sharks');
    const links = [...main().querySelectorAll('h1 + p a')].map((a) => [
      text(a),
      a.getAttribute('href'),
    ]);
    expect(links).toEqual([
      [
        'Summer 2027',
        '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027',
      ],
      [
        'Sunday Reverse Coed 4s',
        '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s',
      ],
      ['Gulf Coast Sport & Social', '/organizations/gulf-coast-sport-social'],
    ]);
    expect(main().textContent).toContain('You’re the captain.');
    expect(text(main().querySelector('[data-testid="roster-count"]'))).toBe('1 of 4 players');
    expect(text(main().querySelector('[data-testid="roster-note"]'))).toBe(
      '3 more needed to reach the minimum of 4 players.',
    );
    expect(rosterRows()).toEqual([['TG', 'Tasha Greene (you)', 'Captain']]);
    expect(document.title).toBe('Sand Sharks | Omni League');
    expect(main().querySelector('app-admin-alert[kind="success"]')).toBeNull();
  });

  describe('of an archived league or tournament', () => {
    const contextLinks = () => [...main().querySelectorAll('h1 + p a')].map((a) => text(a));

    it('keeps the roster and the games, with the league as plain text and nothing to invite or add', async () => {
      await open();
      await answer({ ...SHARKS, viewerOnTeam: true, archived: true });
      expect(text(main().querySelector('h1 + p'))).toBe(
        'Summer 2027 · Sunday Reverse Coed 4s · Gulf Coast Sport & Social',
      );
      expect(contextLinks()).toEqual(['Gulf Coast Sport & Social']);
      expect(text(main().querySelector('[data-testid="archived-note"]'))).toBe(
        'The league is archived, so its page isn’t public and nobody can join the team.',
      );
      expect(main().textContent).not.toContain('You’re the captain.');
      expect(rosterRows()).toEqual([['TG', 'Tasha Greene (you)', 'Captain']]);
      expect(main().querySelector('app-team-games-panel')).not.toBeNull();
      expect(main().querySelectorAll('button')).toHaveLength(0);
      expect(o.subscription('teamInvites:listPending')).toBeUndefined();
      expect(main().querySelector('app-team-pending-invites')).toBeNull();
    });

    it('opens no invite form from the invite link', async () => {
      await open(`${URL}#invite`);
      await answer({ ...SHARKS, archived: true });
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it('names the tournament as plain text', async () => {
      await open();
      await answer({
        ...SHARKS,
        league: undefined,
        season: undefined,
        tournament: { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
        archived: true,
      });
      expect(text(main().querySelector('h1 + p'))).toBe(
        'Gulf Coast Beach Open · Gulf Coast Sport & Social',
      );
      expect(contextLinks()).toEqual(['Gulf Coast Sport & Social']);
      expect(text(main().querySelector('[data-testid="archived-note"]'))).toContain(
        'The tournament is archived',
      );
    });
  });

  it('a player who is not the captain gets no captain line and no "(you)" on the captain', async () => {
    await open();
    await answer({
      ...SHARKS,
      rosterCount: 4,
      roster: [
        { rosterEntryId: 're_1', name: 'Tasha Greene', isCaptain: true, isViewer: false },
        { rosterEntryId: 're_2', name: 'Demo Player', isCaptain: false, isViewer: true },
        { rosterEntryId: 're_3', name: 'Ana Ruiz', isCaptain: false, isViewer: false },
        { rosterEntryId: 're_4', name: 'Ben Ode', isCaptain: false, isViewer: false },
      ],
      viewerIsCaptain: false,
      viewerCanManage: false,
    });
    expect(main().textContent).not.toContain('You’re the captain.');
    expect(text(main().querySelector('[data-testid="roster-count"]'))).toBe('4 of 4 players');
    expect(text(main().querySelector('[data-testid="roster-note"]'))).toBe(
      'The roster meets the minimum of 4 players.',
    );
    expect(rosterRows()).toEqual([
      ['TG', 'Tasha Greene', 'Captain'],
      ['DP', 'Demo Player (you)'],
      ['AR', 'Ana Ruiz'],
      ['BO', 'Ben Ode'],
    ]);
  });

  it('after registering, a status confirms it and takes focus', async () => {
    o = await openAdmin(ROUTES, '/start');
    o.acceptToken();
    await TestBed.inject(Router).navigateByUrl(URL, { state: { registered: true } });
    await o.flush();
    await answer(SHARKS);
    const status = main().querySelector<HTMLElement>('[data-slot="alert"]');
    expect(status?.getAttribute('role')).toBe('status');
    expect(text(status)).toBe(
      'Sand Sharks is registered for Summer 2027. Invite your players next. Each invite link is shown once.',
    );
    expect(document.activeElement).toBe(status);
  });

  it('a null answer (an unknown or malformed id) shows the not-found view', async () => {
    await open('/app/teams/not-an-id');
    expect(o.subscription(GET)?.args).toEqual({ teamId: 'not-an-id' });
    await answer(null);
    expect(text(main().querySelector('h1'))).toBe('Page not found');
  });

  it('FORBIDDEN shows the no-access view', async () => {
    await open();
    o.subscription(GET)!.fail(forbiddenError());
    await o.flush();
    expect(text(main().querySelector('h1'))).toBe('You can’t open this team page');
    expect(main().querySelector('a[href="/app"]')).not.toBeNull();
    expect(document.title).toBe('No access | Omni League');
    expect(text(main().querySelector('h1 + p'))).toBe(
      'Only the players on teams in its season and the league’s organizers can see it. If you were removed from the team, ask the captain to invite you again.',
    );
  });

  it('any other failure shows the server-error view with a retry to this page', async () => {
    await open();
    o.subscription(GET)!.fail(new Error('connect ECONNREFUSED internal-db'));
    await o.flush();
    expect(o.harness.routeNativeElement!.querySelector('app-server-error-view')).not.toBeNull();
    expect(main().textContent).not.toContain('internal-db');
  });

  describe('slim bar', () => {
    const bar = () => expectBar(o.harness.routeNativeElement!, 'Sand Sharks');

    it('reads "Team" while the query is held, then the team name', async () => {
      await open();
      expectBar(o.harness.routeNativeElement!, 'Team');
      await answer(SHARKS);
      bar();
    });

    it('names the no-access, not-found and server-error views', async () => {
      await open();
      o.subscription(GET)!.fail(forbiddenError());
      await o.flush();
      expectBar(o.harness.routeNativeElement!, 'No access');
      await answer(null);
      expectBar(o.harness.routeNativeElement!, 'Page not found');
      o.subscription(GET)!.fail(new Error('internal-db'));
      await o.flush();
      expectBar(o.harness.routeNativeElement!, 'Temporarily unavailable');
    });

    it('keeps one truncated line for a team named at the limit', async () => {
      await open();
      await answer({ ...SHARKS, name: 'T'.repeat(MAX_TEAM_NAME_LENGTH) });
      expectBar(o.harness.routeNativeElement!, 'T'.repeat(MAX_TEAM_NAME_LENGTH));
      expect(o.harness.routeNativeElement!.querySelector('header p')?.classList).toContain(
        'truncate',
      );
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    const page = () => o.harness.routeNativeElement!;

    it('shows the skeleton while online, before online turns false', async () => {
      await open();
      expect(text(main().querySelector('[role="status"]'))).toBe('Loading the team.');
      expectNoNotSavedView(page());
    });

    it('shows the signed-in not-saved view with Try again to the team page when offline with no answer', async () => {
      await open();
      setBrowserOnline(false);
      await o.flush();
      expectNotSavedView(page(), SIGNED_IN_BODY, '/app/teams/team_sharks');
    });

    it('shows the view for a kept session whose token Convex has not accepted', async () => {
      o = await openAdmin(ROUTES, URL);
      setBrowserOnline(false);
      await o.flush();
      expectNotSavedView(page(), SIGNED_IN_BODY, '/app/teams/team_sharks');
    });

    it('keeps the team when the page loaded online and then goes offline', async () => {
      await open();
      await answer(SHARKS);
      setBrowserOnline(false);
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('Sand Sharks');
      expectNoNotSavedView(page());
      expectBar(page(), 'Sand Sharks');
    });

    it('is replaced by the team when the connection returns, with its own title and bar', async () => {
      await open();
      setBrowserOnline(false);
      await o.flush();
      setBrowserOnline(true);
      await answer(SHARKS);
      expect(text(main().querySelector('h1'))).toBe('Sand Sharks');
      expectNoNotSavedView(page());
      expectBar(page(), 'Sand Sharks');
    });

    it('moves focus to main when the view held focus and the team replaces it', async () => {
      await open();
      setBrowserOnline(false);
      await o.flush();
      main().querySelector<HTMLElement>('h1')!.focus();
      setBrowserOnline(true);
      await answer(SHARKS);
      TestBed.tick();
      await o.flush();
      expect(document.activeElement).toBe(main());
    });

    it('keeps the team offline while its pending invites and season teams have not answered', async () => {
      await open();
      await answer(SHARKS);
      expect(o.subscription('teamInvites:listPending')).toBeDefined();
      expect(o.subscription('teams:listForSeasonMember')).toBeDefined();
      setBrowserOnline(false);
      await o.flush();
      expect(text(main().querySelector('h1'))).toBe('Sand Sharks');
      expectNoNotSavedView(page());
    });
  });
  describe('sections offline', () => {
    afterEach(() => vi.restoreAllMocks());

    const PENDING_QUERY = 'teamInvites:listPending';
    const TEAMS_QUERY = 'teams:listForSeasonMember';
    const PENDING_LINE = "The pending invites show when you're connected.";
    const SEASON_LINE = "The teams in this season show when you're connected.";
    const TOURNAMENT_LINE = "The teams in this tournament show when you're connected.";
    const INVITES = {
      rows: [
        { inviteId: 'ti_devon', email: 'devon.park@example.com', expiresAt: Date.now() + 1e9 },
      ],
      total: 1,
    };
    const TEAMS = {
      rows: [{ teamId: 'team_sharks', name: 'Sand Sharks', isViewerTeam: true }],
      total: 1,
    };
    const SHARKS_TOURNAMENT = {
      ...SHARKS,
      league: undefined,
      season: undefined,
      tournament: { name: 'Gulf Coast Beach Open', slug: 'gulf-coast-beach-open' },
    };
    const MEMBER = { ...SHARKS, viewerIsCaptain: false, viewerCanManage: false };

    const pendingSection = () => main().querySelector('section[aria-labelledby="pending-heading"]');
    const teamsSection = () =>
      main().querySelector('section[aria-labelledby="season-teams-heading"]');
    const line = (section: Element | null) => section?.querySelector('[data-slot="offline-line"]');
    const offlineWithTeam = async (team: unknown = SHARKS, url = URL) => {
      await open(url);
      await answer(team);
      setBrowserOnline(false);
      await o.flush();
    };

    it('shows both lines under their headings in place of the skeletons and the loading statuses', async () => {
      await offlineWithTeam();

      expect(text(pendingSection()?.querySelector('h2'))).toBe('Pending invites');
      expect(text(line(pendingSection()))).toBe(PENDING_LINE);
      expect(text(teamsSection()?.querySelector('h2'))).toBe('Teams in this season');
      expect(text(line(teamsSection()))).toBe(SEASON_LINE);
      for (const section of [pendingSection(), teamsSection()]) {
        expect(section?.querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
        expect(section?.querySelector('[role="alert"]')).toBeNull();
        expect(line(section)?.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
      }
      expect(main().textContent).not.toContain('Loading the pending invites.');
      expect(main().textContent).not.toContain('Loading the season’s teams.');
    });

    it('shows no count beside either heading nor a pending-invites count by the roster', async () => {
      await offlineWithTeam();
      expect(main().querySelector('[data-testid="pending-count"]')).toBeNull();
      expect(main().querySelector('[data-testid="season-teams-count"]')).toBeNull();
      expect(pendingSection()?.querySelector('h2 + p')).toBeNull();
    });

    it('keeps the heading, the roster, the captain line, the invite panel, and Add a minor', async () => {
      await offlineWithTeam({ ...SHARKS, viewerOnTeam: true });
      expect(text(main().querySelector('h1'))).toBe('Sand Sharks');
      expect(rosterRows()).toEqual([['TG', 'Tasha Greene (you)', 'Captain']]);
      expect(main().textContent).toContain(
        'You’re the captain. You invite players and manage the roster.',
      );
      expect([...main().querySelectorAll('button')].map((button) => text(button))).toEqual(
        expect.arrayContaining(['Invite players', 'Add a minor']),
      );
    });

    it('names the tournament for a tournament team', async () => {
      await offlineWithTeam(SHARKS_TOURNAMENT);
      expect(text(teamsSection()?.querySelector('h2'))).toBe('Teams in this tournament');
      expect(text(line(teamsSection()))).toBe(TOURNAMENT_LINE);
      expect(main().textContent).not.toContain('Loading the tournament’s teams.');
    });

    it('shows only the teams line to a member who cannot manage the team', async () => {
      await offlineWithTeam(MEMBER);
      expect(o.subscription(PENDING_QUERY)).toBeUndefined();
      expect(pendingSection()).toBeNull();
      expect(text(line(teamsSection()))).toBe(SEASON_LINE);
      expect(main().querySelectorAll('[data-slot="offline-line"]')).toHaveLength(1);
      expect(text(main().querySelector('[data-testid="viewer-note"]'))).toBe(
        'You’re on this team. Tasha Greene is the captain.',
      );
    });

    it('shows the skeletons and loading statuses while online', async () => {
      await open();
      await answer(SHARKS);
      expect(text(pendingSection()?.querySelector('[role="status"]'))).toBe(
        'Loading the pending invites.',
      );
      expect(text(teamsSection()?.querySelector('[role="status"]'))).toBe(
        'Loading the season’s teams.',
      );
      expect(main().querySelector('[data-slot="offline-line"]')).toBeNull();
    });

    it('shows a failed list as its error alert, not the line', async () => {
      await open();
      await answer(SHARKS);
      o.subscription(PENDING_QUERY)!.fail(new Error('boom'));
      o.subscription(TEAMS_QUERY)!.fail(new Error('boom'));
      await o.flush();
      setBrowserOnline(false);
      await o.flush();
      expect(text(pendingSection()?.querySelector('[role="alert"]'))).toContain(
        'The pending invites could not be loaded.',
      );
      expect(text(teamsSection()?.querySelector('[role="alert"]'))).toContain(
        'The season’s teams could not be loaded.',
      );
      expect(main().querySelector('[data-slot="offline-line"]')).toBeNull();
    });

    it('keeps the rows of lists that answered online, with no line', async () => {
      await open();
      await answer(SHARKS);
      o.subscription(PENDING_QUERY)!.emit(INVITES);
      o.subscription(TEAMS_QUERY)!.emit(TEAMS);
      await o.flush();
      setBrowserOnline(false);
      await o.flush();
      expect(text(pendingSection()?.querySelector('h3'))).toBe('devon.park@example.com');
      expect(text(teamsSection()?.querySelector('a'))).toContain('Sand Sharks');
      expect(main().querySelector('[data-slot="offline-line"]')).toBeNull();
    });

    it('shows only the list that has not answered as a line', async () => {
      await open();
      await answer(SHARKS);
      o.subscription(TEAMS_QUERY)!.emit(TEAMS);
      await o.flush();
      setBrowserOnline(false);
      await o.flush();
      expect(text(line(pendingSection()))).toBe(PENDING_LINE);
      expect(line(teamsSection())).toBeNull();
      expect(text(teamsSection()?.querySelector('a'))).toContain('Sand Sharks');
    });

    it('takes no focus when the lines appear, and shows the rows without a reload when the connection returns, with focus unchanged', async () => {
      await open();
      await answer(SHARKS);
      const heading = main().querySelector<HTMLElement>('#roster-heading')!;
      heading.focus();
      setBrowserOnline(false);
      await o.flush();
      expect(document.activeElement).toBe(heading);

      setBrowserOnline(true);
      o.subscription(PENDING_QUERY)!.emit({ rows: [], total: 0 });
      o.subscription(TEAMS_QUERY)!.emit(TEAMS);
      await o.flush();

      expect(main().querySelector('[data-slot="offline-line"]')).toBeNull();
      expect(text(pendingSection()?.querySelector('p.font-medium'))).toBe('No pending invites');
      expect(text(teamsSection()?.querySelector('a'))).toContain('Sand Sharks');
      expect(document.activeElement).toBe(heading);
    });

    describe('opened at #invite', () => {
      it('opens the invite panel once the team has answered, while the Pending invites line shows', async () => {
        await offlineWithTeam(SHARKS, `${URL}#invite`);
        expect(line(pendingSection())).not.toBeNull();
        const email = document.querySelector<HTMLInputElement>('#email')!;
        expect(document.activeElement).toBe(email);
      });
    });
  });
});
