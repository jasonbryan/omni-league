import { billMonthText, billStatusText, overdueBillsText } from './platform-bill-text';

describe('billMonthText', () => {
  it.each([
    { period: '2026-12', shown: 'December 2026' },
    { period: '2027-01', shown: 'January 2027' },
  ])('$period is $shown', ({ period, shown }) => {
    expect(billMonthText(period)).toBe(shown);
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
