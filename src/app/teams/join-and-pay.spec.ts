import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../core/data/convex';
import { TEAM_INVITE_TOKEN_KEY } from '../invites/invite-token-store';
import { chosenPerson } from '../minors/testing/saved-minors';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED } from '../organizations/admin/testing/payments-harness';
import { expectPendingSpinner } from '../ui/testing/spinner';
import {
  ACCEPT,
  CHECKOUT,
  COVERED,
  FEE_SHOWN,
  FREE,
  JOINED_BOTH,
  JOINED_MINOR,
  JOINED_SELF,
  LEO_SAVED,
  NOT_CONFIGURED,
  openJoin,
  PRICED,
  START,
  TEAM_PAYING,
  TOKEN,
  UNAVAILABLE,
} from './testing/join-pay-harness';
import { MINOR_ENTRY, OWN_ENTRY } from './testing/player-price-harness';

const REFUSED =
  "Gulf Coast Sport & Social isn't taking payments right now, so you can't join this team. Your invite is still open. Try this link again later.";
const WAIT = "Your team's payment is in progress. Pay once it's done.";
const IS_COVERED =
  'Your team has a place ready. Pay the $30.00 player price from the team page once Gulf Coast Sport & Social takes payments.';
const ONE_PLACE = 'One place is free right now. Choose yourself or your minor.';
const TWO_COVERED = {
  ...COVERED,
  playerPayment: { ...COVERED.playerPayment!, freePrepaidSlots: 2 },
};
const unavailable = () =>
  new ConvexError({
    code: 'payments_unavailable',
    organizationName: 'Gulf Coast Sport & Social',
  });

