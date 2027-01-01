import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ConvexError } from 'convex/values';
import { AuthService } from '../core/auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT, ConvexOfflineError } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { captureTeamInviteToken } from '../invites/capture-invite-token';
import { INVITE_TOKEN_KEY, TEAM_INVITE_TOKEN_KEY } from '../invites/invite-token-store';
import {
  LIST_MINORS,
  SAVE_MINOR,
  chosenPerson,
  personOptions,
  radioOf,
  savedMinor,
  typeMinorName,
} from '../minors/testing/saved-minors';
import { JoinTeamPage } from './join-team-page';
import { expectBareCard, MESSAGE_CARD_LAYOUT } from '../ui/testing/card';
import { fieldShape, formShapes, shapeOf } from '../ui/testing/form-shapes';
import { expectSkeletonBoxes } from '../ui/testing/skeleton-boxes';
import { expectPendingSpinner } from '../ui/testing/spinner';

const TOKEN = 'teamtokenABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_abc';
const STAFF_TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP-_0123456';
const GET_BY_TOKEN = 'teamInvites:getByToken';
const ACCEPT = 'teamInvites:accept';
const ME = 'users:me';
const LILY = savedMinor('Lily Park');
const THEO = savedMinor('Theo Bell');
const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);
const EXPIRES = NOW + 12 * 24 * 60 * 60 * 1000;

const INVITE = {
  status: 'valid',
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  leagueName: 'Sunday Reverse Coed 4s',
  organizationName: 'Gulf Coast Sport & Social',
  expiresAt: EXPIRES,
};
const TOURNAMENT_INVITE = {
  status: 'valid',
  teamName: 'Sand Crabs',
  seasonName: 'Gulf Coast Beach Open',
  leagueName: 'Gulf Coast Sport & Social',
  organizationName: 'Gulf Coast Sport & Social',
  expiresAt: EXPIRES,
  tournamentName: 'Gulf Coast Beach Open',
  tournamentSlug: 'gulf-coast-beach-open',
  organizationSlug: 'gulf-coast-sport-social',
};
const JOINED = {
  teamId: 'team123',
  teamName: 'Sand Sharks',
  seasonName: 'Summer 2027',
  captainName: 'Tasha Greene',
  joinedSelf: true,
  minorName: null,
};

@Component({ template: 'elsewhere' })
class Elsewhere {}

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, ' ').trim();

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

async function open(options: { token?: string | null; signedIn?: boolean } = {}) {
  const { token = TOKEN, signedIn = false } = options;
  if (token) sessionStorage.setItem(TEAM_INVITE_TOKEN_KEY, token);
  const convex = new FakeConvexClient();
  convex.answerEvery(LIST_MINORS, [LILY, THEO]);
  const auth = new FakeAuthClient();
  TestBed.configureTestingModule({
    providers: [
      provideFakeAuthClient(auth),
      { provide: CONVEX_CLIENT, useValue: convex },
      provideRouter([
        {
          path: 'teams/join',
          component: JoinTeamPage,
          canActivate: [captureTeamInviteToken],
          runGuardsAndResolvers: 'always',
        },
        { path: 'app', component: Elsewhere },
        { path: 'app/teams/:teamId', component: Elsewhere },
        { path: 'sign-in', component: Elsewhere },
        { path: 'sign-up', component: Elsewhere },
        { path: '', component: Elsewhere },
      ]),
    ],
  });
  auth.emitSession(signedIn ? { id: 's1' } : null);
  const harness = await RouterTestingHarness.create('/teams/join');
  const page = harness.routeNativeElement!;
  const flush = async () => {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
    TestBed.tick();
  };
  const sub = (name: string) => convex.activeSubscriptions.find((s) => s.name === name);
  const emitInvite = async (value: unknown) => {
    sub(GET_BY_TOKEN)?.emit(value);
    await flush();
  };
  const signIn = async (name = 'Devon Park') => {
    TestBed.inject(AuthService).onChange(true);
    TestBed.tick();
    sub(ME)?.emit({ name });
    await flush();
  };
  const accept = () =>
    [...page.querySelectorAll('button')].find((b) => text(b)?.startsWith('Accept invite'));
  const call = () => convex.calls.find((c) => c.name === ACCEPT);
  return { convex, auth, harness, page, flush, sub, emitInvite, signIn, accept, call };
}

const checkbox = (page: HTMLElement, id: string) =>
  page.querySelector<HTMLButtonElement>(`button[role="checkbox"]#${id}`)!;
const picker = (page: HTMLElement) => page.querySelector<HTMLElement>('#participant');

