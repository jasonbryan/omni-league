import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../core/data/convex';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import { REPLACE_PAGE } from '../payments/checkout-after-form';
import { expectPendingSpinner } from '../ui/testing/spinner';
import {
  CHECKOUT,
  FEE_SHOWN,
  FULL,
  NO_PRICE,
  NOT_CONFIGURED,
  openRegister,
  PLAYER_PRICED,
  PLAYER_PRICED_FEE_SHOWN,
  REGISTERED,
  SEASON,
  START,
  TOURNAMENT,
  UNAVAILABLE,
} from './testing/register-pay-harness';

const unavailableText = (subject: string) =>
  `Gulf Coast Sport & Social isn't taking payments right now, so teams can't register for this ${subject}.`;
const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';

describe.each([SEASON, TOURNAMENT])(
  'registering a team in a $subject with a team price',
  (page) => {
    const { subject, register: REGISTER } = page;
    type Changes = Parameters<
      typeof openRegister<typeof SEASON.priced | typeof TOURNAMENT.priced>
    >[1];
    const open = (changes: Changes = {}, payments?: Parameters<typeof openRegister>[2]) =>
      openRegister<typeof SEASON.priced | typeof TOURNAMENT.priced>(page, changes, payments);
    let o: Awaited<ReturnType<typeof open>>;

    const label = () => text(o.submitButton());
    const status = () => text(o.page.querySelector('form > p[role="status"]'));
    const alert = () => o.page.querySelector<HTMLElement>('main [role="alert"]');
    const form = () => o.page.querySelector('form');
    const router = () => TestBed.inject(Router);

    afterEach(() => vi.restoreAllMocks());

    describe('while the organization takes payments', () => {
      it('names the price on the button, and no fee the organization absorbs', async () => {
        o = await open();
        expect(label()).toBe('Register and pay $400.00');
        expect(o.submitButton()!.hasAttribute('aria-describedby')).toBe(false);
        expect(text(form())).not.toContain('platform fee');
      });

      it('a fee shown to the payer is in the amount and named under it', async () => {
        o = await open(FEE_SHOWN);
        expect(label()).toBe('Register and pay $420.00');
        const fee = document.getElementById(o.submitButton()!.getAttribute('aria-describedby')!);
        expect(text(fee)).toBe('Includes a $20.00 platform fee.');
      });

      it('one press registers the team, then opens its Checkout in place of the form', async () => {
        o = await open();
        const navigate = vi.spyOn(router(), 'navigateByUrl');
        await o.press();
        expect(o.callsOf(REGISTER)).toHaveLength(1);
        expect(o.callsOf(START)).toEqual([]);
        expect(label()).toBe('Registering team…');
        expect(status()).toBe('Registering the team.');

        await o.registered();
        expect(o.callsOf(START).map(({ kind, args }) => [kind, args])).toEqual([
          ['action', { kind: 'team', teamId: 'team_sharks' }],
        ]);
        expect(label()).toBe('Opening checkout…');
        expect(status()).toBe('Opening checkout.');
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

      it('sends nothing more for a press during either step', async () => {
        o = await open();
        await o.press();
        await o.press();
        await o.registered();
        await o.press();
        o.callsOf(START)[0].resolve({ url: CHECKOUT });
        await o.flush();
        await o.press();
        expect(o.convex.calls.map(({ name }) => name)).toEqual([REGISTER, START]);
        expect(o.replaced).toEqual([CHECKOUT]);
      });

      it.each([
        { reason: 'a failure', error: new Error('Connection lost while action was in flight') },
        { reason: 'the connection dropped', error: new ConvexOfflineError() },
        { reason: 'a refusal', error: new ConvexError({ code: 'payments_unavailable' }) },
      ])(
        'goes to the team page to pay there when Checkout does not open: $reason',
        async ({ error }) => {
          o = await open();
          const navigate = vi.spyOn(router(), 'navigateByUrl');
          await o.press();
          await o.registered();
          o.callsOf(START)[0].reject(error);
          await o.flush();
          expect(navigate.mock.calls).toEqual([
            ['/app/teams/team_sharks?payment=not_opened', { replaceUrl: true }],
          ]);
          expect(router().url).toBe('/app/teams/team_sharks?payment=not_opened');
          expect(o.replaced).toEqual([]);
        },
      );

      it('goes to the team page as finished when the server says there is nothing to pay after all', async () => {
        o = await open();
        const navigate = vi.spyOn(router(), 'navigateByUrl');
        await o.press();
        await o.registered();
        o.callsOf(START)[0].reject(new ConvexError({ code: 'already_paid' }));
        await o.flush();
        expect(navigate.mock.calls).toEqual([['/app/teams/team_sharks', { replaceUrl: true }]]);
        expect(o.replaced).toEqual([]);
      });

      it('leaves a captain who went to another page there', async () => {
        o = await open();
        await o.press();
        await o.registered();
        await router().navigateByUrl('/app');
        o.callsOf(START)[0].resolve({ url: CHECKOUT });
        await o.flush();
        expect(o.replaced).toEqual([]);
        expect(router().url).toBe('/app');
      });

      it('opens no Checkout for a captain who left before the team registered', async () => {
        o = await open();
        await o.press();
        await router().navigateByUrl('/app');
        o.callsOf(REGISTER)[0].resolve({ status: 'registered', teamId: 'team_sharks' });
        await o.flush();
        expect(o.callsOf(START)).toEqual([]);
        expect(router().url).toBe('/app');
      });

      it('a press whose place went to another team joins the waitlist and pays nothing', async () => {
        o = await open();
        await o.press();
        await o.answer(FULL);
        expect(label()).toBe('Registering team…');
        o.callsOf(REGISTER)[0].resolve({ status: 'waitlisted', position: 1 });
        await o.flush();
        expect(text(o.page.querySelector('main [data-slot="alert"]'))).toContain(
          'Sand Sharks is on the waitlist, position 1.',
        );
        expect(o.callsOf(START)).toEqual([]);
      });

      it('a captain who already has a team is sent to it, not to a second Checkout', async () => {
        o = await open();
        await o.press();
        await o.answer(REGISTERED);
        o.callsOf(REGISTER)[0].reject(
          new ConvexError({ code: 'alreadyOnAnotherTeam', teamName: 'Sand Sharks' }),
        );
        await o.flush();
        expect(text(alert())).toContain(`You’re on Sand Sharks in this ${subject}.`);
        expect(document.activeElement).toBe(alert());
        expect(o.callsOf(START)).toEqual([]);
      });
    });

    it('the same press sent again is told about its own team, not that its name is taken', async () => {
      o = await open();
      await o.press();
      await o.answer(REGISTERED);
      o.callsOf(REGISTER)[0].reject(
        new ConvexError({
          field: 'name',
          code: 'nameTaken',
          message: `Sand Sharks is already registered in this ${subject}. Choose another name.`,
        }),
      );
      await o.flush();
      expect(text(alert())).toContain(`You’re on Sand Sharks in this ${subject}.`);
      expect(document.activeElement).toBe(alert());
    });

    describe('the simulation notice', () => {
      it('is above the button where payments are simulated', async () => {
        o = await open({}, { simulated: true });
        expect(text(form())).toContain(SIMULATED);
        expect(label()).toBe('Register and pay $400.00');
      });

      it('is not on the page where payments are real, or where nothing is paid', async () => {
        o = await open();
        expect(text(o.page)).not.toContain('Simulated');
        TestBed.resetTestingModule();
        o = await open(FULL, { simulated: true });
        expect(text(o.page)).not.toContain('Simulated');
      });

      it('arrives with the form, so nothing moves when it is the last to answer', async () => {
        o = await open({}, null);
        expect(form()).toBeNull();
        expect(o.page.querySelector('[data-testid="register-skeleton"]')).not.toBeNull();
        o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
        await o.flush();
        expect(text(form())).toContain(SIMULATED);
      });

      it('is left out when its query fails, and the form still shows', async () => {
        o = await open({}, null);
        o.subscription(CONFIGURED)!.fail(new Error('Server Error'));
        await o.flush();
        expect(label()).toBe('Register and pay $400.00');
        expect(text(form())).not.toContain('Simulated');
      });

      it('is not asked for with no team price', async () => {
        o = await open(NO_PRICE);
        expect(o.subscription(CONFIGURED)).toBeUndefined();
      });
    });

    describe('while the organization takes no payments', () => {
      it('says so in place of the form, with a way back', async () => {
        o = await open(UNAVAILABLE);
        const card = o.page.querySelector('main [data-slot="alert"]');
        expect(text(card)).toBe(unavailableText(subject));
        expect(card?.getAttribute('role')).toBe('status');
        expect(form()).toBeNull();
        const back = [...o.page.querySelectorAll('main a')].find(
          (link) => text(link) === `Back to the ${subject} page`,
        );
        expect(back?.getAttribute('href')).toBe(page.parentPath);
      });

      it('takes the place of the form only: a team, a waiting entry, and the deadline come first', async () => {
        o = await open({ ...REGISTERED, ...UNAVAILABLE });
        expect(text(o.page)).toContain(`You’re on Sand Sharks in this ${subject}.`);
        await o.answer({
          ...FULL,
          ...UNAVAILABLE,
          waitlist: { teamName: 'Late Lobsters', position: 2 },
        });
        expect(text(o.page)).toContain('Late Lobsters is on the waitlist, position 2.');
        await o.answer({ ...UNAVAILABLE, registrationDeadline: '2027-04-23' });
        expect(text(o.page)).toContain(`Registration for this ${subject} is closed.`);
        expect(text(o.page)).not.toContain('taking payments');
      });

      it('a refusal after the page loaded shows the same card, whose alert takes focus', async () => {
        o = await open();
        await o.press();
        o.callsOf(REGISTER)[0].reject(
          new ConvexError({
            code: 'payments_unavailable',
            organizationName: 'Gulf Coast Sport & Social',
          }),
        );
        await o.flush();
        expect(text(alert())).toBe(unavailableText(subject));
        expect(document.activeElement).toBe(alert());
        expect(form()).toBeNull();
        expect(o.callsOf(START)).toEqual([]);
      });

      it('after a refusal, the form comes back with its name once the organization takes payments again', async () => {
        o = await open();
        await o.press();
        o.callsOf(REGISTER)[0].reject(new ConvexError({ code: 'payments_unavailable' }));
        await o.flush();
        await o.answer({ minimumRosterSize: 5 });
        expect(text(alert())).toBe(unavailableText(subject));

        await o.answer(UNAVAILABLE);
        expect(text(alert())).toBe(unavailableText(subject));
        expect(document.activeElement).toBe(alert());

        await o.answer();
        expect(alert()).toBeNull();
        expect(label()).toBe('Register and pay $400.00');
        expect(o.page.querySelector<HTMLInputElement>('#team-name')!.value).toBe('Sand Sharks');
      });
    });

    describe('the waitlist note when it is full', () => {
      const note = () => text(o.page.querySelector('form [role="note"]'));

      it.each(['available', 'unavailable'] as const)(
        'says what is due if the team gets a place, while payments are %s',
        async (payments) => {
          o = await open({ ...FULL, payments });
          expect(note()).toContain('If your team gets a place, the team price of $400.00 is due.');
          expect(note()).not.toContain('platform fee');
        },
      );

      it('names a fee shown to the payer', async () => {
        o = await open({ ...FEE_SHOWN, ...FULL });
        expect(note()).toContain(
          'If your team gets a place, $420.00 is due: the team price and a $20.00 platform fee.',
        );
      });

      it.each([
        { name: 'where payments are not configured', registration: NOT_CONFIGURED },
        { name: 'with no team price', registration: NO_PRICE },
      ])('names no amount $name', async ({ registration }) => {
        o = await open({ ...registration, ...FULL });
        expect(note()).toContain(`This ${subject} is full, so your team joins the waitlist.`);
        expect(note()).not.toContain('$');
      });
    });

    it.each([
      { name: 'takes payments', registration: FULL },
      { name: 'takes no payments', registration: { ...FULL, ...UNAVAILABLE } },
    ] as const)(
      'a full one of an organization that $name joins the waitlist and pays nothing',
      async ({ registration }) => {
        o = await open(registration);
        expect(label()).toBe('Join the waitlist');
        await o.press();
        expect(label()).toBe('Joining the waitlist…');
        o.callsOf(REGISTER)[0].resolve({ status: 'waitlisted', position: 1 });
        await o.flush();
        expect(o.convex.calls.map(({ name }) => name)).toEqual([REGISTER]);
        expect(router().url).toBe(page.url);
      },
    );

    it('a press on "Join the waitlist" that gets a place opens no Checkout', async () => {
      o = await open(FULL);
      await o.press();
      await o.registered();
      expect(o.callsOf(START)).toEqual([]);
      expect(router().url).toBe('/app/teams/team_sharks');
    });

    it.each([
      { name: 'where payments are not configured', registration: NOT_CONFIGURED },
      { name: 'with no team price', registration: NO_PRICE },
    ])('$name, the team registers and nothing is paid', async ({ registration }) => {
      o = await open(registration);
      expect(label()).toBe('Register team');
      const navigate = vi.spyOn(router(), 'navigateByUrl');
      await o.press();
      await o.registered();
      expect(navigate.mock.calls).toEqual([
        ['/app/teams/team_sharks', { replaceUrl: true, state: { registered: true } }],
      ]);
      expect(o.callsOf(START)).toEqual([]);
    });
  },
);

describe.each([SEASON, TOURNAMENT])(
  'registering a team in a $subject with a player price and no team price',
  (page) => {
    const { subject } = page;
    type Changes = Parameters<
      typeof openRegister<typeof SEASON.priced | typeof TOURNAMENT.priced>
    >[1];
    const open = (changes: Changes = {}) =>
      openRegister<typeof SEASON.priced | typeof TOURNAMENT.priced>(page, changes);
    let o: Awaited<ReturnType<typeof open>>;

    const label = () => text(o.submitButton());
    const status = () => text(o.page.querySelector('form > p[role="status"]'));
    const captainPays = { kind: 'player', rosterEntryId: 're_1' };

    afterEach(() => vi.restoreAllMocks());

    it('names the captain’s own price on the button, with a shown fee under it', async () => {
      o = await open(PLAYER_PRICED);
      expect(label()).toBe('Register and pay $60.00');
      await o.answer(PLAYER_PRICED_FEE_SHOWN);
      expect(label()).toBe('Register and pay $63.00');
      const fee = document.getElementById(o.submitButton()!.getAttribute('aria-describedby')!);
      expect(text(fee)).toBe('Includes a $3.00 platform fee.');
    });

    it('one press registers the team, then opens the captain’s Checkout in place of the form', async () => {
      o = await open(PLAYER_PRICED);
      await o.press();
      expect(label()).toBe('Registering team…');
      expect(status()).toBe('Registering the team.');
      await o.registered();
      expect(o.callsOf(START).map(({ args }) => args)).toEqual([captainPays]);
      expect(label()).toBe('Opening checkout…');
      expect(status()).toBe('Opening checkout.');
      o.callsOf(START)[0].resolve({ url: CHECKOUT });
      await o.flush();
      expect(o.replaced).toEqual([CHECKOUT]);
      expect(o.loaded).toEqual([]);
    });

    it(`pays for what the button named, when the ${subject} gets a team price during the press`, async () => {
      o = await open(PLAYER_PRICED);
      await o.press();
      await o.answer();
      await o.registered();
      expect(o.callsOf(START).map(({ args }) => args)).toEqual([captainPays]);
    });

    it('goes to the captain’s price on the team page when Checkout does not open', async () => {
      o = await open(PLAYER_PRICED);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      await o.press();
      await o.registered();
      o.callsOf(START)[0].reject(new Error('Server Error'));
      await o.flush();
      expect(navigate.mock.calls).toEqual([
        [
          '/app/teams/team_sharks?playerPayment=register_not_opened&entry=re_1',
          { replaceUrl: true },
        ],
      ]);
    });

    it.each(['available', 'unavailable'] as const)(
      `a full ${subject} joins the waitlist and pays nothing while payments are %s`,
      async (payments) => {
        o = await open({ ...PLAYER_PRICED, ...FULL, payments });
        expect(label()).toBe('Join the waitlist');
        await o.press();
        o.callsOf(page.register)[0].resolve({ status: 'waitlisted', position: 1 });
        await o.flush();
        expect(o.callsOf(START)).toEqual([]);
      },
    );

    it('says why there is no form while the organization takes no payments', async () => {
      o = await open({ ...PLAYER_PRICED, ...UNAVAILABLE });
      expect(text(o.page.querySelector('main [data-slot="alert"]'))).toBe(unavailableText(subject));
      expect(o.page.querySelector('form')).toBeNull();
    });

    it('registers and pays nothing where payments are not configured', async () => {
      o = await open({ ...PLAYER_PRICED, ...NOT_CONFIGURED });
      expect(label()).toBe('Register team');
      await o.press();
      await o.registered();
      expect(o.callsOf(START)).toEqual([]);
    });

    it('goes to the team page when the server names no entry to pay for', async () => {
      o = await open(PLAYER_PRICED);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      await o.press();
      o.callsOf(page.register)[0].resolve({ status: 'registered', teamId: 'team_sharks' });
      await o.flush();
      expect(o.callsOf(START)).toEqual([]);
      expect(navigate.mock.calls).toEqual([
        ['/app/teams/team_sharks', { replaceUrl: true, state: { registered: true } }],
      ]);
    });
  },
);

describe.each([SEASON, TOURNAMENT])(
  'registering a team in a $subject while billed additions are paused',
  (page) => {
    it.each(['platform_bill_past_due', 'stripe_disconnected', 'billed_fee_cap'])(
      '%s: says who to ask, in a focused alert, and keeps the team name for the next press',
      async (code) => {
        const o = await openRegister<typeof SEASON.priced | typeof TOURNAMENT.priced>(
          page,
          NO_PRICE,
        );
        const alert = () => o.page.querySelector<HTMLElement>('main form [role="alert"]');
        await o.press('Dig Deep');
        o.callsOf(page.register)[0].reject(new ConvexError({ code }));
        await o.flush();
        expect(text(alert())).toBe(`Joining this ${page.subject} is paused. Ask the organizer.`);
        expect(document.activeElement).toBe(alert());
        expect(o.page.querySelector<HTMLInputElement>('#team-name')!.value).toBe('Dig Deep');

        o.submitButton()!.click();
        await o.flush();
        expect(alert()).toBeNull();
        expect(o.callsOf(page.register)).toHaveLength(2);
        await o.registered();
        expect(TestBed.inject(Router).url).toBe('/app/teams/team_sharks');
      },
    );
  },
);

describe('REPLACE_PAGE', () => {
  it('replaces the page in history by default, and never adds an entry', () => {
    const location = { replace: vi.fn(), assign: vi.fn() };
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { location } }],
    });
    TestBed.inject(REPLACE_PAGE)(CHECKOUT);
    expect(location.replace.mock.calls).toEqual([[CHECKOUT]]);
    expect(location.assign).not.toHaveBeenCalled();
  });
});
