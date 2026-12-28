import { describe, expect, test } from 'vitest';
import { stripeOwnerDigestContent, type DigestEvent } from './stripeOwnerDigest';

const MIDNIGHT = Date.UTC(2026, 11, 6);
const MINUTE = 60 * 1000;

const events = (count: number, type: string): DigestEvent[] =>
  Array.from({ length: count }, (_, index) => ({
    eventId: `evt_${type}_${index}`,
    type,
    account: 'acct_a',
    receivedAt: MIDNIGHT + index * MINUTE,
  }));

const digest = (ownerReview: DigestEvent[], rejectedMismatch: DigestEvent[]) =>
  stripeOwnerDigestContent('2026-12-06', {
    owner_review: ownerReview,
    rejected_mismatch: rejectedMismatch,
  });

const linesOf = ({ text }: { text: string }) => text.trimEnd().split('\n');
const eventLinesOf = (content: { text: string }) =>
  linesOf(content).filter((line) => line.includes('evt_'));

describe('stripeOwnerDigestContent', () => {
  test('gives each count with what it means, and one line per event with nothing else of it', () => {
    const stored = {
      eventId: 'evt_fee',
      type: 'application_fee.refunded',
      receivedAt: MIDNIGHT + 65 * MINUTE,
      endpoint: 'marker-endpoint',
      livemode: 'marker-livemode',
      _id: 'marker-id',
    };

    expect(digest([stored], events(2, 'checkout.session.expired'))).toEqual({
      subject: 'Stripe events to review: 2026-12-06',
      text: [
        'Stripe events of 2026-12-06 (UTC) that the system did not apply, by outcome.',
        '',
        'owner_review: 1',
        "Not applied. A fee was refunded from the platform's Stripe Dashboard, or someone paid on a checkout after the system had closed the payment, and the organization may need to refund them, or a refund or a dispute came for a payment that is not recorded as paid.",
        '',
        'rejected_mismatch: 2',
        'Not applied. The event was about a payment or a platform bill, but its account, currency, amount, or checkout did not match what the system had stored, for example a checkout the organization created itself, an event that came before the system stored the checkout, or a bill changed by hand in Stripe.',
        '',
        '01:05 UTC, application_fee.refunded, evt_fee, platform',
        '00:00 UTC, checkout.session.expired, evt_checkout.session.expired_0, acct_a',
        '00:01 UTC, checkout.session.expired, evt_checkout.session.expired_1, acct_a',
        '',
      ].join('\n'),
    });
  });

  test('a count at the most it reads is 100 or more, and one below it is exact', () => {
    const lines = linesOf(digest(events(100, 'a'), events(99, 'b')));
    expect(lines).toContain('owner_review: 100 or more');
    expect(lines).toContain('rejected_mismatch: 99');
  });

  test('lists 50 events and no more, and the last line then says where the rest are', () => {
    const over = digest(events(51, 'a'), []);
    expect(eventLinesOf(over)).toHaveLength(50);
    expect(linesOf(over).at(-1)).toBe('More in the Convex dashboard, table stripeEvents');

    const exact = digest(events(20, 'a'), events(30, 'b'));
    expect(eventLinesOf(exact)).toHaveLength(50);
    expect(exact.text).not.toContain('More in');
  });

  test('no number of mismatches pushes out an event held for review', () => {
    const lines = eventLinesOf(digest(events(3, 'a'), events(100, 'b')));
    expect(lines).toHaveLength(50);
    expect(lines.slice(0, 4)).toEqual([
      '00:00 UTC, a, evt_a_0, acct_a',
      '00:01 UTC, a, evt_a_1, acct_a',
      '00:02 UTC, a, evt_a_2, acct_a',
      '00:00 UTC, b, evt_b_0, acct_a',
    ]);
  });
});
