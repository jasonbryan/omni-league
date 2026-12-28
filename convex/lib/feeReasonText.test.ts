import { describe, expect, test } from 'vitest';
import { feeReasonText } from './feeReasonText';

describe('feeReasonText', () => {
  test.each([
    { reason: 'free_season', count: 1, shown: 'Free season: 1 player' },
    { reason: 'free_season', count: 3, shown: 'Free season: 3 players' },
    { reason: 'free_season', count: 1200, shown: 'Free season: 1,200 players' },
    {
      reason: 'team_only_late_addition',
      count: 1,
      shown: 'Player added after the team paid: 1 player',
    },
    {
      reason: 'team_only_late_addition',
      count: 2,
      shown: 'Player added after the team paid: 2 players',
    },
    { reason: 'shortfall', count: 1, shown: "Fee a payment couldn't fully carry: 1 payment" },
    { reason: 'shortfall', count: 2, shown: "Fee a payment couldn't fully carry: 2 payments" },
    { reason: 'offline', count: 1, shown: 'Marked paid offline: 1 payment' },
    { reason: 'offline', count: 2, shown: 'Marked paid offline: 2 payments' },
    { reason: 'a_later_reason', count: 2, shown: 'Other platform fees: 2 fees' },
  ])('says "$shown"', ({ reason, count, shown }) => {
    expect(feeReasonText({ reason, count, parent: 'season' })).toBe(shown);
  });

  test.each([
    { reason: 'free_season', count: 1, shown: 'Free tournament: 1 player' },
    { reason: 'free_season', count: 2, shown: 'Free tournament: 2 players' },
    { reason: 'shortfall', count: 1, shown: "Fee a payment couldn't fully carry: 1 payment" },
    {
      reason: 'team_only_late_addition',
      count: 1,
      shown: 'Player added after the team paid: 1 player',
    },
    { reason: 'a_later_reason', count: 2, shown: 'Other platform fees: 2 fees' },
  ])('says "$shown" of a tournament', ({ reason, count, shown }) => {
    expect(feeReasonText({ reason, count, parent: 'tournament' })).toBe(shown);
  });

  test.each([
    { reason: 'free_season', count: 1, shown: 'Free registration: 1 registrant' },
    { reason: 'free_season', count: 3, shown: 'Free registration: 3 registrants' },
    { reason: 'offline', count: 2, shown: 'Marked paid offline: 2 payments' },
    { reason: 'a_later_reason', count: 1, shown: 'Other platform fees: 1 fee' },
  ])('says "$shown" of a camp or a training program', ({ reason, count, shown }) => {
    expect(feeReasonText({ reason, count, parent: 'program' })).toBe(shown);
  });
});