function expectSelfBlocked(page: HTMLElement, description: string): void {
  const self = checkbox(page, 'join-self');
  expect([self.disabled, self.getAttribute('aria-checked')]).toEqual([true, 'false']);
  expect(text(page.querySelector('#join-self-description'))).toBe(description);
  expect(checkbox(page, 'join-minor').getAttribute('aria-checked')).toBe('true');
  expect(picker(page)).not.toBeNull();
  expect(
    [...page.querySelectorAll('button')].some((b) => text(b)?.startsWith('Accept invite')),
  ).toBe(true);
}

const links = (page: HTMLElement) =>
  [...page.querySelectorAll('main a')].map((a) => [text(a), a.getAttribute('href')]);

describe('JoinTeamPage', () => {
  it('renders in the public layout: top bar and footer, no sidebar', async () => {
    const { page, flush } = await open();
    await flush();
    expect(page.firstElementChild?.tagName).toBe('APP-PUBLIC-LAYOUT');
    expect(page.querySelector('main#main')).not.toBeNull();
    expect(page.querySelector('button[aria-label="Open navigation"]')).toBeNull();
  });

  describe('tokens', () => {
    it('with no token stored, shows the invalid view and never asks getByToken', async () => {
      const { page, flush, convex } = await open({ token: null });
      await flush();
      expect(text(page.querySelector('h1'))).toBe('This invite link can’t be used');
      expect(text(page.querySelector('main p'))).toBe(
        'It may have expired, been revoked, or already been accepted. Ask the team’s captain for a new link.',
      );
      expect(convex.subscriptions.filter((s) => s.name === GET_BY_TOKEN)).toEqual([]);
      expect(TestBed.inject(Title).getTitle()).toBe('Invite unavailable | Omni League');
      expect(links(page)).toEqual([['Go to the home page', '/']]);
    });

    it('reads only the team token: a staff token in the same tab is never sent and stays stored', async () => {
      sessionStorage.setItem(INVITE_TOKEN_KEY, STAFF_TOKEN);
      const { page, flush, convex } = await open({ token: null });
      await flush();
      expect(convex.subscriptions.filter((s) => s.name === GET_BY_TOKEN)).toEqual([]);
      expect(text(page.querySelector('h1'))).toBe('This invite link can’t be used');
      expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBe(STAFF_TOKEN);
    });

    it('a link opened on the open page is captured: the page reads the new token and the URL stays clean', async () => {
      const { page, flush, sub, emitInvite, harness } = await open({ token: null });
      await flush();
      await harness.navigateByUrl(`/teams/join#${TOKEN}`);
      await flush();
      expect(TestBed.inject(Router).url).toBe('/teams/join');
      expect(sub(GET_BY_TOKEN)?.args).toEqual({ token: TOKEN });
      await emitInvite(INVITE);
      expect(text(page.querySelector('h1'))).toBe('Join Sand Sharks');
      const hrefs = [...page.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
      expect(hrefs.filter((href) => href.includes(TOKEN) || href.includes('%23'))).toEqual([]);
    });
  });

  describe('checking', () => {
    it('draws every box of the invite card skeleton through the skeleton, each with its own radius', async () => {
      const { page, flush } = await open();
      await flush();
      expectSkeletonBoxes(page.querySelector('main [data-testid="invite-skeleton"]')!, {
        'rounded-lg': 2,
        'rounded-md': 14,
      });
    });

    it('shows a skeleton of the invite card with five detail rows and a status', async () => {
      const { page, flush, sub } = await open();
      await flush();
      expect(sub(GET_BY_TOKEN)?.args).toEqual({ token: TOKEN });
      const card = page.querySelector('main [data-testid="invite-skeleton"]');
      expect(card?.querySelectorAll('[data-skeleton="row"]')).toHaveLength(5);
      expect(text(card?.querySelector('[role="status"]'))).toBe('Checking your invite…');
      expect(page.querySelector('h1')).toBeNull();
    });
  });

  describe('cards', () => {
    const CONTAINER_LAYOUT = 'mx-auto w-full max-w-md overflow-hidden';

    it('draws the checking skeleton, with its test id kept, in a bare helm card', async () => {
      const { page, flush } = await open();
      await flush();
      expect(page.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
      expectBareCard(page.querySelector('[data-testid="invite-skeleton"]'), CONTAINER_LAYOUT);
    });

    it('draws the invite in a bare helm card', async () => {
      const { page, emitInvite } = await open();
      await emitInvite(INVITE);
      expect(page.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
      expectBareCard(page.querySelector('[data-slot="card"]'), CONTAINER_LAYOUT);
    });

    it('draws the invalid view in a bare helm card with the message layout', async () => {
      const { page, emitInvite } = await open();
      await emitInvite({ status: 'invalid' });
      expect(page.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
      expectBareCard(page.querySelector('[data-slot="card"]'), MESSAGE_CARD_LAYOUT);
    });

    it('draws the accepted view in a bare helm card with the message layout', async () => {
      const { page, emitInvite, signIn, accept, flush, call } = await open({ signedIn: true });
      await emitInvite(INVITE);
      await signIn();
      accept()?.click();
      await flush();
      call()?.resolve(JOINED);
      await flush();
      expect(page.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
      expectBareCard(page.querySelector('[data-slot="card"]'), MESSAGE_CARD_LAYOUT);
    });
  });

  describe('signed out', () => {
    it('shows the team, season, league, organization, and expiry, with sign-up and sign-in that carry only returnTo', async () => {
      const { page, emitInvite } = await open();
      await emitInvite(INVITE);
      expect(text(page.querySelector('h1'))).toBe('Join Sand Sharks');
      expect(text(page.querySelector('main p:nth-of-type(1)'))).toBe('Team invite');
      expect(text(page.querySelector('main p:nth-of-type(2)'))).toBe(
        'You’re invited to play on this team.',
      );
      const rows = [...page.querySelectorAll('dl > div')].map((row) => [
        text(row.querySelector('dt')),
        text(row.querySelector('dd')),
      ]);
      expect(rows).toEqual([
        ['Team', 'Sand Sharks'],
        ['Season', 'Summer 2027'],
        ['League', 'Sunday Reverse Coed 4s'],
        ['Organization', 'Gulf Coast Sport & Social'],
        ['Expires', 'Oct 23, 2026'],
      ]);
      expect(links(page)).toEqual([
        ['Create an account', '/sign-up?returnTo=%2Fteams%2Fjoin'],
        ['Sign in', '/sign-in?returnTo=%2Fteams%2Fjoin'],
      ]);
      expect(page.querySelector('button')).toBeNull();
      expect(TestBed.inject(Title).getTitle()).toBe('Team invite | Omni League');
    });
  });

  describe('a tournament team', () => {
    it('names the tournament, linking to its page, in place of the season and league', async () => {
      const { page, emitInvite } = await open();
      await emitInvite(TOURNAMENT_INVITE);
      expect(text(page.querySelector('h1'))).toBe('Join Sand Crabs');
      const rows = [...page.querySelectorAll('dl > div')].map((row) => [
        text(row.querySelector('dt')),
        text(row.querySelector('dd')),
      ]);
      expect(rows).toEqual([
        ['Team', 'Sand Crabs'],
        ['Tournament', 'Gulf Coast Beach Open'],
        ['Organization', 'Gulf Coast Sport & Social'],
        ['Expires', 'Oct 23, 2026'],
      ]);
      expect(
        [...page.querySelectorAll('dl a')].map((a) => [text(a), a.getAttribute('href')]),
      ).toEqual([
        [
          'Gulf Coast Beach Open',
          '/organizations/gulf-coast-sport-social/tournaments/gulf-coast-beach-open',
        ],
      ]);
    });

    it('draws the tournament link at least 44px tall under a touch pointer', async () => {
      const { page, emitInvite } = await open();
      await emitInvite(TOURNAMENT_INVITE);
      const link = page.querySelector('dl a')!;
      expect(link.classList).toContain('inline-flex');
      expect(link.classList).toContain('items-center');
      expect(link.classList).toContain('pointer-coarse:min-h-11');
    });

    it('a season invite carries no link in its details', async () => {
      const { page, emitInvite } = await open();
      await emitInvite(INVITE);
      expect(page.querySelectorAll('dl a')).toHaveLength(0);
    });

    it('on another team in the tournament: says so in the tournament’s words and offers the minor', async () => {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(TOURNAMENT_INVITE);
      await ctx.signIn();
      ctx.accept()?.click();
      await ctx.flush();
      ctx.call()?.reject(
        new ConvexError({
          code: 'alreadyOnAnotherTeam',
          teamName: 'Net Results',
          message: 'Already on Net Results in this tournament.',
        }),
      );
      await ctx.flush();
      const alert = ctx.page.querySelector('[role="alert"]');
      expect([
        text(alert?.querySelector('[data-slot="alert-title"]')),
        text(alert?.querySelector('[data-slot="alert-description"]')),
      ]).toEqual([
        'You’re already on Net Results in this tournament.',
        'Each person plays on one team per tournament, so you can’t join Sand Crabs yourself. You can still add a minor you’re responsible for.',
      ]);
      expectSelfBlocked(ctx.page, 'Not available: you’re on Net Results in this tournament.');
    });

    it('on a tournament waitlist: names the waiting team and says tournament, not season', async () => {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(TOURNAMENT_INVITE);
      await ctx.signIn();
      ctx.accept()?.click();
      await ctx.flush();
      ctx.call()?.reject(
        new ConvexError({
          code: 'onWaitlist',
          teamName: 'Late Lobsters',
          position: 2,
          message: "You're on the waitlist with Late Lobsters in this tournament.",
        }),
      );
      await ctx.flush();
      const alert = ctx.page.querySelector('[role="alert"]');
      expect([
        text(alert?.querySelector('[data-slot="alert-title"]')),
        text(alert?.querySelector('[data-slot="alert-description"]')),
      ]).toEqual([
        'You’re on the waitlist with Late Lobsters in this tournament.',
        'Late Lobsters is at position 2. While it waits, you can’t join another team in this tournament or add a minor to one. Leaving the waitlist isn’t possible yet.',
      ]);
    });

    it('on success: names the tournament as the roster’s', async () => {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(TOURNAMENT_INVITE);
      await ctx.signIn();
      ctx.accept()?.click();
      await ctx.flush();
      await ctx.emitInvite({ status: 'invalid' });
      ctx.call()?.resolve({
        ...JOINED,
        teamName: 'Sand Crabs',
        seasonName: 'Gulf Coast Beach Open',
      });
      await ctx.flush();
      expect(text(ctx.page.querySelector('h1 + p'))).toBe(
        'You’re on the roster for Gulf Coast Beach Open. Tasha Greene is the captain.',
      );
    });

    it('a minor already in the tournament shows the tournament’s words under the choice', async () => {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(TOURNAMENT_INVITE);
      await ctx.signIn();
      checkbox(ctx.page, 'join-minor').click();
      await ctx.flush();
      radioOf(ctx.page, THEO)!.click();
      await ctx.flush();
      ctx.accept()?.click();
      await ctx.flush();
      ctx.call()?.reject(
        new ConvexError({
          field: 'minorName',
          code: 'minorInSeason',
          minorName: 'Theo Bell',
          teamName: 'Net Results',
          inTournament: true,
          message: 'Theo Bell is already on Net Results in this tournament.',
        }),
      );
      await ctx.flush();
      expect(text(ctx.page.querySelector('#participant-error'))).toBe(
        'Theo Bell is already on Net Results in this tournament.',
      );
    });
  });

  describe('signed in', () => {
    it('shows who is signed in and Accept invite, and with only "Join the roster myself" checked sends the token and joinSelf', async () => {
      const { page, emitInvite, signIn, accept, flush, call } = await open({ signedIn: true });
      await emitInvite(INVITE);
      await signIn();
      expect(text(page.querySelector('main .px-5.pt-5 p'))).toBe('Signed in as Devon Park.');
      expect(page.querySelector('main a')).toBeNull();
      accept()?.click();
      await flush();
      expect(call()?.kind).toBe('mutation');
      expect(call()?.args).toEqual({ token: TOKEN, joinSelf: true });
    });

    it('while accepting: aria-disabled, "Accepting…", a status, and a second press sends nothing', async () => {
      const { page, emitInvite, signIn, accept, flush, convex } = await open({ signedIn: true });
      await emitInvite(INVITE);
      await signIn();
      accept()?.click();
      await flush();
      const button = [...page.querySelectorAll('button')].find((b) => text(b) === 'Accepting…');
      expect(button?.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(button);
      expect(text(page.querySelector('main [role="status"]'))).toBe('Accepting the invite.');
      button?.click();
      await flush();
      expect(convex.calls.filter((c) => c.name === ACCEPT)).toHaveLength(1);
    });

    it('on success: the accepted view names the season and captain, focus on the heading, the token deleted, a link to the team page', async () => {
      const { page, emitInvite, signIn, accept, flush, call } = await open({ signedIn: true });
      await emitInvite(INVITE);
      await signIn();
      accept()?.click();
      await flush();
      await emitInvite({ status: 'invalid' });
      call()?.resolve(JOINED);
      await flush();
      const heading = page.querySelector('h1');
      expect(text(heading)).toBe('You’re on Sand Sharks');
      expect(document.activeElement).toBe(heading);
      expect(text(page.querySelector('main p'))).toBe(
        'You’re on the roster for Summer 2027. Tasha Greene is the captain.',
      );
      expect(links(page)).toEqual([['Go to Sand Sharks', '/app/teams/team123']]);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBeNull();
      expect(TestBed.inject(Title).getTitle()).toBe('Joined Sand Sharks | Omni League');
    });
  });

  describe('choices', () => {
    async function ready() {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(INVITE);
      await ctx.signIn();
      return ctx;
    }

    it('"Who’s joining?" starts with "Join the roster myself" checked, and asks for no saved minors', async () => {
      const { page, convex } = await ready();
      expect(text(page.querySelector('fieldset legend'))).toBe('Who’s joining?');
      expect(checkbox(page, 'join-self').getAttribute('aria-checked')).toBe('true');
      expect(checkbox(page, 'join-minor').getAttribute('aria-checked')).toBe('false');
      expect(picker(page)).toBeNull();
      expect(convex.subscriptions.some(({ name }) => name === LIST_MINORS)).toBe(false);
    });

    it('neither box checked: the error under the group, focus on the first box, nothing sent', async () => {
      const { page, flush, accept, convex } = await ready();
      checkbox(page, 'join-self').click();
      await flush();
      accept()?.click();
      await flush();
      expect(text(page.querySelector('#choices-error'))).toBe(
        'Choose at least one: join yourself, add a minor, or both.',
      );
      expect(page.querySelector('#choices')?.getAttribute('aria-describedby')).toBe(
        'choices-description choices-error',
      );
      expect(document.activeElement).toBe(checkbox(page, 'join-self'));
      expect(convex.calls.filter((c) => c.name === ACCEPT)).toEqual([]);
      checkbox(page, 'join-minor').click();
      await flush();
      expect(page.querySelector('#choices-error')).toBeNull();
    });

    it('"Add a minor" offers the saved minors with nobody chosen; a press asks for one, and nothing is sent', async () => {
      const { page, flush, accept, convex } = await ready();
      checkbox(page, 'join-minor').click();
      await flush();
      expect(text(picker(page)!.querySelector('legend'))).toBe('Which minor?');
      expect(personOptions(page)).toEqual(['Lily Park', 'Theo Bell', 'A new minor']);
      expect(chosenPerson(page)).toBeNull();
      expect(text(page.querySelector('#join-minor-description'))).toBe(
        'For a child who plays. Only their name is stored, and players on other teams see their first name and last initial.',
      );
      accept()?.click();
      await flush();
      expect(text(page.querySelector('#participant-error'))).toBe('Choose a minor.');
      expect(document.activeElement).toBe(radioOf(page, LILY));
      expect(convex.calls).toEqual([]);
    });

    it('both choices send the saved minor by id, and the accepted view names both', async () => {
      const { page, flush, accept, call } = await ready();
      checkbox(page, 'join-minor').click();
      await flush();
      radioOf(page, LILY)!.click();
      await flush();
      accept()?.click();
      await flush();
      expect(call()?.args).toEqual({ token: TOKEN, joinSelf: true, minorId: LILY.minorId });
      call()?.resolve({ ...JOINED, minorName: 'Lily Park' });
      await flush();
      expect(text(page.querySelector('h1'))).toBe('You’re on Sand Sharks');
      expect(text(page.querySelector('main p'))).toBe(
        'You and Lily Park are on the roster for Summer 2027. Tasha Greene is the captain.',
      );
    });

    it('a new minor is saved first, then joins; a refusal keeps them saved and chosen', async () => {
      const { page, flush, accept, convex } = await ready();
      convex.answerEvery(LIST_MINORS, []);
      checkbox(page, 'join-minor').click();
      await flush();
      expect(chosenPerson(page)).toBe('new');
      accept()?.click();
      await flush();
      expect(text(page.querySelector('#minor-name-error'))).toBe('Enter the minor’s name.');
      expect(convex.calls).toEqual([]);

      typeMinorName(page, '  Lily   Park ');
      await flush();
      accept()?.click();
      await flush();
      expect(convex.calls.map(({ name, args }) => [name, args])).toEqual([
        [SAVE_MINOR, { name: 'Lily Park' }],
      ]);
      convex.calls[0].resolve(LILY);
      await flush();
      const sent = [ACCEPT, { token: TOKEN, joinSelf: true, minorId: LILY.minorId }];
      expect(convex.calls.slice(1).map(({ name, args }) => [name, args])).toEqual([sent]);
      convex.calls[1].reject(new ConvexError({ code: 'teamFull', message: 'The team is full.' }));
      await flush();
      expect(document.activeElement).toBe(page.querySelector('[role="alert"]'));
      expect(chosenPerson(page)).toBe(LILY.minorId);
      accept()?.click();
      await flush();
      expect(convex.calls.slice(2).map(({ name, args }) => [name, args])).toEqual([sent]);
    });

    it('unticked again, the minor is not sent, and the choice is kept for the next tick', async () => {
      const { page, flush, accept, call } = await ready();
      checkbox(page, 'join-minor').click();
      await flush();
      radioOf(page, THEO)!.click();
      await flush();
      checkbox(page, 'join-minor').click();
      await flush();
      expect(picker(page)).toBeNull();
      checkbox(page, 'join-minor').click();
      await flush();
      expect(chosenPerson(page)).toBe(THEO.minorId);
      checkbox(page, 'join-minor').click();
      await flush();
      accept()?.click();
      await flush();
      expect(call()?.args).toEqual({ token: TOKEN, joinSelf: true });
    });

    it('while the saved minors load, a press with a minor sends nothing; without one it joins', async () => {
      const { page, flush, accept, convex, call } = await ready();
      convex.stopAnswering(LIST_MINORS);
      checkbox(page, 'join-minor').click();
      await flush();
      expect(page.querySelector('[data-testid="person-skeleton"]')).not.toBeNull();
      expect(accept()?.getAttribute('aria-disabled')).toBe('true');
      accept()?.click();
      await flush();
      expect(convex.calls).toEqual([]);
      checkbox(page, 'join-minor').click();
      await flush();
      accept()?.click();
      await flush();
      expect(call()?.args).toEqual({ token: TOKEN, joinSelf: true });
    });

    it('when the saved minors fail to load, says so with Try again, and a press goes there', async () => {
      const { page, flush, accept, convex, sub } = await ready();
      convex.stopAnswering(LIST_MINORS);
      checkbox(page, 'join-minor').click();
      await flush();
      sub(LIST_MINORS)!.fail(new Error('Server Error'));
      await flush();
      const alert = picker(page)!.querySelector('[role="alert"]')!;
      expect(text(alert)).toContain('Your minors could not be loaded.');
      expect(alert.querySelector('a')!.getAttribute('href')).toBe('/teams/join');
      accept()?.click();
      await flush();
      expect(document.activeElement).toBe(alert);
      expect(convex.calls).toEqual([]);
    });

    describe('the field markup the helm directives draw', () => {
      const choice = (id: string, invalid: boolean) => [
        {
          ...fieldShape(false, 'horizontal'),
          attributes: {
            ...fieldShape(false, 'horizontal').attributes,
            ...(invalid ? { 'data-matches-spartan-invalid': 'true' } : {}),
          },
        },
        shapeOf('field-content'),
        shapeOf('field-label', { for: id }),
        shapeOf('field-description', { id: `${id}-description` }),
      ];

      const shapes = (state: { choices?: boolean }) => [
        shapeOf(
          'field-set',
          {
            id: 'choices',
            'aria-describedby': state.choices
              ? 'choices-description choices-error'
              : 'choices-description',
            ...(state.choices ? { 'data-invalid': 'true' } : {}),
          },
          'mt-4',
        ),
        shapeOf(
          'field-legend',
          { 'data-variant': 'label' },
          state.choices ? 'text-destructive' : '',
        ),
        shapeOf('field-description', { id: 'choices-description' }, '-mt-1.5'),
        ...choice('join-self', !!state.choices),
        ...choice('join-minor', !!state.choices),
        ...(state.choices ? [shapeOf('field-error', { id: 'choices-error' })] : []),
      ];

      const form = (page: HTMLElement) =>
        page.querySelector('form[aria-label="Accept the invite"]')!;

      it('draws the same elements, class sets, and attributes with the defaults', async () => {
        const { page } = await ready();
        expect(formShapes(form(page))).toEqual(shapes({}));
      });

      it('marks both choices and the group invalid when none is chosen', async () => {
        const { page, flush, accept } = await ready();
        checkbox(page, 'join-self').click();
        await flush();
        accept()?.click();
        await flush();
        expect(formShapes(form(page))).toEqual(shapes({ choices: true }));
      });
    });
  });

  describe('refusals', () => {
    async function refuse(failure: Error) {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(INVITE);
      await ctx.signIn();
      ctx.accept()?.click();
      await ctx.flush();
      ctx.call()?.reject(failure);
      await ctx.flush();
      return ctx;
    }
    const alertOf = (page: HTMLElement) => {
      const alert = page.querySelector('[role="alert"]');
      return {
        alert,
        title: text(alert?.querySelector('[data-slot="alert-title"]')),
        description: text(alert?.querySelector('[data-slot="alert-description"]')),
      };
    };

    it('a different email: a neutral alert takes focus, and "Sign in with a different account" signs out to /sign-in?returnTo=/teams/join, keeping the token', async () => {
      const { page, flush, auth } = await refuse(new ConvexError({ code: 'emailMismatch' }));
      const { alert, title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'This invite was sent to a different email address.',
        'Sign in with that address to accept it.',
      ]);
      expect(alert?.className).not.toContain('text-destructive');
      expect(document.activeElement).toBe(alert);
      expect([...page.querySelectorAll('button')].map((b) => text(b))).toEqual([
        'Sign in with a different account',
      ]);
      page.querySelector('button')?.click();
      await flush();
      await flush();
      expect(auth.signOuts).toBe(1);
      expect(TestBed.inject(Router).url).toBe('/sign-in?returnTo=%2Fteams%2Fjoin');
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    it('already on this team: a neutral alert and a link to the team page, no Accept, and the token deleted', async () => {
      const { page } = await refuse(
        new ConvexError({ code: 'alreadyOnTeam', teamName: 'Sand Sharks', teamId: 'team123' }),
      );
      const { alert, title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'You’re already on Sand Sharks.',
        'This invite can’t add you twice.',
      ]);
      expect(alert?.className).not.toContain('text-destructive');
      expect(document.activeElement).toBe(alert);
      expect(page.querySelector('button')).toBeNull();
      expect(links(page)).toEqual([['Go to Sand Sharks', '/app/teams/team123']]);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBeNull();
    });

    it('a waitlisted captain: names the waiting team and its position, no form, and a link to the account', async () => {
      const { page } = await refuse(
        new ConvexError({
          code: 'onWaitlist',
          teamName: 'Late Lobsters',
          position: 2,
          message: "You're on the waitlist with Late Lobsters in this season.",
        }),
      );
      const { alert, title, description } = alertOf(page);
      expect(alert?.getAttribute('role')).toBe('alert');
      expect([title, description]).toEqual([
        'You’re on the waitlist with Late Lobsters in this season.',
        'Late Lobsters is at position 2. While it waits, you can’t join another team in this season or add a minor to one. Leaving the waitlist isn’t possible yet.',
      ]);
      expect(document.activeElement).toBe(alert);
      expect(page.querySelector('form[aria-label="Accept the invite"]')).toBeNull();
      expect(page.querySelector('button')).toBeNull();
      expect(links(page)).toEqual([['Go to your account', '/app']]);
    });

    it('on another team in the season: names that team, disables "Join the roster myself", offers the minor, and keeps the token', async () => {
      const { page } = await refuse(
        new ConvexError({
          code: 'alreadyOnAnotherTeam',
          teamName: 'Net Results',
          message: 'Already on Net Results in this season.',
        }),
      );
      const { title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'You’re already on Net Results in this season.',
        'Each person plays on one team per season, so you can’t join Sand Sharks yourself. You can still add a minor you’re responsible for.',
      ]);
      expectSelfBlocked(page, 'Not available: you’re on Net Results in this season.');
      expect(links(page)).toEqual([]);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    it('a waiting free agent of the season: says an organizer places them, disables "Join the roster myself", and offers the minor', async () => {
      const { page } = await refuse(
        new ConvexError({
          code: 'waitingFreeAgent',
          message:
            "You're registered as a free agent in this season. An organizer places free agents on teams.",
        }),
      );
      const { title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'You’re registered as a free agent in this season.',
        'Organizers place free agents on teams. Ask an organizer of Sunday Reverse Coed 4s to place you on Sand Sharks. You can still add a minor you’re responsible for.',
      ]);
      expectSelfBlocked(page, 'Not available: an organizer places free agents.');
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    it('a full team: says nothing was added, keeps the form and both choices, and keeps the invite', async () => {
      const { page, accept } = await refuse(
        new ConvexError({ code: 'teamFull', message: 'The team is full.' }),
      );
      const { title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'Sand Sharks is full.',
        'Nobody joined the team. If you chose two entries, there may be room for one; otherwise ask the captain whether a place opens.',
      ]);
      expect(page.querySelector('[role="alert"] ng-icon')?.innerHTML).toContain(
        '<circle cx="9" cy="7" r="4"',
      );
      expect(document.activeElement).toBe(page.querySelector('[role="alert"]'));
      expect(checkbox(page, 'join-self').getAttribute('aria-checked')).toBe('true');
      expect(checkbox(page, 'join-self').disabled).toBe(false);
      expect(accept()).not.toBeNull();
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    it('after the one-team refusal, a minor alone is sent and accepted', async () => {
      const { page, flush, convex, accept } = await refuse(
        new ConvexError({ code: 'alreadyOnAnotherTeam', teamName: 'Net Results' }),
      );
      radioOf(page, LILY)!.click();
      await flush();
      accept()?.click();
      await flush();
      const calls = convex.calls.filter((c) => c.name === ACCEPT);
      expect(calls[1]?.args).toEqual({ token: TOKEN, joinSelf: false, minorId: LILY.minorId });
      calls[1]?.resolve({ ...JOINED, joinedSelf: false, minorName: 'Lily Park' });
      await flush();
      expect(text(page.querySelector('h1'))).toBe('Lily Park is on Sand Sharks');
      expect(text(page.querySelector('main p'))).toBe(
        'Lily Park is on the roster for Summer 2027. Tasha Greene is the captain.',
      );
    });

    it('a minor already in the season: the error under the choice names the minor in bold and the team, with focus on it', async () => {
      const ctx = await open({ signedIn: true });
      await ctx.emitInvite(INVITE);
      await ctx.signIn();
      checkbox(ctx.page, 'join-minor').click();
      await ctx.flush();
      radioOf(ctx.page, THEO)!.click();
      await ctx.flush();
      ctx.accept()?.click();
      await ctx.flush();
      ctx.call()?.reject(
        new ConvexError({
          field: 'minorName',
          code: 'minorInSeason',
          minorName: 'Theo Bell',
          teamName: 'Block Party',
          message: 'Theo Bell is already on Block Party in this season.',
        }),
      );
      await ctx.flush();
      const error = ctx.page.querySelector('#participant-error');
      expect(text(error)).toBe('Theo Bell is already on Block Party in this season.');
      expect(text(error?.querySelector('strong'))).toBe('Theo Bell');
      expect(document.activeElement).toBe(radioOf(ctx.page, THEO));
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    it('the invite became invalid: the invalid view, and the token is deleted', async () => {
      const { page } = await refuse(new ConvexError({ code: 'invalid' }));
      expect(text(page.querySelector('h1'))).toBe('This invite link can’t be used');
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBeNull();
    });

    it('an unexpected error: a destructive alert takes focus, and Accept invite stays for a retry', async () => {
      const { page, accept, flush, convex } = await refuse(new Error('boom'));
      const { alert, title, description } = alertOf(page);
      expect([title, description]).toEqual([
        'The invite could not be accepted.',
        'Check your connection and try again.',
      ]);
      expect(alert?.className).toContain('text-destructive');
      expect(document.activeElement).toBe(alert);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
      accept()?.click();
      await flush();
      expect(convex.calls.filter((c) => c.name === ACCEPT)).toHaveLength(2);
      expect(page.querySelector('[role="alert"]')).toBeNull();
    });

    it('offline after the press: the offline alert, and Accept invite stays', async () => {
      const { page, accept } = await refuse(new ConvexOfflineError());
      expect(text(page.querySelector('[role="alert"] [data-slot="alert-title"]'))).toBe(
        "You're offline. Nothing was sent.",
      );
      expect(accept()).toBeDefined();
    });

    it('offline before the press: a press shows the offline alert and sends nothing', async () => {
      const { page, accept, emitInvite, signIn, flush, convex } = await open({ signedIn: true });
      await emitInvite(INVITE);
      await signIn();
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await flush();
      expect(accept()?.getAttribute('aria-disabled')).toBe('true');
      accept()?.click();
      await flush();
      expect(convex.calls.filter((c) => c.name === ACCEPT)).toEqual([]);
      expect(document.activeElement).toBe(page.querySelector('[role="alert"]'));
    });

    it('a roster refusal link opened again clears the stored token again', async () => {
      const { flush, harness } = await refuse(
        new ConvexError({ code: 'alreadyOnTeam', teamName: 'Sand Sharks', teamId: 'team123' }),
      );
      await harness.navigateByUrl(`/teams/join#${TOKEN}`);
      await flush();
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBeNull();
    });
  });

  describe('the invite could not be loaded', () => {
    it('shows the temporarily-unavailable view with a Try again link back to the page', async () => {
      const { page, flush, sub } = await open();
      await flush();
      sub(GET_BY_TOKEN)?.fail(new Error('down'));
      await flush();
      expect(text(page.querySelector('h1'))).toBe('This page is temporarily unavailable');
      const retry = [...page.querySelectorAll('main a')].find((a) => text(a) === 'Try again');
      expect(retry?.getAttribute('href')).toBe('/teams/join');
    });
  });
});
