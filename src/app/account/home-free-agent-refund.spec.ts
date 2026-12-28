import { text } from '../organizations/admin/testing/admin-harness';
import type { HomeFreeAgent } from './home-free-agent-payment';
import { freeAgentWith, openHomePayments, PAYMENT_ID } from './testing/home-payments-harness';

const PAID = { state: 'paid', paymentId: PAYMENT_ID, refundableCents: 6_000 } as const;
const REFUNDED = { state: 'paid' as const, paymentId: PAYMENT_ID, adjustments: ['Refunded'] };
const PAID_OFFLINE = { state: 'paid', paidOffline: true } as const;
const CLOSED = { registrationDeadline: '2027-05-15' };
const LEFT = { ...CLOSED, seasonStartDate: '2027-05-16', leftTeamAfterStart: true as const };
const ENDED = { ...CLOSED, seasonStartDate: '2027-05-16', seasonEndDate: '2027-05-30' };

const REFUNDS_YOU =
  "You're not on a team yet. If you aren't placed, Gulf Coast Sport & Social refunds you.";
const ASK =
  "Gulf Coast Sport & Social. You're no longer on a team. Ask the organizer about a refund.";
const PLACES_YOU = 'Gulf Coast Sport & Social. An organizer places you on a team.';

describe('what Home says of a refund to a free agent with no team', () => {
  let o: Awaited<ReturnType<typeof openHomePayments>>;

  const open = async (...freeAgents: HomeFreeAgent[]) => {
    o = await openHomePayments({ freeAgents, camps: [] });
  };
  const note = (index = 0) =>
    text(o.freeAgentCards()[index]?.querySelector('[data-slot="free-agent-note"]'));

  it.each([
    { how: 'online', payment: PAID },
    { how: 'offline', payment: PAID_OFFLINE },
  ])('paid $how: promises it once registration has closed', async ({ payment }) => {
    await open(freeAgentWith(payment), freeAgentWith(payment, CLOSED));
    expect(note(0)).toContain('An organizer places you on a team before Jun 15, 2027.');
    expect(note(1)).toBe(REFUNDS_YOU);
  });

  it('promises what is left after a part refund, and nothing more after a full one', async () => {
    const partly = { ...PAID, refundableCents: 4_000, adjustments: ['Partly refunded ($20.00)'] };
    await open(freeAgentWith(partly, CLOSED));
    expect(note()).toBe(REFUNDS_YOU);

    await o.answerFreeAgents([freeAgentWith(REFUNDED, CLOSED)]);
    expect(note()).toBe(PLACES_YOU);
    expect(text(o.freeAgentCards()[0])).toContain('Refunded');
  });

  it.each([
    { how: 'online', payment: PAID },
    { how: 'offline', payment: PAID_OFFLINE },
  ])(
    'paid $how and off their team since the season started: says to ask, and promises nothing',
    async ({ payment }) => {
      await open(freeAgentWith(payment, LEFT));
      expect(note()).toBe(ASK);
      expect(text(o.freeAgentCards()[0])).not.toContain('refunds you');

      await o.answerFreeAgents([freeAgentWith(REFUNDED, LEFT)]);
      expect(note()).toBe(PLACES_YOU);
    },
  );

  it.each([
    { who: 'has not paid', payment: {} },
    {
      who: 'has a payment settling',
      payment: { ...PAID, state: 'processing' as const, refundableCents: undefined },
    },
  ])('promises nothing to one who $who', async ({ payment }) => {
    await open(freeAgentWith(payment, CLOSED));
    expect(note()).toBe(PLACES_YOU);
  });

  it('keeps the card after the season ends while the refund is owed, and drops it once it is refunded', async () => {
    await open(freeAgentWith(PAID, ENDED));
    expect(o.freeAgentCards()).toHaveLength(1);
    expect(note()).toBe(REFUNDS_YOU);

    await o.answerFreeAgents([freeAgentWith(REFUNDED, ENDED)]);
    expect(o.freeAgentCards()).toEqual([]);
  });

  it.each([
    { who: 'one marked paid offline', payment: PAID_OFFLINE },
    { who: 'one who has not paid', payment: {} },
  ])('drops the card of $who when the season ends', async ({ payment }) => {
    await open(freeAgentWith(payment, ENDED));
    expect(o.freeAgentCards()).toEqual([]);
  });
});
