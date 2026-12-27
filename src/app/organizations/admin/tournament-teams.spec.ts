import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Id } from '../../../../convex/_generated/dataModel';
import { expectBadge } from '../../ui/testing/badge';
import { expectBareCard } from '../../ui/testing/card';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { text } from './testing/admin-harness';
import { TournamentTeams, type TeamsTournament, type TeamsView } from './tournament-teams';

const RETRY = '/app/organizations/coastal-bend/tournaments/winter-doubles-classic';
const PUBLISHED: TeamsTournament = {
  status: 'published',
  maximumTeams: 16,
  minimumRosterSize: 2,
  teamCount: 4,
};
const PRICED: TeamsTournament = { ...PUBLISHED, teamPriceCents: 8_000 };
const DRAFT: TeamsTournament = { ...PUBLISHED, status: 'draft', teamCount: 0 };

const row = (id: string, name: string, more: object = {}) => ({
  teamId: id as Id<'teams'>,
  name,
  captainName: `Captain of ${name}`,
  rosterCount: 1,
  pendingInviteCount: 0,
  ...more,
});
const ROWS = [
  row('tm_crabs', 'Sand Crabs', { rosterCount: 2 }),
  row('tm_dig', 'Dig Dynasty', { captainName: '', pendingInviteCount: 1 }),
  row('tm_net', 'Net Results', { pendingInviteCount: 2 }),
  row('tm_set', 'Sunrise Setters'),
];
const ready = (rows = ROWS, teamCount = rows.length): TeamsView => ({
  status: 'ready',
  teams: { rows, teamCount },
});

