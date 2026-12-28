import { ConvexError } from 'convex/values';
import { disconnectedRefusal, pastDueRefusal } from './testing/billing-pauses';
import {
  billingPauseText,
  billMonthText,
  billStatusText,
  billTitle,
  overdueBillsText,
  pausedUntilPaidText,
  stripeNotActiveText,
} from './platform-bill-text';

describe('billMonthText', () => {
  it.each([
    { period: '2026-12', shown: 'December 2026' },
    { period: '2027-01', shown: 'January 2027' },
  ])('$period is $shown', ({ period, shown }) => {
    expect(billMonthText(period)).toBe(shown);
  });
});

describe('billTitle', () => {
  it('tells a bill closed at a disconnect from the month’s own', () => {
    expect(billTitle({ period: '2026-12' })).toBe('December 2026');
    expect(billTitle({ period: '2026-12', closedOnDisconnect: true })).toBe(
      'December 2026, when Stripe was disconnected',
    );
  });
});

describe('billStatusText', () => {
  it('leaves out a due date an open bill does not have', () => {
    expect(billStatusText({ status: 'open', dueAt: null })).toBe('Open');
    expect(billStatusText({ status: 'open', pastDue: true, dueAt: null })).toBe('Past due');
  });

  it('says when a past-due bill was due', () => {
    const dueAt = new Date(2026, 11, 15, 12).getTime();
    expect(billStatusText({ status: 'open', pastDue: true, dueAt })).toBe(
      'Past due · Was due Dec 15, 2026',
    );
    expect(billStatusText({ status: 'open', dueAt })).toBe('Open · Due Dec 15, 2026');
  });
});

describe('overdueBillsText', () => {
  it.each([
    { count: 1, amountCents: 1_200, shown: 'Your platform bill of $12.00 is past due.' },
    { count: 2, amountCents: 3_000, shown: '2 platform bills are past due, $30.00 in all.' },
  ])('$count: "$shown"', ({ count, amountCents, shown }) => {
    expect(overdueBillsText({ count, amountCents })).toBe(shown);
  });
});

describe('pausedUntilPaidText', () => {
  it.each([
    { count: 1, them: 'it' },
    { count: 2, them: 'them' },
  ])('says what paying $count starts again', ({ count, them }) => {
    expect(pausedUntilPaidText(count)).toBe(
      `Pay ${them} to publish seasons and tournaments, and to add people where joining is free.`,
    );
  });
});

describe('billingPauseText', () => {
  it.each([
    {
      refusal: pastDueRefusal(),
      what: "Your organization's platform bill is past due.",
      ask: 'Ask an org admin to pay it.',
      link: 'payBillHref',
    },
    {
      refusal: disconnectedRefusal(),
      what: "Your organization's Stripe account is disconnected.",
      ask: 'Ask an org admin to connect it.',
      link: 'connectHref',
    },
  ])(
    '$refusal.data.code: links an org admin to the Payments page, and sends anyone else to an org admin',
    ({ refusal, what, ask, link }) => {
      expect(billingPauseText(refusal, '/payments')).toEqual({
        description: what,
        [link]: '/payments',
      });
      expect(billingPauseText(refusal, null)).toEqual({
        description: `${what} ${ask}`,
        [link]: null,
      });
    },
  );

  it.each([new Error('Server Error'), new ConvexError({ code: 'billed_fee_cap' })])(
    'says nothing for %s',
    (failure) => {
      expect(billingPauseText(failure, '/payments')).toBeNull();
    },
  );
});

describe('stripeNotActiveText', () => {
  it('says nothing for another refusal, which has words of its own', () => {
    for (const failure of [new Error('Server Error'), pastDueRefusal(), disconnectedRefusal()]) {
      expect(stripeNotActiveText(failure)).toBeNull();
    }
  });
});