describe('joining a team in a season with a player price', () => {
  let o: Awaited<ReturnType<typeof openJoin>>;

  const label = () => text(o.submitButton());
  const form = () => o.page.querySelector('main form');
  const progress = () => text(form()?.querySelector(':scope > p[role="status"]'));
  const notes = () => {
    const id = o.submitButton()!.getAttribute('aria-describedby');
    if (id === null) return [];
    return [...document.getElementById(id)!.children].map((line) => text(line));
  };
  const notice = () => o.page.querySelector<HTMLElement>('main [data-slot="alert"]');
  const details = () => [...o.page.querySelectorAll('dl > div')].map((row) => text(row));
  const router = () => TestBed.inject(Router);

  afterEach(() => vi.restoreAllMocks());

  describe('while the organization takes payments', () => {
    it('names the price in the invite and on the button, and no fee the organization absorbs', async () => {
      o = await openJoin(PRICED);
      expect(details()).toContain('Player price $60.00');
      expect(label()).toBe('Join and pay $60.00');
      expect(notes()).toEqual([]);
    });

    it('a fee shown to the payer is in the amount and named under it', async () => {
      o = await openJoin(FEE_SHOWN);
      expect(label()).toBe('Join and pay $63.00');
      expect(notes()).toEqual(['Includes a $3.00 platform fee.']);
    });

    it('one press joins the team, then opens the Checkout in place of the page', async () => {
      o = await openJoin(PRICED);
      const navigate = vi.spyOn(router(), 'navigateByUrl');
      await o.press();
      expect(o.callsOf(ACCEPT).map(({ args }) => args)).toEqual([{ token: TOKEN, joinSelf: true }]);
      expect(o.callsOf(START)).toEqual([]);
      expect(label()).toBe('Joining…');
      expect(progress()).toBe('Joining the team.');
      expect(o.submitButton()!.getAttribute('aria-disabled')).toBe('true');

      await o.joins();
      expect(o.callsOf(START).map(({ kind, args }) => [kind, args])).toEqual([
        ['action', { kind: 'player', rosterEntryId: OWN_ENTRY }],
      ]);
      expect(label()).toBe('Opening checkout…');
      expect(progress()).toBe('Opening checkout.');
      expect(o.submitButton()!.getAttribute('aria-disabled')).toBe('true');
      expectPendingSpinner(o.submitButton());
      expect(document.activeElement).toBe(o.submitButton());

      o.callsOf(START)[0].resolve({ url: CHECKOUT });
      await o.flush();
      expect(o.replaced).toEqual([CHECKOUT]);
      expect(o.loaded).toEqual([]);
      expect(navigate).not.toHaveBeenCalled();
      expect(label()).toBe('Opening checkout…');
    });

    it('a tournament’s player price is named and paid the same way', async () => {
      o = await openJoin({
        ...PRICED,
        tournamentName: 'Gulf Coast Beach Open',
        tournamentSlug: 'gulf-coast-beach-open',
      });
      expect(details()).toContain('Player price $60.00');
      expect(label()).toBe('Join and pay $60.00');
      await o.press();
      await o.joins();
      expect(o.callsOf(START).map(({ args }) => args)).toEqual([
        { kind: 'player', rosterEntryId: OWN_ENTRY },
      ]);
    });

    it('sends nothing more for a press during either step', async () => {
      o = await openJoin(PRICED);
      await o.press();
      await o.press();
      await o.joins();
      await o.press();
      o.callsOf(START)[0].resolve({ url: CHECKOUT });
      await o.flush();
      await o.press();
      expect(o.convex.calls.map(({ name }) => name)).toEqual([ACCEPT, START]);
      expect(o.replaced).toEqual([CHECKOUT]);
    });

    it('someone who joins with a minor pays for themself, and is told where to pay for the minor', async () => {
      o = await openJoin(FEE_SHOWN);
      await o.choose({ minor: null });
      expect(notes()).toEqual([
        'Includes a $3.00 platform fee.',
        'You pay for yourself now and for your minor from the team page.',
      ]);
      TestBed.resetTestingModule();
      o = await openJoin(PRICED);
      await o.choose({ minor: LEO_SAVED });
      expect(notes()).toEqual(['You pay for yourself now and for Leo Ray from the team page.']);
      expect(label()).toBe('Join and pay $60.00');
      await o.press();
      await o.joins(JOINED_BOTH);
      expect(o.callsOf(START).map(({ args }) => args)).toEqual([
        { kind: 'player', rosterEntryId: OWN_ENTRY },
      ]);
    });

    it('someone who adds only a minor pays for the minor', async () => {
      o = await openJoin(PRICED);
      await o.choose({ self: false, minor: LEO_SAVED });
      expect(notes()).toEqual([]);
      await o.press();
      await o.joins(JOINED_MINOR);
      expect(o.callsOf(START).map(({ args }) => args)).toEqual([
        { kind: 'player', rosterEntryId: MINOR_ENTRY },
      ]);
    });

    it.each([
      { reason: 'a failure', error: new Error('Connection lost while action was in flight') },
      { reason: 'the connection dropped', error: new ConvexOfflineError() },
      { reason: 'a refusal', error: new ConvexError({ code: 'payment_in_progress' }) },
    ])(
      'goes to the team page to pay there when Checkout does not open: $reason',
      async ({ error }) => {
        o = await openJoin(PRICED);
        const navigate = vi.spyOn(router(), 'navigateByUrl');
        await o.press();
        await o.joins();
        o.callsOf(START)[0].reject(error);
        await o.flush();
        const teamPage = `/app/teams/team_sharks?playerPayment=not_opened&entry=${OWN_ENTRY}`;
        expect(navigate.mock.calls).toEqual([[teamPage, { replaceUrl: true }]]);
        expect(router().url).toBe(teamPage);
        expect(o.replaced).toEqual([]);
      },
    );

    it('leaves a player who went to another page there', async () => {
      o = await openJoin(PRICED);
      await o.press();
      await o.joins();
      await router().navigateByUrl('/app');
      o.callsOf(START)[0].resolve({ url: CHECKOUT });
      await o.flush();
      expect(o.replaced).toEqual([]);
      expect(router().url).toBe('/app');
    });

    it.each([
      { code: 'invalid', says: 'This invite link can’t be used' },
      { code: 'teamFull', says: 'Sand Sharks is full.' },
      { code: 'alreadyOnAnotherTeam', says: 'You’re already on' },
    ])('an invite refused $code opens no Checkout', async ({ code, says }) => {
      o = await openJoin(PRICED);
      await o.press();
      o.callsOf(ACCEPT)[0].reject(new ConvexError({ code }));
      await o.flush();
      expect(text(o.page)).toContain(says);
      expect(o.callsOf(START)).toEqual([]);
    });

    it('a press on "Accept invite" pays nothing, even when payments open meanwhile', async () => {
      o = await openJoin(NOT_CONFIGURED);
      await o.press();
      await o.answer(PRICED);
      expect(label()).toBe('Accepting…');
      await o.joins();
      expect(o.callsOf(START)).toEqual([]);
      expect(text(o.page.querySelector('h1'))).toBe('You’re on Sand Sharks');
    });

    it('names the simulation above the button only where payments are simulated', async () => {
      o = await openJoin(PRICED, { simulated: true });
      expect(text(form())).toContain('Simulated payments: no real Stripe account or money');
      TestBed.resetTestingModule();
      o = await openJoin(PRICED);
      expect(text(form())).not.toContain('Simulated');
      TestBed.resetTestingModule();
      o = await openJoin(FREE, { simulated: true });
      expect(text(form())).not.toContain('Simulated');
      expect(o.subscription(CONFIGURED)).toBeUndefined();
    });
  });

  it('while the team’s own payment is in progress, the press joins and pays nothing', async () => {
    o = await openJoin(TEAM_PAYING);
    expect(label()).toBe('Accept invite');
    expect(notes()).toEqual([WAIT]);
    await o.press();
    await o.joins();
    expect(o.convex.calls.map(({ name }) => name)).toEqual([ACCEPT]);
    expect(text(o.page.querySelector('h1'))).toBe('You’re on Sand Sharks');
  });

  describe('while the organization takes no payments', () => {
    it.each([{ signedIn: true }, { signedIn: false }])(
      'says so in place of the form and of signing in (signed in: $signedIn), and keeps the invite',
      async ({ signedIn }) => {
        o = await openJoin(UNAVAILABLE, { signedIn });
        expect(text(notice())).toBe(REFUSED);
        expect(notice()!.getAttribute('role')).toBe('status');
        expect(form()).toBeNull();
        expect(
          [...o.page.querySelectorAll('main a')].map((link) => [
            text(link),
            link.getAttribute('href'),
          ]),
        ).toEqual([['Go to the home page', '/']]);
        expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
      },
    );

    it('a refusal after the page loaded shows the same notice, whose alert takes focus', async () => {
      o = await openJoin(PRICED);
      await o.press();
      o.callsOf(ACCEPT)[0].reject(unavailable());
      await o.flush();
      expect(text(notice())).toBe(REFUSED);
      expect(notice()!.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(notice());
      expect(form()).toBeNull();
      expect(o.callsOf(START)).toEqual([]);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);
    });

    describe('refused before the invite says that the paid place is gone', () => {
      const FAILED = 'The invite could not be accepted.';
      const alert = () => form()!.querySelector<HTMLElement>('app-invite-alert [role="alert"]');
      const refusedFirst = async () => {
        await o.press();
        o.callsOf(ACCEPT)[0].reject(unavailable());
        await o.flush();
      };

      it('one person on the last place reads a focused alert, then the notice', async () => {
        o = await openJoin(COVERED);
        await refusedFirst();
        expect(text(alert()!.querySelector('[data-slot="alert-title"]'))).toBe(FAILED);
        expect(document.activeElement).toBe(alert());
        expect(label()).toBe('Accept invite');

        await o.answer(UNAVAILABLE);
        expect(form()).toBeNull();
        expect(text(notice())).toBe(REFUSED);
        expect(document.activeElement).toBe(notice());
      });

      it('a person and their minor on two places read it too, and the next press says one is left', async () => {
        o = await openJoin(TWO_COVERED);
        await o.choose({ minor: LEO_SAVED });
        await refusedFirst();
        expect(text(alert()!.querySelector('[data-slot="alert-title"]'))).toBe(FAILED);
        expect(document.activeElement).toBe(alert());
        expect(o.page.querySelector('#choices-error')).toBeNull();

        await o.answer(COVERED);
        expect(text(alert()!.querySelector('[data-slot="alert-title"]'))).toBe(FAILED);
        expect(document.activeElement).toBe(alert());
        await o.press();
        expect(o.callsOf(ACCEPT)).toHaveLength(1);
        expect(text(o.page.querySelector('#choices-error'))).toBe(ONE_PLACE);
        expect(alert()).toBeNull();
        expect(document.activeElement).toBe(o.page.querySelector('#join-self'));
      });

      it('the alert goes with the next press', async () => {
        o = await openJoin(COVERED);
        await refusedFirst();
        await o.press();
        expect(o.callsOf(ACCEPT)).toHaveLength(2);
        expect(alert()).toBeNull();
      });
    });

    it('a place that is already paid for can still be taken', async () => {
      o = await openJoin(COVERED);
      expect(label()).toBe('Accept invite');
      expect(notes()).toEqual([IS_COVERED]);
      await o.press();
      await o.joins();
      expect(o.convex.calls.map(({ name }) => name)).toEqual([ACCEPT]);
    });

    it('one such place is not enough for a person and their minor', async () => {
      o = await openJoin(COVERED);
      await o.choose({ minor: LEO_SAVED });
      await o.press();
      expect(o.convex.calls).toEqual([]);
      expect(text(o.page.querySelector('#choices-error'))).toBe(ONE_PLACE);
      expect(o.page.querySelector('#choices')!.getAttribute('aria-describedby')).toContain(
        'choices-error',
      );
      expect(document.activeElement).toBe(o.page.querySelector('#join-self'));
      await o.choose({ self: false });
      expect(o.page.querySelector('#choices-error')).toBeNull();
      await o.press();
      expect(o.callsOf(ACCEPT).map(({ args }) => args)).toEqual([
        { token: TOKEN, joinSelf: false, minorId: LEO_SAVED.minorId },
      ]);
    });

    it('two such places are enough for both, unless one is taken as they press', async () => {
      o = await openJoin(TWO_COVERED);
      await o.choose({ minor: LEO_SAVED });
      await o.press();
      await o.answer(COVERED);
      o.callsOf(ACCEPT)[0].reject(unavailable());
      await o.flush();
      expect(text(o.page.querySelector('#choices-error'))).toBe(ONE_PLACE);
      expect(document.activeElement).toBe(o.page.querySelector('#join-self'));
    });
  });

  it.each([
    { name: 'where payments are not configured', invite: NOT_CONFIGURED },
    { name: 'with no player price', invite: FREE },
  ])('$name, the press joins and nothing is paid', async ({ invite }) => {
    o = await openJoin(invite);
    expect(label()).toBe('Accept invite');
    expect(notes()).toEqual([]);
    await o.press();
    expect(label()).toBe('Accepting…');
    expect(progress()).toBe('Accepting the invite.');
    await o.joins(JOINED_SELF);
    expect(o.callsOf(START)).toEqual([]);
    expect(document.activeElement).toBe(o.page.querySelector('h1'));
  });
});