function draw(view: TeamsView, tournament: TeamsTournament = PUBLISHED): HTMLElement {
  const fixture = TestBed.createComponent(TournamentTeams);
  fixture.componentRef.setInput('tournament', tournament);
  fixture.componentRef.setInput('view', view);
  fixture.componentRef.setInput('retryHref', RETRY);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const section = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('section[aria-labelledby="teams-heading"]')!;
const items = (host: HTMLElement) => [...host.querySelectorAll('#teams-list > li')];

describe('TournamentTeams', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  describe('with teams', () => {
    it('is a bare card headed Teams, with the count against the maximum', () => {
      const host = draw(ready());
      expectBareCard(section(host), 'overflow-hidden');
      expect(text(host.querySelector('h2#teams-heading'))).toBe('Teams');
      expect(text(section(host).querySelector('[data-slot="team-count"]'))).toBe('4 of 16 teams');
    });

    it('counts a full tournament against its own maximum', () => {
      const host = draw(ready(), { ...PUBLISHED, maximumTeams: 4 });
      expect(text(host.querySelector('[data-slot="team-count"]'))).toBe('4 of 4 teams');
    });

    it('lists the teams in the order the answer gives, each name a link to its team page', () => {
      const links = items(draw(ready())).map((li) => li.querySelector('h3 a'));
      expect(links.map(text)).toEqual([
        'Sand Crabs',
        'Dig Dynasty',
        'Net Results',
        'Sunrise Setters',
      ]);
      expect(links.map((link) => link?.getAttribute('href'))).toEqual([
        '/app/teams/tm_crabs',
        '/app/teams/tm_dig',
        '/app/teams/tm_net',
        '/app/teams/tm_set',
      ]);
    });

    it('names the captain, or says there is none', () => {
      const lines = items(draw(ready())).map((li) => text(li.querySelector('p')));
      expect(lines).toEqual([
        'Captain: Captain of Sand Crabs',
        'No captain',
        'Captain: Captain of Net Results',
        'Captain: Captain of Sunrise Setters',
      ]);
    });

    it('shows each roster against the minimum, and a pending invite line only where one is pending', () => {
      const li = items(draw(ready()));
      expect(li.map((item) => text(item.querySelector('[data-slot="roster"]')))).toEqual([
        '2 of 2 players',
        '1 of 2 players · 1 more needed',
        '1 of 2 players · 1 more needed',
        '1 of 2 players · 1 more needed',
      ]);
      expect(li.map((item) => text(item.querySelector('[data-slot="invites"]')) ?? null)).toEqual([
        null,
        '1 pending invite',
        '2 pending invites',
        null,
      ]);
    });

    it('marks each team below the minimum with a destructive outline badge, and none at it', () => {
      const badges = items(draw(ready())).map((item) => item.querySelector('[data-slot="badge"]'));
      expect(badges.map((badge) => text(badge) ?? null)).toEqual([
        null,
        'Below minimum',
        'Below minimum',
        'Below minimum',
      ]);
      expectBadge(badges[1], 'outline-destructive', 'default');
    });

    it('shows each team price state under the roster, and no such line with no team price', () => {
      const host = draw(
        ready([
          row('tm_crabs', 'Sand Crabs', { teamPrice: 'due', pendingInviteCount: 1 }),
          row('tm_net', 'Net Results', { teamPrice: 'processing' }),
          row('tm_set', 'Sunrise Setters', { teamPrice: 'paid' }),
          row('tm_dig', 'Dig Dynasty'),
        ]),
        PRICED,
      );
      const lines = items(host).map((item) => [...item.querySelectorAll('p')].slice(2).map(text));
      expect(lines).toEqual([
        ['Team price due', '1 pending invite'],
        ['Team price processing'],
        ['Team price paid'],
        [],
      ]);
    });

    it('gives the team link the touch target size', () => {
      const link = items(draw(ready()))[0].querySelector('h3 a')!;
      expect(link.classList).toContain('pointer-coarse:min-h-11');
    });
  });

  describe('with no teams', () => {
    it('says no teams yet and that captains register them, for a published tournament', () => {
      const host = draw(ready([]), { ...PUBLISHED, teamCount: 0 });
      expect(host.querySelector('#teams-list')).toBeNull();
      expect(host.querySelector('[data-slot="team-count"]')).toBeNull();
      const paragraphs = [...section(host).querySelectorAll('p')].map(text);
      expect(paragraphs).toEqual([
        'No teams yet',
        'Teams appear here when captains register them.',
      ]);
    });

    it('says teams can register once a draft is published', () => {
      const host = draw(ready([]), DRAFT);
      expect(host.querySelector('[data-slot="team-count"]')).toBeNull();
      expect([...section(host).querySelectorAll('p')].map(text)).toEqual([
        'No teams yet',
        'Teams can register once the tournament is published.',
      ]);
    });
  });

  describe('loading', () => {
    it('announces the load and draws no list and no count', () => {
      const host = draw({ status: 'loading' });
      expect(text(host.querySelector('[role="status"]'))).toBe('Loading the teams.');
      expect(text(host.querySelector('h2'))).toBe('Teams');
      expect(host.querySelector('#teams-list')).toBeNull();
      expect(host.querySelector('[data-slot="team-count"]')).toBeNull();
    });

    it('draws a skeleton row for each team the tournament holds: its name, captain line, and roster line', () => {
      const host = draw({ status: 'loading' }, { ...PUBLISHED, teamCount: 3 });
      expect(host.querySelectorAll('[data-slot="teams-skeleton-row"]')).toHaveLength(3);
      expectSkeletonBoxes(section(host), { 'rounded-md': 9 });
    });

    it('draws a team price line in each skeleton row when the tournament has a team price', () => {
      const host = draw({ status: 'loading' }, { ...PRICED, teamCount: 3 });
      expectSkeletonBoxes(section(host), { 'rounded-md': 12 });
    });

    it('draws at most 128 skeleton rows', () => {
      const host = draw({ status: 'loading' }, { ...PUBLISHED, teamCount: 500 });
      expect(host.querySelectorAll('[data-slot="teams-skeleton-row"]')).toHaveLength(128);
    });

    it('with no teams, draws the empty state’s shape instead of rows, and hides its words from assistive technology', () => {
      const host = draw({ status: 'loading' }, { ...PUBLISHED, teamCount: 0 });
      expect(host.querySelectorAll('[data-slot="teams-skeleton-row"]')).toHaveLength(0);
      const shape = host.querySelector('[data-slot="teams-skeleton-empty"]')!;
      expect(shape.getAttribute('aria-hidden')).toBe('true');
      expectSkeletonBoxes(section(host), { 'rounded-lg': 1, 'rounded-md': 2 });
    });

    it('with no teams, reserves the words of the empty state it gives way to', () => {
      const published = draw({ status: 'loading' }, { ...PUBLISHED, teamCount: 0 });
      expect(text(published.querySelector('[data-slot="teams-skeleton-empty"]'))).toBe(
        'Teams appear here when captains register them.',
      );
      const draft = draw({ status: 'loading' }, DRAFT);
      expect(text(draft.querySelector('[data-slot="teams-skeleton-empty"]'))).toBe(
        'Teams can register once the tournament is published.',
      );
    });
  });

  it('offline before the first answer says the teams show when connected', () => {
    const host = draw({ status: 'offline' });
    expect(text(host.querySelector('[data-slot="offline-line"]'))).toBe(
      "The teams show when you're connected.",
    );
    expect(host.querySelector('#teams-list')).toBeNull();
  });

  it('an error says the teams could not be loaded and links to the page to try again', () => {
    const host = draw({ status: 'error' });
    expect(text(host.querySelector('[role="alert"]'))).toContain('The teams could not be loaded.');
    const link = host.querySelector<HTMLAnchorElement>('a');
    expect([text(link), link?.getAttribute('href')]).toEqual(['Try again', RETRY]);
  });
});
