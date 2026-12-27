import { describe, expect, test } from 'vitest';
import { adjustmentText, paymentAdjustments } from './paymentAdjustments';

const PAID = { amount: 40_000 };

describe('paymentAdjustments', () => {
  test('a payment with neither reads as nothing', () => {
    expect(paymentAdjustments(PAID)).toEqual({
      refundedCents: 0,
      fullyRefunded: false,
      dispute: null,
    });
    expect(adjustmentText(PAID)).toBeNull();
  });

  test.each([
    { refundedAmount: 2_000, fullyRefunded: false, text: 'Partly refunded ($20.00)' },
    { refundedAmount: 39_999, fullyRefunded: false, text: 'Partly refunded ($399.99)' },
    { refundedAmount: 40_000, fullyRefunded: true, text: 'Refunded' },
  ])('$refundedAmount of 40000 reads "$text"', ({ refundedAmount, fullyRefunded, text }) => {
    const payment = { ...PAID, refundedAmount };
    expect(paymentAdjustments(payment)).toEqual({
      refundedCents: refundedAmount,
      fullyRefunded,
      dispute: null,
    });
    expect(adjustmentText(payment)).toBe(text);
  });

  test.each([
    { disputeStatus: 'open', dispute: 'open', text: 'Disputed' },
    { disputeStatus: 'lost', dispute: 'lost', text: 'Dispute lost' },
    { disputeStatus: 'closed', dispute: null, text: null },
  ] as const)('a dispute that is $disputeStatus reads "$text"', (row) => {
    const payment = { ...PAID, disputeStatus: row.disputeStatus };
    expect(paymentAdjustments(payment).dispute).toBe(row.dispute);
    expect(adjustmentText(payment)).toBe(row.text);
  });

  test.each([
    [2_000, 'open', 'Partly refunded ($20.00) · Disputed'],
    [2_000, 'lost', 'Partly refunded ($20.00) · Dispute lost'],
    [2_000, 'closed', 'Partly refunded ($20.00)'],
    [40_000, 'open', 'Refunded · Disputed'],
    [40_000, 'lost', 'Refunded · Dispute lost'],
    [40_000, 'closed', 'Refunded'],
  ] as const)(
    'a refund of %i with a dispute that is %s reads "%s"',
    (refundedAmount, disputeStatus, text) => {
      expect(adjustmentText({ ...PAID, refundedAmount, disputeStatus })).toBe(text);
    },
  );
});
