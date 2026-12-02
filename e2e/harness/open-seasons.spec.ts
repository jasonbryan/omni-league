import { expectedOpenCards, expectedRegistrationOpenCards } from '../support/open-seasons';
import { expect, test } from '../support/fixtures';
import { VIEWPORT_AGNOSTIC } from '../support/viewport-agnostic';

const GULF_COAST = 'gulf-coast-sport-social';

const RUN = Date.parse('2026-10-30T17:00:00Z');
const UPCOMING = [
  { title: 'Coed 7v7 Rec', subtitle: 'Upcoming season' },
  { title: 'Thursday Night Coed 2s', subtitle: 'Upcoming season' },
  { title: 'Sunday Reverse Coed 4s', subtitle: 'Upcoming season' },
];

test.describe('expected Registration open cards from the demo data', VIEWPORT_AGNOSTIC, () => {
  test('lists the three Upcoming seasons by soonest deadline at the run', () => {
    expect(expectedOpenCards(GULF_COAST, RUN, RUN)).toEqual(UPCOMING);
  });

  test('dates the seasons from the run, which is the time of the call by default', () => {
    expect(expectedOpenCards(GULF_COAST, RUN)).toEqual(UPCOMING);
    const later = Date.parse('2027-06-15T18:00:00Z');
    expect(expectedOpenCards(GULF_COAST, later)).toEqual(UPCOMING);
    expect(expectedOpenCards(GULF_COAST, later, RUN)).toEqual([]);
  });

  test('keeps a season open through its deadline date and drops it the day after', () => {
    expect(expectedOpenCards(GULF_COAST, Date.parse('2027-01-16T11:59:00Z'), RUN)).toEqual(
      UPCOMING,
    );
    expect(expectedOpenCards(GULF_COAST, Date.parse('2027-01-17T12:00:00Z'), RUN)).toEqual([
      { title: 'Sunday Reverse Coed 4s', subtitle: 'Upcoming season' },
    ]);
  });

  test('is empty after the last demo deadline', () => {
    expect(expectedOpenCards(GULF_COAST, Date.parse('2027-01-20T12:00:00Z'), RUN)).toEqual([]);
  });

  test('never lists a Later, Current, or Next season, on any day from the run to the last deadline', () => {
    const DAY = 24 * 60 * 60 * 1000;
    for (let day = 0; day <= 90; day++) {
      const subtitles = expectedOpenCards(GULF_COAST, RUN + day * DAY, RUN).map(
        (card) => card.subtitle,
      );
      for (const subtitle of subtitles) expect(subtitle).toBe('Upcoming season');
    }
  });

  test('is empty for a demo organization with no published season', () => {
    expect(expectedOpenCards('port-aransas-beach-volleyball-club', RUN)).toEqual([]);
  });

  test('throws for a slug that is no demo organization', () => {
    expect(() => expectedOpenCards('no-such-organization', 0)).toThrow(
      'No demo organization has the slug no-such-organization',
    );
  });
});

test.describe(
  'expected Registration open cards with the demo tournaments',
  VIEWPORT_AGNOSTIC,
  () => {
    test('puts the open sessions of the published camps and the published tournaments, soonest deadline first, ahead of the Upcoming seasons, whose deadlines are later', () => {
      expect(expectedRegistrationOpenCards(GULF_COAST, RUN)).toEqual([
        { title: 'Junior Beach Volleyball Camp', subtitle: 'Week 1' },
        { title: 'Junior Beach Volleyball Camp', subtitle: 'Week 2' },
        { title: 'Adult Beach Skills Camp', subtitle: 'Week 1' },
        { title: 'Gulf Coast Beach Open', subtitle: 'Tournament' },
        { title: 'Junior Beach Volleyball Camp', subtitle: 'Week 3' },
        { title: 'Junior Beach Volleyball Camp', subtitle: 'Week 4' },
        { title: 'Beach Defense Camp', subtitle: 'Week 1' },
        { title: 'Gulf Coast King of the Beach', subtitle: 'Tournament' },
        { title: 'Coed 7v7 Rec', subtitle: 'Upcoming season' },
        { title: 'Thursday Night Coed 2s', subtitle: 'Upcoming season' },
        { title: 'Sunday Reverse Coed 4s', subtitle: 'Upcoming season' },
      ]);
    });

    test('leaves out the draft Winter Doubles Classic', () => {
      const titles = expectedRegistrationOpenCards(GULF_COAST, RUN).map((card) => card.title);
      expect(titles).not.toContain('Winter Doubles Classic');
    });

    test('leaves out the draft Fall Break Camp', () => {
      const titles = expectedRegistrationOpenCards(GULF_COAST, RUN).map((card) => card.title);
      expect(titles).not.toContain('Fall Break Camp');
    });

    test('is empty for a demo organization with no published season, tournament, or camp', () => {
      expect(expectedRegistrationOpenCards('port-aransas-beach-volleyball-club', RUN)).toEqual([]);
    });
  },
);
