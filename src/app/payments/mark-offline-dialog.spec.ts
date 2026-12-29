import { TestBed } from '@angular/core/testing';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../convex/_generated/dataModel';
import { ConvexOfflineError } from '../core/data/convex';
import { text } from '../organizations/admin/testing/admin-harness';
import {
  expectFeeLimitAlert,
  FEE_LIMIT_LINE,
  FEE_LIMIT_READERS,
  feeLimit,
  overFeeLimitRefusal,
} from '../organizations/admin/testing/over-fee-limit';
import { expectPastDueAlert, pastDueRefusal } from '../organizations/admin/testing/billing-pauses';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { expectPendingSpinner } from '../ui/testing/spinner';
import { SUPPORT_CONTACT } from '../verify-email/support-contact';
import type { MarkOfflineTarget } from './mark-offline-text';
import { openMarkOffline } from './testing/mark-offline-harness';
import {
  ADMIN,
  MANAGER,
  MARK_OFFLINE,
  OFFLINE_QUOTE,
  offlineQuote,
  OWNER,
  refusedQuote,
  type OfflineQuote,
} from './testing/offline-quote';

const TEAM: MarkOfflineTarget = {
  kind: 'team',
  teamId: 'team_sharks' as Id<'teams'>,
  name: 'Sand Sharks',
};
const PLAYER: MarkOfflineTarget = {
  kind: 'player',
  rosterEntryId: 're_1' as Id<'rosterEntries'>,
  name: 'Tasha Greene',
};

const FREE_AGENT: MarkOfflineTarget = {
  kind: 'free_agent',
  freeAgentId: 'fa_1' as Id<'freeAgents'>,
  name: 'Tasha Greene',
};

const MAYA = { kind: 'registration', name: 'Maya R.' } as const;
const SESSION: MarkOfflineTarget = {
  ...{ ...MAYA, place: 'session' },
  registration: { campRegistrationId: 'cr_1' as Id<'campRegistrations'> },
};
const SERIES: MarkOfflineTarget = {
  ...{ ...MAYA, place: 'series' },
  registration: { trainingRegistrationId: 'tr_1' as Id<'trainingRegistrations'> },
};
const CLASS: MarkOfflineTarget = { ...SERIES, place: 'class' };

const mayaQuote = (priceCents: number, feeCents: number) =>
  offlineQuote({ name: 'Maya R.', priceCents, feeCents });
const TEAM_QUOTE = offlineQuote({ name: 'Sand Sharks', priceCents: 40_000, feeCents: 2_000 });
const PLAYER_QUOTE = offlineQuote({ name: 'Tasha Greene', priceCents: 6_000, feeCents: 300 });
const PAYMENTS_PATH = '/app/organizations/gulf-coast-sport-social/payments';
const PAST_DUE = "Your organization's platform bill is past due.";
const ASK_AN_OWNER = 'Ask an owner to pay it.';
/** A mark needs a Stripe account first, so its reader is never told to set one up. */
const UNCONFIRMED_BECAUSE =
  'because its Stripe account is disconnected. Contact support to settle it.';
const VIEWERS = { owner: OWNER, admin: ADMIN, assigned: MANAGER };
const PAST_DUE_READERS = [
  { reader: 'an owner', viewer: OWNER },
  { reader: 'an admin', viewer: ADMIN },
  { reader: 'a manager', viewer: MANAGER },
];
const MARK_READERS = FEE_LIMIT_READERS.filter(({ lift }) => lift?.by !== 'set_up_stripe');
const NOT_MARKED = "It wasn't marked.";
const NOTHING_MARKED = 'Nothing was marked. Try again when you’re connected.';