describe('joining a team while billed additions are paused', () => {
  const TOURNAMENT_INVITE = { ...FREE, tournamentName: 'Beach Open', tournamentSlug: 'beach-open' };

  it.each([
    { playsIn: 'season', invite: FREE, code: 'platform_bill_past_due' },
    { playsIn: 'tournament', invite: TOURNAMENT_INVITE, code: 'platform_bill_past_due' },
    { playsIn: 'season', invite: FREE, code: 'stripe_disconnected' },
    { playsIn: 'tournament', invite: TOURNAMENT_INVITE, code: 'stripe_disconnected' },
    { playsIn: 'season', invite: FREE, code: 'billed_fee_cap' },
    { playsIn: 'tournament', invite: TOURNAMENT_INVITE, code: 'billed_fee_cap' },
  ])(
    '$code: a refused $playsIn says who to ask, in a focused alert, and keeps the minor chosen',
    async ({ playsIn, invite, code }) => {
      const o = await openJoin(invite);
      await o.choose({ minor: LEO_SAVED });
      await o.press();
      o.callsOf(ACCEPT)[0].reject(new ConvexError({ code }));
      await o.flush();
      const alert = () => o.page.querySelector<HTMLElement>('main form [role="alert"]');
      expect(text(alert()!.querySelector('[data-slot="alert-title"]'))).toBe(
        `Joining this ${playsIn} is paused.`,
      );
      expect(text(alert()!.querySelector('[data-slot="alert-description"]'))).toBe(
        'Ask the organizer.',
      );
      expect(document.activeElement).toBe(alert());
      expect(chosenPerson(o.page)).toBe(LEO_SAVED.minorId);
      expect(sessionStorage.getItem(TEAM_INVITE_TOKEN_KEY)).toBe(TOKEN);

      await o.press();
      expect(alert()).toBeNull();
      expect(o.callsOf(ACCEPT).map(({ args }) => args)).toEqual(
        Array(2).fill({ token: TOKEN, joinSelf: true, minorId: LEO_SAVED.minorId }),
      );
      await o.joins(JOINED_BOTH);
      expect(text(o.page.querySelector('h1'))).toBe('You’re on Sand Sharks');
    },
  );
});
