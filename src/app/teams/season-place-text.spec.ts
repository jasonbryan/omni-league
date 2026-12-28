import { ordinalText } from '../organizations/ordinal';
import { seasonPlaceText } from './season-place-text';

const table = (hasResult: boolean, ...rows: readonly (readonly [number, string])[]) => ({
  columns: [],
  rows: rows.map(([place, name]) => ({ place, name, cells: [] })),
  hasResult,
  note: '',
});

const STANDINGS = table(
  true,
  [1, 'Shore Thing'],
  [2, 'Driftline'],
  [2, 'Tide Pool'],
  [4, 'Sandstorm'],
);

describe('ordinalText', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [103, '103rd'],
  ])('writes %i as %s', (place, written) => {
    expect(ordinalText(place)).toBe(written);
  });
});

describe('seasonPlaceText', () => {
  it('writes the team’s place among all the teams', () => {
    expect(seasonPlaceText(STANDINGS, 'Shore Thing')).toBe('1st of 4');
    expect(seasonPlaceText(STANDINGS, 'Sandstorm')).toBe('4th of 4');
  });

  it('says when the place is shared', () => {
    expect(seasonPlaceText(STANDINGS, 'Driftline')).toBe('Tied for 2nd of 4');
    expect(seasonPlaceText(STANDINGS, 'Tide Pool')).toBe('Tied for 2nd of 4');
  });

  it.each([
    ['no answer yet', undefined],
    ['no standings', null],
    ['no result in the season', table(false, [1, 'Shore Thing'])],
    ['no row for the team', table(true, [1, 'Driftline'])],
    ['no published game', table(false)],
  ])('writes nothing with %s', (_label, standings) => {
    expect(seasonPlaceText(standings, 'Shore Thing')).toBeNull();
  });
});