describe('MarkOfflineDialog', () => {
  let o: Awaited<ReturnType<typeof openMarkOffline>>;

  const box = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const status = () => text(box()!.querySelector('[role="status"]'));
  const alert = () => box()!.querySelector<HTMLElement>('[data-slot="alert"]');
  const button = (name: string) =>
    [...box()!.querySelectorAll<HTMLButtonElement>('button')].find(
      (candidate) => text(candidate) === name,
    );
  const mark = () => button('Mark paid offline');
  const calls = () => o.convex.calls.map((call) => [call.name, call.args]);

  async function open(target: MarkOfflineTarget, quote?: OfflineQuote) {
    o = await openMarkOffline(target, quote);
  }

  async function press(name = 'Mark paid offline') {
    button(name)!.focus();
    button(name)!.click();
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  describe('the question', () => {
    it.each([
      {
        target: TEAM,
        quote: TEAM_QUOTE,
        args: { teamId: 'team_sharks' },
        heading: 'Mark Sand Sharks paid offline?',
        condition:
          'Mark it only once the team has paid the $400.00 team price outside Omni League.',
        fee: "$20.00 is added to your organization's next platform bill. This can't be undone.",
      },
      {
        target: PLAYER,
        quote: PLAYER_QUOTE,
        args: { rosterEntryId: 're_1' },
        heading: 'Mark Tasha Greene paid offline?',
        condition:
          'Mark it only once Tasha Greene has paid the $60.00 player price outside Omni League.',
        fee: "$3.00 is added to your organization's next platform bill. This can't be undone.",
      },
      {
        target: FREE_AGENT,
        quote: PLAYER_QUOTE,
        args: { freeAgentId: 'fa_1' },
        heading: 'Mark Tasha Greene paid offline?',
        condition:
          'Mark it only once Tasha Greene has paid the $60.00 player price outside Omni League.',
        fee: "$3.00 is added to your organization's next platform bill. This can't be undone.",
      },
      {
        target: SESSION,
        quote: mayaQuote(15_000, 750),
        args: { campRegistrationId: 'cr_1' },
        heading: 'Mark Maya R. paid offline?',
        condition:
          'Mark it only once Maya R. has paid the $150.00 session price outside Omni League.',
        fee: "$7.50 is added to your organization's next platform bill. This can't be undone.",
      },
      {
        target: SERIES,
        quote: mayaQuote(10_000, 500),
        args: { trainingRegistrationId: 'tr_1' },
        heading: 'Mark Maya R. paid offline?',
        condition:
          'Mark it only once Maya R. has paid the $100.00 due for the series outside Omni League.',
        fee: "$5.00 is added to your organization's next platform bill. This can't be undone.",
      },
      {
        target: CLASS,
        quote: mayaQuote(2_000, 200),
        args: { trainingRegistrationId: 'tr_1' },
        heading: 'Mark Maya R. paid offline?',
        condition: 'Mark it only once Maya R. has paid the $20.00 class price outside Omni League.',
        fee: "$2.00 is added to your organization's next platform bill. This can't be undone.",
      },
    ])(
      'asks about a $target.kind with the price and the fee of the server',
      async ({ target, quote, args, heading, condition, fee }) => {
        await open(target, quote);
        expect(o.subscription(OFFLINE_QUOTE)!.args).toEqual(args);
        expect(text(box()!.querySelector('h2'))).toBe(heading);
        expect(text(box())).toContain(condition);
        expect(status()).toBe(fee);
        expect(mark()!.getAttribute('aria-disabled')).toBeNull();
        expect(document.activeElement).toBe(button('Cancel'));
        expect(calls()).toEqual([]);
      },
    );

    it('says when no platform fee is due', async () => {
      await open(TEAM, { ...TEAM_QUOTE, feeCents: 0 });
      expect(status()).toBe("No platform fee is due. This can't be undone.");
    });

    it('shows no amount while the fee loads, and a press marks nothing', async () => {
      await open(TEAM);
      expect(status()).toContain('Loading the fee…');
      expect(box()!.querySelector('[data-slot="skeleton"]')).not.toBeNull();
      expect(text(box())).toContain('the team has paid the team price outside');
      expect(mark()!.getAttribute('aria-disabled')).toBe('true');
      await press();
      expect(calls()).toEqual([]);
    });

    it.each([
      { target: SESSION, says: 'Maya R. has paid the session price outside' },
      { target: SERIES, says: 'Maya R. has paid the amount due for the series outside' },
      { target: CLASS, says: 'Maya R. has paid the class price outside' },
    ])('names what a $target.place costs before its price loads', async ({ target, says }) => {
      await open(target);
      expect(text(box())).toContain(says);
    });

    it('follows the fee as the season’s prices change', async () => {
      await open(TEAM, { ...TEAM_QUOTE, feeCents: 800 });
      expect(status()).toContain('$8.00');
      await o.answer({ ...TEAM_QUOTE, feeCents: 1_000 });
      expect(status()).toContain('$10.00');
    });

    it('asks nothing once it is closed', async () => {
      await open(TEAM, TEAM_QUOTE);
      await press('Cancel');
      expect(box()).toBeNull();
      expect(o.subscription(OFFLINE_QUOTE)).toBeUndefined();
      expect(o.outcomes).toEqual([{ target: TEAM, feeCents: null }]);
      expect(calls()).toEqual([]);
    });
  });

  describe('a fee that did not load', () => {
    it('says so, marks nothing, and asks again on Try again with focus kept in the dialog', async () => {
      await open(TEAM);
      o.subscription(OFFLINE_QUOTE)!.fail(new Error('Server Error: secret'));
      await o.flush();
      expect(text(alert())).toBe("The fee didn't load.");
      expect(mark()!.getAttribute('aria-disabled')).toBe('true');
      await press();
      expect(calls()).toEqual([]);

      await press('Try again');
      expect(button('Try again')).toBeUndefined();
      expect(document.activeElement).toBe(button('Cancel'));
      expect(status()).toContain('Loading the fee…');
      await o.answer(TEAM_QUOTE);
      expect(status()).toContain('$20.00');
      expect(mark()!.getAttribute('aria-disabled')).toBeNull();
    });
  });

  describe('a refusal', () => {
    it.each<{
      refusal: NonNullable<OfflineQuote['refusal']>;
      target: MarkOfflineTarget;
      says: string;
    }>([
      {
        refusal: { code: 'not_rostered' },
        target: PLAYER,
        says: 'Tasha Greene is no longer on the roster.',
      },
      {
        refusal: { code: 'not_waiting' },
        target: FREE_AGENT,
        says: 'Tasha Greene is already on a team.',
      },
      {
        refusal: { code: 'not_priced' },
        target: FREE_AGENT,
        says: 'This season has no player price.',
      },
      { refusal: { code: 'not_priced' }, target: TEAM, says: 'This season has no team price.' },
      { refusal: { code: 'not_priced' }, target: PLAYER, says: 'This season has no player price.' },
      { refusal: { code: 'not_priced' }, target: SESSION, says: 'This session has no price.' },
      { refusal: { code: 'not_priced' }, target: SERIES, says: 'This series has no price.' },
      { refusal: { code: 'already_paid' }, target: SERIES, says: 'Maya R. has already paid.' },
      { refusal: { code: 'already_paid' }, target: TEAM, says: 'Sand Sharks has already paid.' },
      {
        refusal: { code: 'payment_processing' },
        target: TEAM,
        says: "A bank payment for Sand Sharks is processing, so there's nothing to mark.",
      },
      {
        refusal: { code: 'payment_in_progress' },
        target: PLAYER,
        says: 'A checkout for Tasha Greene is open. Try again once it closes, within an hour.',
      },
      {
        refusal: { code: 'payment_in_progress', teamPayment: 'open' },
        target: PLAYER,
        says: "The team's checkout is open. Try again once it closes, within an hour.",
      },
      {
        refusal: { code: 'payment_in_progress', teamPayment: 'processing' },
        target: PLAYER,
        says: "The team's bank payment is processing. Try again once it finishes, which can take a few days.",
      },
      {
        refusal: { code: 'payment_in_progress', unconfirmed: true },
        target: TEAM,
        says: `A payment for Sand Sharks can't be confirmed, ${UNCONFIRMED_BECAUSE}`,
      },
      {
        refusal: { code: 'payment_processing', unconfirmed: true },
        target: SERIES,
        says: `A payment for Maya R. can't be confirmed, ${UNCONFIRMED_BECAUSE}`,
      },
      {
        refusal: { code: 'payment_in_progress', teamPayment: 'open', unconfirmed: true },
        target: PLAYER,
        says: `The team's payment can't be confirmed, ${UNCONFIRMED_BECAUSE}`,
      },
      {
        refusal: { code: 'billing_unavailable' },
        target: TEAM,
        says: "Your organization can't be billed until its Stripe account is set up. Ask an owner to finish it on the Payments page.",
      },
    ])(
      '$refusal.code of a $target.kind: gives the reason in place of the question, with only Cancel',
      async ({ refusal, target, says }) => {
        await open(target, refusedQuote(target.name, refusal));
        expect(status()).toBe(says);
        expect(mark()).toBeUndefined();
        expect(text(box())).not.toContain('outside Omni League');
        expect(box()!.querySelector('a')).toBeNull();
      },
    );

    it('gives the support address beside a payment that can’t be confirmed, and beside no other reason', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: SUPPORT_CONTACT, useValue: 'help@example.com' }],
      });
      await open(
        TEAM,
        refusedQuote('Sand Sharks', { code: 'payment_in_progress', unconfirmed: true }),
      );
      const link = () => box()!.querySelector('a');
      expect(link()?.getAttribute('href')).toBe('mailto:help@example.com');
      await o.answer(refusedQuote('Sand Sharks', { code: 'payment_in_progress' }));
      expect(link()).toBeNull();
    });

    it('links an owner to the Payments page when the organization cannot be billed', async () => {
      await open(TEAM, {
        ...refusedQuote('Sand Sharks', { code: 'billing_unavailable' }),
        viewer: OWNER,
      });
      expect(status()).toBe(
        "Your organization can't be billed until its Stripe account is set up.",
      );
      const link = box()!.querySelector('a')!;
      expect(text(link.closest('p'))).toBe('Finish it on the Payments page.');
      expect(link.getAttribute('href')).toBe('/app/organizations/gulf-coast-sport-social/payments');
    });

    it('sends an admin to an owner when the organization cannot be billed, with the link', async () => {
      await open(TEAM, {
        ...refusedQuote('Sand Sharks', { code: 'billing_unavailable' }),
        viewer: ADMIN,
      });
      expect(status()).toContain('Ask an owner');
      const link = box()!.querySelector('a')!;
      expect(text(link.closest('p'))).toBe('Go to Payments');
      expect(link.getAttribute('href')).toBe(PAYMENTS_PATH);
    });

    it.each(PAST_DUE_READERS)(
      'before a press, tells $reader who pays a past-due platform bill',
      async ({ viewer }) => {
        await open(TEAM, {
          ...refusedQuote('Sand Sharks', { code: 'platform_bill_past_due' }),
          viewer,
        });
        expect(status()).toBe(viewer.mayPay ? PAST_DUE : `${PAST_DUE} ${ASK_AN_OWNER}`);
        expect(mark()).toBeUndefined();
        expect(text(box())).not.toContain('outside Omni League');
        const link = box()!.querySelector('a');
        expect(link !== null).toBe(viewer.viewsPayments);
        if (link) {
          expect(text(link.closest('p'))).toBe(
            viewer.mayPay ? 'Pay it on the Payments page to continue.' : 'Go to Payments',
          );
          expect(link.getAttribute('href')).toBe(PAYMENTS_PATH);
        }
      },
    );

    it.each(MARK_READERS)(
      'before a press, tells $reader what lifts the billed fee cap',
      async ({ role, lift, says, linked }) => {
        await open(TEAM, {
          ...refusedQuote('Sand Sharks', {
            code: 'billed_fee_cap',
            ...(lift && { feeLimit: feeLimit(lift) }),
          }),
          viewer: VIEWERS[role],
        });
        const link = box()!.querySelector('a');
        const line = link ? ` ${text(link.closest('p'))}` : '';
        expect(`${status()}${line}`).toBe(says);
        expect(link?.getAttribute('href') ?? null).toBe(linked ? PAYMENTS_PATH : null);
        expect(mark()).toBeUndefined();
        expect(text(box())).not.toContain('outside Omni League');
      },
    );

    it('says the price can still be paid online where nothing lifts the billed fee cap yet', async () => {
      await open(TEAM, {
        ...refusedQuote('Sand Sharks', { code: 'billed_fee_cap', feeLimit: feeLimit() }),
        viewer: OWNER,
      });
      expect(status()).toBe(`${FEE_LIMIT_LINE} The price can still be paid online.`);
      expect(box()!.querySelector('a')).toBeNull();
    });

    it('a refusal this page does not know leaves only Cancel, and says that it can’t be marked', async () => {
      await open(TEAM, refusedQuote('Sand Sharks', { code: 'a_later_code' as 'not_priced' }));
      expect(status()).toBe("It can't be marked paid offline right now.");
      expect(mark()).toBeUndefined();
    });

    it('moves focus to Cancel when the focused button goes, and brings the question back after', async () => {
      await open(TEAM, TEAM_QUOTE);
      mark()!.focus();
      await o.answer(refusedQuote('Sand Sharks', { code: 'payment_in_progress' }));
      expect(mark()).toBeUndefined();
      expect(document.activeElement).toBe(button('Cancel'));
      await o.answer(TEAM_QUOTE);
      expect(mark()).toBeDefined();
      expect(document.activeElement).toBe(button('Cancel'));
    });
  });

  describe('marking', () => {
    it.each([
      { target: TEAM, quote: TEAM_QUOTE, args: { teamId: 'team_sharks' } },
      { target: PLAYER, quote: PLAYER_QUOTE, args: { rosterEntryId: 're_1' } },
      { target: FREE_AGENT, quote: PLAYER_QUOTE, args: { freeAgentId: 'fa_1' } },
      { target: SESSION, quote: mayaQuote(15_000, 750), args: { campRegistrationId: 'cr_1' } },
      { target: SERIES, quote: mayaQuote(10_000, 500), args: { trainingRegistrationId: 'tr_1' } },
    ])(
      'sends the $target.kind only, once, and reports the fee that was billed',
      async ({ target, quote, args }) => {
        await open(target, quote);
        await press();
        expect(calls()).toEqual([[MARK_OFFLINE, args]]);
        const busy = button('Marking…')!;
        expect(busy.getAttribute('aria-disabled')).toBe('true');
        expectPendingSpinner(busy);
        await press('Marking…');
        expect(calls()).toHaveLength(1);

        o.convex.calls[0].resolve({ feeCents: 900 });
        await o.flush();
        expect(box()).toBeNull();
        expect(o.outcomes).toEqual([{ target, feeCents: 900 }]);
      },
    );

    it('says why a free agent who was placed since cannot be marked', async () => {
      await open(FREE_AGENT, PLAYER_QUOTE);
      await press();
      o.convex.calls[0].reject(new ConvexError({ code: 'not_waiting' }));
      await o.flush();
      expect(text(alert())).toBe(`${NOT_MARKED} Tasha Greene is already on a team.`);
    });

    it('keeps the question while its own mark makes the price read as paid', async () => {
      await open(TEAM, TEAM_QUOTE);
      await press();
      await o.answer(refusedQuote('Sand Sharks', { code: 'already_paid' }));
      expect(status()).toContain('$20.00');
      expect(text(box())).not.toContain('has already paid');
      expect(button('Marking…')).toBeDefined();
    });

    it('a refused mark says why once, in a focused alert, with no way to press again', async () => {
      await open(TEAM, TEAM_QUOTE);
      await press();
      o.convex.calls[0].reject(new ConvexError({ code: 'payment_in_progress', message: 'secret' }));
      await o.answer(refusedQuote('Sand Sharks', { code: 'payment_in_progress' }));
      const why = 'A checkout for Sand Sharks is open. Try again once it closes, within an hour.';
      expect(text(alert())).toBe(`${NOT_MARKED} ${why}`);
      expect(document.activeElement).toBe(alert());
      expect(text(box())!.split(why)).toHaveLength(2);
      expect(mark()).toBeUndefined();
      expect(o.outcomes).toEqual([]);
    });

    it.each(PAST_DUE_READERS)(
      'a mark refused over a past-due platform bill tells $reader who pays it, once',
      async ({ viewer }) => {
        const told = {
          title: NOT_MARKED,
          paymentsPath: viewer.viewsPayments ? PAYMENTS_PATH : null,
          asksOwner: !viewer.mayPay,
        };
        await open(TEAM, { ...TEAM_QUOTE, viewer });
        await press();
        o.convex.calls[0].reject(pastDueRefusal());
        await o.flush();
        expectPastDueAlert(alert(), told);
        await o.answer({
          ...refusedQuote('Sand Sharks', { code: 'platform_bill_past_due' }),
          viewer,
        });
        expectPastDueAlert(alert(), told);
        expect(text(box())!.split(PAST_DUE)).toHaveLength(2);
        expect(box()!.querySelectorAll('a')).toHaveLength(viewer.viewsPayments ? 1 : 0);
        expect(mark()).toBeUndefined();
      },
    );

    it.each(MARK_READERS)(
      'a mark refused over the billed fee cap tells $reader what lifts it, once',
      async ({ role, lift, says, linked }) => {
        const viewer = VIEWERS[role];
        const told = { title: NOT_MARKED, says, paymentsPath: linked ? PAYMENTS_PATH : null };
        await open(TEAM, { ...TEAM_QUOTE, viewer });
        await press();
        o.convex.calls[0].reject(overFeeLimitRefusal(lift));
        await o.flush();
        expectFeeLimitAlert(alert(), told);
        await o.answer({
          ...refusedQuote('Sand Sharks', {
            code: 'billed_fee_cap',
            ...(lift && { feeLimit: feeLimit(lift) }),
          }),
          viewer,
        });
        expectFeeLimitAlert(alert(), told);
        expect(box()!.querySelectorAll('a')).toHaveLength(linked ? 1 : 0);
        expect(mark()).toBeUndefined();
      },
    );

    it.each([
      ['a server error', new Error('Server Error: secret')],
      ['a refusal it does not know', new ConvexError({ code: 'a_later_code', message: 'secret' })],
    ])(
      '%s: says it was not marked, without the detail, and can be pressed again',
      async (_name, error) => {
        await open(TEAM, TEAM_QUOTE);
        await press();
        o.convex.calls[0].reject(error);
        await o.flush();
        expect(text(alert())).toBe(`${NOT_MARKED} Try again.`);
        expect(document.activeElement).toBe(alert());
        await press();
        expect(alert()).toBeNull();
        expect(calls()).toHaveLength(2);
      },
    );
  });

  describe('someone who left the list while the dialog was open', () => {
    const gone = () => new ConvexError({ code: 'FORBIDDEN', message: 'secret' });
    const quoteGone = async () => {
      o.subscription(OFFLINE_QUOTE)!.fail(gone());
      await o.flush();
    };
    const buttons = () => [...box()!.querySelectorAll('button')].map((each) => text(each));
    const CHANGED = 'This registration has changed. Check the list.';

    it.each([
      { target: SESSION, says: CHANGED },
      { target: FREE_AGENT, says: CHANGED },
      { target: PLAYER, says: "This player's place has changed. Check the list." },
      { target: TEAM, says: 'This team has changed. Check the list.' },
    ])(
      '$target.kind: says that it has changed, and leaves only Cancel',
      async ({ target, says }) => {
        await open(target, offlineQuote({ name: target.name }));
        mark()!.focus();
        await quoteGone();
        expect(status()).toBe(says);
        expect(alert()).toBeNull();
        expect(text(box())).not.toContain('Mark it only once');
        expect(buttons()).toEqual(['Cancel']);
        expect(document.activeElement).toBe(button('Cancel'));
        await press('Cancel');
        expect(o.outcomes).toEqual([{ target, feeCents: null }]);
        expect(calls()).toEqual([]);
      },
    );

    it.each(['before', 'after'])(
      'a mark refused %s the fee is says so once, in a focused alert, with only Cancel',
      async (order) => {
        await open(SESSION, mayaQuote(15_000, 750));
        await press();
        if (order === 'after') await quoteGone();
        o.convex.calls[0].reject(gone());
        await o.flush();
        if (order === 'before') await quoteGone();
        expect(text(alert())).toBe(`${NOT_MARKED} ${CHANGED}`);
        expect(document.activeElement).toBe(alert());
        expect(text(box())!.split(CHANGED)).toHaveLength(2);
        expect(text(box())).not.toContain('Mark it only once');
        expect(buttons()).toEqual(['Cancel']);
      },
    );

    it('keeps the question while its own mark is on its way, and closes once it is made', async () => {
      await open(SESSION, mayaQuote(15_000, 750));
      const asked = text(box());
      await press();
      await quoteGone();
      expect(text(box())).toBe(asked!.replace(/Mark paid offline$/, 'Marking…'));
      o.convex.calls[0].resolve({ feeCents: 750 });
      await o.flush();
      expect(box()).toBeNull();
      expect(o.outcomes).toEqual([{ target: SESSION, feeCents: 750 }]);
    });
  });

  describe('offline', () => {
    it('looks disabled, and a press sends nothing and focuses the reason', async () => {
      await open(TEAM, TEAM_QUOTE);
      setBrowserOnline(false);
      await o.flush();
      expect(mark()!.getAttribute('aria-disabled')).toBe('true');
      expect(text(box())).toContain(NOTHING_MARKED);
      await press();
      expect(calls()).toEqual([]);
      expect(text(document.activeElement)).toContain(NOTHING_MARKED);
    });

    it('a connection lost before the fee loads drops its place', async () => {
      await open(TEAM);
      setBrowserOnline(false);
      await o.flush();
      expect(status()).toBe('');
      expect(text(box())).toContain(NOTHING_MARKED);
    });

    it('a press that never left says nothing was marked', async () => {
      await open(TEAM, TEAM_QUOTE);
      await press();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(document.activeElement)).toContain(NOTHING_MARKED);
      expect(mark()!.getAttribute('aria-disabled')).toBeNull();
    });
  });
});
