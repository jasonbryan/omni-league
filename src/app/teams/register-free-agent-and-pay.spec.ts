import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../core/data/convex';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED } from '../organizations/admin/testing/payments-harness';
import {
  CHECKOUT,
  FREE_AGENT,
  FREE_AGENT_ROW,
  openRegister,
  START,
} from './testing/register-pay-harness';

const REGISTER = FREE_AGENT.register;
const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';
const UNAVAILABLE =
  "Gulf Coast Sport & Social isn't taking payments right now, so you can't register as a free agent.";
const PAY_TEXT =
  "You pay the player price now. An organizer then places you on a team. If you're never placed, Gulf Coast Sport & Social refunds you.";
const TODAY_TEXT =
  'You register on your own, and an organizer places you on a team that needs players. You’re not on a roster, and owe nothing, until then.';

type Changes = Parameters<typeof openRegister<typeof FREE_AGENT.priced>>[1];

describe('registering as a free agent in a season with a player price', () => {
  let o: Awaited<ReturnType<typeof open>>;
  const open = (changes: Changes = {}, payments?: Parameters<typeof openRegister>[2]) =>
    openRegister(FREE_AGENT, changes, payments);
  const waiting = (paymentDue?: true) =>
    ({
      freeAgent: {
        status: 'waiting',
        registeredAt: FREE_AGENT_ROW.registeredAt,
        ...(paymentDue && { paymentDue }),
      },
    }) satisfies Changes;

  const label = () => text(o.submitButton());
  const status = () => text(o.page.querySelector('form > p[role="status"]'));
  const cardAlert = () => o.page.querySelector<HTMLElement>('main [data-slot="alert"]');
  const linkNamed = (name: string) =>
    [...o.page.querySelectorAll('main a')].find((link) => text(link) === name);
  const url = () => TestBed.inject(Router).url;
  /** The server registers them; the page's own answer comes with it. */
  const registered = async () => {
    await o.answer(waiting(true));
    o.callsOf(REGISTER).at(-1)!.resolve(FREE_AGENT_ROW);
    await o.flush();
  };

  it('names the price on the button, and says what they pay for and who refunds it', async () => {
    o = await open();
    expect(label()).toBe('Register and pay $60.00');
    expect(text(o.page.querySelector('form p'))).toBe(PAY_TEXT);
    expect(text(o.page.querySelector('form'))).not.toContain('platform fee');
    expect(o.submitButton()!.hasAttribute('aria-describedby')).toBe(false);
  });

  it('a fee shown to the payer is in the amount and named under it', async () => {
    o = await open({
      freeAgentPayment: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
    });
    expect(label()).toBe('Register and pay $63.00');
    const fee = document.getElementById(o.submitButton()!.getAttribute('aria-describedby')!);
    expect(text(fee)).toBe('Includes a $3.00 platform fee.');
  });

  it('beside a team price, asks for the player price', async () => {
    o = await open({
      teamPayment: { priceCents: 40_000, amountCents: 40_000 },
      playerPayment: null,
    });
    expect(label()).toBe('Register and pay $60.00');
  });

  it('one press registers, then opens Checkout in place of the form, which stays', async () => {
    o = await open();
    await o.press();
    expect(label()).toBe('Registering…');
    expect(status()).toBe('Registering you as a free agent.');
    expect(o.callsOf(START)).toEqual([]);

    await registered();
    expect(o.callsOf(START).map(({ kind, args }) => [kind, args])).toEqual([
      ['action', { kind: 'free_agent', freeAgentId: 'fa_1' }],
    ]);
    expect(label()).toBe('Opening checkout…');
    expect(status()).toBe('Opening checkout.');
    expect(o.submitButton()!.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(o.submitButton());

    await o.press();
    o.callsOf(START)[0].resolve({ url: CHECKOUT });
    await o.flush();
    await o.press();
    expect(o.replaced).toEqual([CHECKOUT]);
    expect(o.convex.calls.map(({ name }) => name)).toEqual([REGISTER, START]);
    expect(label()).toBe('Opening checkout…');
  });

  it.each([
    { reason: 'a failure', error: new Error('Connection lost while action was in flight') },
    { reason: 'the connection dropped', error: new ConvexOfflineError() },
    { reason: 'a refusal', error: new ConvexError({ code: 'payments_unavailable' }) },
  ])('goes Home to pay there when Checkout does not open: $reason', async ({ error }) => {
    o = await open();
    await o.press();
    await registered();
    o.callsOf(START)[0].reject(error);
    await o.flush();
    expect(url()).toBe('/app?freeAgentPayment=not_opened&freeAgent=fa_1');
    expect(o.replaced).toEqual([]);
    expect(o.callsOf(REGISTER)).toHaveLength(1);
  });

  it('shows the simulation above the button, which waits for it', async () => {
    o = await open({}, null);
    expect(o.submitButton()).toBeNull();
    o.subscription(CONFIGURED)!.emit({ configured: true, simulated: true });
    await o.flush();
    expect(text(o.page.querySelector('app-simulated-payments-notice'))).toBe(SIMULATED);
    expect(label()).toBe('Register and pay $60.00');
  });

  it('while the organization can’t take payments, a notice stands in place of the form', async () => {
    o = await open({ payments: 'unavailable' });
    expect(o.page.querySelector('form')).toBeNull();
    expect(text(cardAlert())).toBe(UNAVAILABLE);
    expect(cardAlert()!.getAttribute('role')).toBe('status');
    expect(linkNamed('Back to the season page')?.getAttribute('href')).toBe(FREE_AGENT.parentPath);

    await o.answer();
    expect(label()).toBe('Register and pay $60.00');
  });

  it('a press refused because payments stopped shows the notice, focused', async () => {
    o = await open();
    await o.press();
    o.callsOf(REGISTER)[0].reject(
      new ConvexError({ code: 'payments_unavailable', organizationName: 'Gulf Coast' }),
    );
    await o.flush();
    expect(text(cardAlert())).toBe(UNAVAILABLE);
    expect(cardAlert()!.getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(cardAlert());
    expect(o.callsOf(START)).toEqual([]);
  });

  it.each([
    { name: 'a deployment with no payments', changes: { payments: 'not_configured' } as const },
    ...(['available', 'unavailable'] as const).map((payments) => ({
      name: `a season with only a team price, payments ${payments}`,
      changes: {
        teamPayment: { priceCents: 40_000, amountCents: 40_000 },
        playerPayment: null,
        freeAgentPayment: undefined,
        payments,
      },
    })),
    {
      name: 'a season with no price',
      changes: { playerPayment: null, freeAgentPayment: undefined, payments: null },
    },
  ])('registers as before, with no Checkout: $name', async ({ changes }) => {
    o = await open(changes);
    expect(label()).toBe('Register as a free agent');
    expect(text(o.page.querySelector('form p'))).toBe(TODAY_TEXT);
    expect(o.subscription(CONFIGURED)).toBeUndefined();
    await o.press();
    o.callsOf(REGISTER)[0].resolve(FREE_AGENT_ROW);
    await o.flush();
    expect(text(cardAlert())).toContain('You’re registered as a free agent.');
    expect(document.activeElement).toBe(cardAlert());
    expect(o.callsOf(START)).toEqual([]);
  });

  it('someone who waits and owes the price is sent Home to pay it', async () => {
    o = await open(waiting(true));
    expect(text(cardAlert())).toBe(
      'You’re registered as a free agent. Payment due. An organizer can place you on a team once you’ve paid. Registered May 1, 2027.',
    );
    expect(linkNamed('Pay on Home')?.getAttribute('href')).toBe('/app');
    expect(linkNamed('Back to the season page')).toBeTruthy();
  });

  it('someone who waits and has paid sees no payment due', async () => {
    o = await open(waiting());
    expect(text(cardAlert())).not.toContain('Payment due');
    expect(linkNamed('Pay on Home')).toBeUndefined();
  });

  it('a second press after the first one’s answer was lost shows them waiting, with the payment due', async () => {
    o = await open();
    await o.press();
    o.callsOf(REGISTER)[0].reject(new ConvexError({ code: 'alreadyFreeAgent' }));
    await o.answer(waiting(true));
    expect(text(cardAlert())).toContain('Payment due.');
    expect(linkNamed('Pay on Home')).toBeTruthy();
    expect(o.callsOf(START)).toEqual([]);
  });
});
