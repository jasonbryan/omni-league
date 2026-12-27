import { billMonthText, billStatusText } from './platform-bill-text';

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
  });
});
