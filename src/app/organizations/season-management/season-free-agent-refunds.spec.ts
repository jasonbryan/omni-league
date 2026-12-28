import { onTestFinished } from 'vitest';
import type { SeasonFreeAgents } from './season-context';
import { text } from '../admin/testing/admin-harness';
import { EMPTY_SEASON, openSeason } from './testing/season-harness';

const LIST = 'freeAgents:listForOrganizer';
const PLACE = 'freeAgents:place';
const LAST_OPEN_DAY = Date.parse('2027-05-23T18:00:00Z');
const CLOSED = Date.parse('2027-05-24T12:00:00Z');
const NOBODY_OWED =
  'Nobody waiting here has an online payment to refund. Refunds and disputes show here when Stripe reports them.';
const REFUND_60 = "Refund $60.00 if you don't place them.";
const REFUNDED_LINE = "Their payment was refunded. Placing them doesn't charge them again.";

const SEASON = {
  ...EMPTY_SEASON,
  teams: [
    {
      ...{ teamId: 'tm_sharks', name: 'Sand Sharks', captainName: 'Tasha Greene', rosterCount: 4 },
      ...{ pendingInviteCount: 0, confirmed: true, reasons: [] },
    },
  ],
  teamCount: 1,
  playerPriceCents: 6_000,
  pricesLocked: true,
};

type Row = SeasonFreeAgents['rows'][number];
type RowPayment = NonNullable<Row['payment']>;
type Unplaced = NonNullable<SeasonFreeAgents['unplacedPayments']>[number];

const row = (name: string, payment?: RowPayment): Row => ({
  freeAgentId: `fa_${name}` as Row['freeAgentId'],
  name,
  email: 'player@example.com',
  registeredAt: Date.parse('2027-04-28T18:00:00Z'),
  ...(payment && { payment }),
});

const OWED = { state: 'paid', refundableCents: 6_000 } as const;
const PART_REFUNDED = {
  ...{ state: 'paid', refundableCents: 4_000 },
  adjustments: ['Partly refunded ($20.00)'],
} satisfies RowPayment as RowPayment;
const REFUNDED: RowPayment = { state: 'paid', adjustments: ['Refunded'], refunded: true };
const DISPUTED: RowPayment = { state: 'paid', adjustments: ['Disputed'] };
const OFFLINE = { state: 'paid', paidOffline: true } as const;

const DELETED: Unplaced = {
  paymentId: 'payment_1' as Unplaced['paymentId'],
  amountCents: 6_000,
  paidAt: Date.parse('2026-12-27T18:00:00Z'),
  stripePaymentId: 'pi_3Q',
};

