import { ConvexError } from 'convex/values';
import {
  feeLimitIn,
  feeLimitText,
  firstBillLimitText,
  overFeeLimitLine,
} from './billed-fee-limit-text';
import {
  ASK_AN_ADMIN_LINE,
  FEE_LIMIT_LINE,
  feeLimit,
  overFeeLimitRefusal,
} from './testing/over-fee-limit';

const PAYMENTS = '/app/organizations/gulf-coast-sport-social/payments';

describe('feeLimitIn', () => {
  it('reads what an org admin is told, and nothing where the server left it out', () => {
    expect(feeLimitIn(overFeeLimitRefusal({ by: 'pay_bill' }))).toEqual(
      feeLimit({ by: 'pay_bill' }),
    );
    expect(feeLimitIn(overFeeLimitRefusal(null))).toBeNull();
    expect(feeLimitIn(new ConvexError({ code: 'noRoom' }))).toBeNull();
    expect(feeLimitIn(new Error('Server Error'))).toBeNull();
  });
});

describe('feeLimitText', () => {
  const sentAt = new Date(2030, 5, 1, 12).getTime();

  it.each([
    {
      lift: { by: 'pay_bill' } as const,
      ends: ' Your platform bill is open.',
      links: { payBillHref: PAYMENTS, setUpHref: null },
    },
    {
      lift: { by: 'set_up_stripe' } as const,
      ends: " Your first bill can't be sent until your Stripe account is set up.",
      links: { payBillHref: null, setUpHref: PAYMENTS },
    },
    {
      lift: { by: 'next_bill', sentAt } as const,
      ends: ' Your next bill is sent on Jun 1, 2030. Paying it lifts the limit.',
      links: { payBillHref: null, setUpHref: null },
    },
    { lift: undefined, ends: '', links: { payBillHref: null, setUpHref: null } },
  ])('tells an org admin the limit and what lifts it: $lift.by', ({ lift, ends, links }) => {
    expect(feeLimitText(feeLimit(lift), PAYMENTS)).toEqual({
      description: `${FEE_LIMIT_LINE}${ends}`,
      ...links,
    });
  });

  it('sends anyone else to an org admin, with no amount and no link', () => {
    expect(feeLimitText(null, null)).toEqual({
      description: ASK_AN_ADMIN_LINE,
      payBillHref: null,
      setUpHref: null,
    });
    expect(ASK_AN_ADMIN_LINE).not.toContain('$');
  });
});

describe('overFeeLimitLine', () => {
  const OTHERWISE = 'The price can still be paid online.';

  it('says what is left to do only where nothing lifts the limit yet', () => {
    expect(overFeeLimitLine(feeLimit(), OTHERWISE)).toBe(`${FEE_LIMIT_LINE} ${OTHERWISE}`);
    expect(overFeeLimitLine(feeLimit({ by: 'pay_bill' }), OTHERWISE)).not.toContain(OTHERWISE);
    expect(overFeeLimitLine(null, OTHERWISE)).toBe(ASK_AN_ADMIN_LINE);
  });
});

describe('firstBillLimitText', () => {
  it('names the limit and what is owed so far', () => {
    expect(firstBillLimitText({ capCents: 10_000, owedCents: 9_600 })).toBe(
      'Until its first platform bill is paid, your organization can owe up to $100.00 in platform fees. It owes $96.00 so far.',
    );
  });

  it('says at least where more is owed than was counted', () => {
    expect(firstBillLimitText({ capCents: 10_000, owedCents: 40_000, more: true })).toContain(
      'It owes at least $400.00 so far.',
    );
  });
});
