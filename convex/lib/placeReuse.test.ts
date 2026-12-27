import { describe, expect, test } from 'vitest';
import { placePassesOn } from './placeReuse';

const START = { startDate: '2027-03-01' };

describe('placePassesOn', () => {
  test.each([
    ['months before the season', '2026-12-01T00:00:00Z', true],
    ['the last moment before the start date reaches UTC−12', '2027-03-01T11:59:59.999Z', true],
    ['the first moment of the start date in UTC−12', '2027-03-01T12:00:00Z', false],
    ['later in the season', '2027-04-01T00:00:00Z', false],
  ])('at %s', (_, at, passesOn) => {
    expect(placePassesOn(START, Date.parse(at))).toBe(passesOn);
  });
});
