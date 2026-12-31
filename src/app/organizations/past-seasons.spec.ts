import { splitPastSeasons } from './past-seasons';

const names = (seasons: readonly { name: string }[]) => seasons.map((season) => season.name);

// The season's last day is Jan 6, so the seven full days after it are Jan 7 to Jan 13 at UTC-12.
const LAST_MOMENT_OF_JAN_13 = Date.parse('2027-01-14T11:59:59.999Z');
const FIRST_MOMENT_OF_JAN_14 = Date.parse('2027-01-14T12:00:00Z');

describe('splitPastSeasons', () => {
  const ended = { name: 'Fall 2026', endDate: '2027-01-06', status: 'published' as const };

  it('keeps a season current through the seventh full day after its end date', () => {
    const { current, past } = splitPastSeasons([ended], LAST_MOMENT_OF_JAN_13);
    expect([names(current), names(past)]).toEqual([['Fall 2026'], []]);
  });

  it('makes it past on the eighth day', () => {
    const { current, past } = splitPastSeasons([ended], FIRST_MOMENT_OF_JAN_14);
    expect([names(current), names(past)]).toEqual([[], ['Fall 2026']]);
  });

  it('counts the days across a month, a year, and a leap day', () => {
    const past = (endDate: string, today: string) =>
      splitPastSeasons([{ endDate }], Date.parse(`${today}T12:00:00Z`)).past.length === 1;
    expect(past('2026-12-28', '2027-01-04')).toBe(false);
    expect(past('2026-12-28', '2027-01-05')).toBe(true);
    expect(past('2028-02-25', '2028-03-03')).toBe(false);
    expect(past('2028-02-25', '2028-03-04')).toBe(true);
  });

  it('never makes a draft past', () => {
    const draft = { name: 'Abandoned', endDate: '2020-01-01', status: 'draft' as const };
    const { current, past } = splitPastSeasons([draft], FIRST_MOMENT_OF_JAN_14);
    expect([names(current), names(past)]).toEqual([['Abandoned'], []]);
  });

  it('keeps the order it is given in each group, and reads a season with no status as published', () => {
    const seasons = [
      { name: 'Summer 2027', endDate: '2027-08-25' },
      { name: 'Fall 2026', endDate: '2026-11-15' },
      { name: 'Long winter', endDate: '2027-03-01' },
      { name: 'Summer 2026', endDate: '2026-08-30' },
    ];
    const { current, past } = splitPastSeasons(seasons, FIRST_MOMENT_OF_JAN_14);
    expect(names(current)).toEqual(['Summer 2027', 'Long winter']);
    expect(names(past)).toEqual(['Fall 2026', 'Summer 2026']);
  });
});