describe('the free agents who are owed a refund, on the season page', () => {
  let o: Awaited<ReturnType<typeof openSeason>>;

  const answer = async (
    rows: Row[],
    unplacedPayments?: Unplaced[],
    { hasMore = false } = {},
  ): Promise<void> => {
    o.subscription(LIST)!.emit({ rows, hasMore, ...(unplacedPayments && { unplacedPayments }) });
    await o.flush();
  };

  async function open(
    rows: Row[],
    { now = CLOSED, unplaced }: { now?: number; unplaced?: Unplaced[] } = {},
  ): Promise<void> {
    vi.useFakeTimers({ toFake: ['Date'], now });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    o = await openSeason(SEASON);
    await answer(rows, unplaced);
  }

  const panel = () => o.page.querySelector<HTMLElement>('#free-agents')!;
  const region = () => panel().querySelector('app-free-agent-refund-notice [role="status"]');
  const notice = () => text(region());
  const paragraphs = (element: HTMLElement) =>
    [...element.querySelectorAll('p')].map((paragraph) => text(paragraph));
  const rows = () => [...panel().querySelectorAll<HTMLElement>('#free-agents-list > li')];
  const refundLine = (index = 0) =>
    text(rows()[index].querySelector('[data-slot="free-agent-refund"]'));

  it('has no notice while registration is open, and gets one when it closes, without a reload', async () => {
    await open([row('Sam', OWED), row('Rosa', OFFLINE)], { now: LAST_OPEN_DAY });
    expect(notice()).toBe('');
    expect(text(panel())).not.toContain('Refund');
    expect(text(panel())).not.toContain('Return their money');

    vi.setSystemTime(CLOSED);
    document.dispatchEvent(new Event('visibilitychange'));
    await o.flush();

    expect(notice()).toBe(
      "1 free agent has paid and isn't on a team. Place them, or refund them in your organization's Stripe Dashboard.",
    );
    expect(refundLine(0)).toBe(REFUND_60);
    expect(refundLine(1)).toBe("Return their money yourself if you don't place them.");
    expect(document.activeElement).toBe(document.body);
  });

  it('counts each one who is owed, above the rows', async () => {
    await open([row('Sam', OWED), row('Theo', PART_REFUNDED), row('Devon', { state: 'due' })]);
    expect(notice()).toBe(
      "2 free agents have paid and aren't on a team. Place them, or refund them in your organization's Stripe Dashboard.",
    );
    const list = panel().querySelector('#free-agents-list')!;
    expect(region()!.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([0, 1, 2].map(refundLine)).toEqual([
      REFUND_60,
      "Refund $40.00 if you don't place them.",
      undefined,
    ]);
  });

  it('says that there may be more past the rows it has', async () => {
    await open([]);
    await answer([row('Sam', OWED)], [], { hasMore: true });
    expect(notice()).toContain('At least 1 free agent has paid');
  });

  it('speaks only of those it lists when nobody listed is owed and more are waiting', async () => {
    await open([]);
    await answer([row('Sam', REFUNDED)], [], { hasMore: true });
    expect(notice()).toBe(NOBODY_OWED.replace('waiting here', 'listed here'));
  });

  it.each([
    { what: 'unpaid', payment: { state: 'due' } as const, says: 'Payment due' },
    { what: 'refunded in full', payment: REFUNDED, says: 'Refunded' },
    { what: 'disputed in full', payment: DISPUTED, says: 'Disputed' },
    { what: 'paid offline', payment: OFFLINE, says: 'Paid offline' },
  ])('does not count one who is $what', async ({ payment, says }) => {
    await open([row('Sam', payment)]);
    expect(notice()).toBe(NOBODY_OWED);
    expect(text(rows()[0].querySelector('[data-slot="free-agent-payment"]'))).toBe(says);
    expect(refundLine() ?? '').not.toContain('Refund $');
  });

  it('follows a refund and a dispute as Stripe reports them, without a reload', async () => {
    await open([row('Sam', OWED), row('Theo', OWED)]);
    await answer([row('Sam', REFUNDED), row('Theo', OWED)]);
    expect(notice()).toContain("1 free agent has paid and isn't on a team.");
    expect(refundLine(0)).toBeUndefined();

    await answer([row('Sam', REFUNDED), row('Theo', DISPUTED)]);
    expect(notice()).toBe(NOBODY_OWED);

    await answer([row('Sam', REFUNDED), row('Theo', OWED)]);
    expect(notice()).toContain("1 free agent has paid and isn't on a team.");
    expect(refundLine(1)).toBe(REFUND_60);
  });

  it('says nothing of refunds in a season with no player price', async () => {
    await open([row('Sam')]);
    expect(region()).toBeNull();
    expect(refundLine()).toBeUndefined();
  });

  it('works with an answer that has none of the new fields', async () => {
    await open([row('Sam', { state: 'paid' })]);
    expect(rows()).toHaveLength(1);
    expect(notice()).toBe(NOBODY_OWED);
  });

  describe('a payment whose account is deleted', () => {
    it.each([
      { when: 'while registration is open', now: LAST_OPEN_DAY },
      { when: 'after it closes', now: CLOSED },
    ])('is a row of its own, with no button, $when', async ({ now }) => {
      await open([row('Sam', OWED)], { now, unplaced: [DELETED] });
      const [, deleted] = rows();
      expect(paragraphs(deleted)).toEqual([
        'Account deleted.',
        'Refund $60.00, paid Dec 27, 2026.',
        'Find it in your Stripe Dashboard: pi_3Q',
      ]);
      expect(deleted.querySelector('button, a')).toBeNull();
    });

    it('stands in for the empty text, and brings no notice', async () => {
      await open([], { unplaced: [DELETED] });
      expect(rows()).toHaveLength(1);
      expect(region()).toBeNull();
      expect(text(panel())).not.toContain('No free agents waiting');
      expect(text(o.page.querySelector('[data-testid="free-agent-count"]'))).toBe('0');

      await answer([], []);
      expect(text(panel())).toContain('No free agents waiting');
    });

    it('with no payment id from Stripe, says no more than the refund', async () => {
      await open([], { unplaced: [{ ...DELETED, stripePaymentId: undefined }] });
      expect(paragraphs(rows()[0])).toEqual([
        'Account deleted.',
        'Refund $60.00, paid Dec 27, 2026.',
      ]);
    });
  });

  describe('the place dialog', () => {
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
    const description = () =>
      text(dialog().querySelector('[data-slot="alert-dialog-description"]'));
    const openDialog = async (payment: RowPayment) => {
      await open([row('Sam', payment)]);
      rows()[0].querySelector('button')!.click();
      await o.flush();
    };

    it('says that a refunded free agent is not charged again, and places them', async () => {
      await openDialog(REFUNDED);
      expect(description()).toContain(REFUNDED_LINE);
      [...dialog().querySelectorAll('button')]
        .find((button) => text(button) === 'Place on team')!
        .click();
      await o.flush();
      expect(o.convex.calls.map(({ name, args }) => [name, args])).toEqual([
        [PLACE, { freeAgentId: 'fa_Sam', teamId: 'tm_sharks' }],
      ]);
    });

    it.each([
      { who: 'who is still owed', payment: OWED },
      { who: 'with a part refund', payment: PART_REFUNDED },
      { who: 'whose payment is disputed', payment: DISPUTED },
      { who: 'who paid offline', payment: OFFLINE },
    ])('says nothing of a refund for one $who', async ({ payment }) => {
      await openDialog(payment);
      expect(description()).not.toContain('refunded');
    });
  });
});
