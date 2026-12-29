import { ConvexError } from 'convex/values';
import { limitRefusalText } from './limit-text';
import {
  overLimit,
  PAST_DUE,
  PAST_DUE_PAYMENTS,
  pastDueOf,
  pastDueOfCreator,
  RETRY_AT,
} from './testing/limit-refusals';

const plain = (text: string | undefined) => text?.replace(/\s+/g, ' ');

describe('limitRefusalText', () => {
  it('says how many organizations fit in how many days, and when the next one does', () => {
    const text = limitRefusalText(overLimit('organization_limit'), 'organization');
    expect(text?.title).toBe('You can create 3 organizations in 30 days.');
    expect(plain(text?.description)).toBe('You can create another on Jan 26, 2027 at 4:12 PM.');
    expect(text?.payBillHref).toBeUndefined();
  });

  it('says the same of connected Stripe accounts', () => {
    const text = limitRefusalText(overLimit('connected_account_limit'), 'stripeAccount');
    expect(text?.title).toBe('You can connect 3 Stripe accounts in 30 days.');
    expect(plain(text?.description)).toBe('You can connect another on Jan 26, 2027 at 4:12 PM.');
  });

  it('never names a minute that is still refused', () => {
    const at = (retryAt: number) =>
      plain(
        limitRefusalText(overLimit('organization_limit', retryAt), 'organization')?.description,
      );
    expect(at(RETRY_AT + 1)).toContain('at 4:13 PM.');
    expect(at(RETRY_AT + 59_999)).toContain('at 4:13 PM.');
    expect(at(RETRY_AT)).toContain('at 4:12 PM.');
  });

  it.each([
    {
      opening: 'organization',
      next: 'Pay it before creating another organization.',
      ask: 'Ask an owner to pay it before you create another organization.',
    },
    {
      opening: 'stripeAccount',
      next: 'Pay it before connecting Stripe here.',
      ask: 'Ask an owner to pay it before you connect Stripe here.',
    },
  ] as const)('names the organization with the past-due bill: $next', ({ opening, next, ask }) => {
    const title = 'Rockport Sand Volleyball has a past-due platform bill.';
    expect(limitRefusalText(pastDueOf(), opening)).toEqual({
      title,
      description: next,
      payBillHref: PAST_DUE_PAYMENTS,
    });
    expect(limitRefusalText(pastDueOf({ ...PAST_DUE, mayPay: false }), opening)).toEqual({
      title,
      description: ask,
      paymentsHref: PAST_DUE_PAYMENTS,
    });
  });

  it.each(['organization', 'stripeAccount'] as const)(
    'names no organization and links nowhere for a creator who is not on its staff (%s)',
    (opening) => {
      expect(limitRefusalText(pastDueOfCreator(), opening)).toEqual({
        title: 'An organization you created has a past-due platform bill.',
        description: 'Ask an owner to pay it.',
      });
    },
  );

  it.each([
    ['any other error', new Error('Server Error')],
    ['a refusal with another code', new ConvexError({ code: 'stripe_disconnected' })],
    ['a refusal with no data', new ConvexError('Sign in required')],
    ['a limit with no time', new ConvexError({ code: 'organization_limit', limit: 3 })],
  ])('has no words for %s', (_name, failure) => {
    expect(limitRefusalText(failure, 'organization')).toBeNull();
  });
});
