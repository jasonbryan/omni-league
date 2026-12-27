import { describe, expect, test } from 'vitest';
import { placePassesOn } from './placeReuse';
import { startOfDateAtUtcMinus12 } from './registration';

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

  const FIRST_GAME = '2027-02-20T09:00:00Z';
  test.each([
    ['the last moment before the first game', '2027-02-20T08:59:59.999Z', true],
    ['the moment the first game is made', FIRST_GAME, false],
    ['later, before the start date', '2027-02-21T00:00:00Z', false],
  ])('in a tournament with games, at %s', (_, at, passesOn) => {
    const tournament = { ...START, firstGameAt: Date.parse(FIRST_GAME) };
    expect(placePassesOn(tournament, Date.parse(at))).toBe(passesOn);
  });

  test('a first game made after the start date changes nothing', () => {
    const tournament = { ...START, firstGameAt: Date.parse('2027-03-05T00:00:00Z') };
    expect(placePassesOn(tournament, Date.parse('2027-03-02T00:00:00Z'))).toBe(false);
  });

  test.each([
    ['the last moment before the first start date came', '2027-02-10T11:59:59.999Z', true],
    ['the moment it came', '2027-02-10T12:00:00Z', false],
    ['later, before the start date it moved to', '2027-02-20T00:00:00Z', false],
  ])('with a start date that has come and moved later, at %s', (_, at, passesOn) => {
    const tournament = { ...START, firstStartAt: startOfDateAtUtcMinus12('2027-02-10') };
    expect(placePassesOn(tournament, Date.parse(at))).toBe(passesOn);
  });
});
