import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  AGE_GROUPS,
  GENDERS,
  STANDARD_LEVEL_LABELS,
  ageGroupLabel,
  ageGroupValidator,
  customLevelLabel,
  deriveDivisionFromName,
  divisionLabel,
  formatLabel,
  genderLabel,
  genderName,
  genderValidator,
  isLevelOfSport,
  isPlayersPerSideOfSport,
  isYouth,
  levelLabel,
  levelsOfSport,
  playersPerSideOfSport,
  standardLevelValidator,
} from './divisions';
import { SPORT_NAMES, type Sport } from './sports';

const sports = Object.keys(SPORT_NAMES) as Sport[];

describe('gender', () => {
  test('lists Coed, Men, and Women, with no Open gender', () => {
    expect([...GENDERS]).toEqual(['coed', 'mens', 'womens']);
    expect(GENDERS.map((gender) => genderLabel(gender))).toEqual(['Coed', 'Men', 'Women']);
  });

  test('reads Men and Women as Boys and Girls for a youth age group', () => {
    expect(GENDERS.map((gender) => genderLabel(gender, 'u12'))).toEqual(['Coed', 'Boys', 'Girls']);
    expect(GENDERS.map((gender) => genderLabel(gender, 'adult'))).toEqual(['Coed', 'Men', 'Women']);
    expect(genderLabel('mens', 'over40')).toBe('Men');
  });

  test('names a gender for adults and for youth the same way the label does', () => {
    expect(GENDERS.map((gender) => genderName(gender, false))).toEqual(['Coed', 'Men', 'Women']);
    expect(GENDERS.map((gender) => genderName(gender, true))).toEqual(['Coed', 'Boys', 'Girls']);
  });

  test('the validator accepts exactly the gender keys', () => {
    expect(genderValidator.members.map((member) => member.value)).toEqual([...GENDERS]);
  });
});

describe('standard levels', () => {
  test('are the ladder of each sport, in order', () => {
    expect(levelsOfSport('beachVolleyball')).toEqual(['rec', 'b', 'bb', 'a', 'aa', 'open']);
    expect(levelsOfSport('soccer')).toEqual(['rec', 'intermediate', 'competitive']);
    expect(levelsOfSport('softball')).toEqual(['rec', 'intermediate', 'competitive']);
  });

  test('have a label for every key of every list', () => {
    expect(levelsOfSport('beachVolleyball').map(levelLabel)).toEqual([
      'Rec',
      'B',
      'BB',
      'A',
      'AA',
      'Open',
    ]);
    for (const sport of ['soccer', 'softball'] as const) {
      expect(levelsOfSport(sport).map(levelLabel)).toEqual(['Rec', 'Intermediate', 'Competitive']);
    }
    for (const sport of sports) {
      for (const level of levelsOfSport(sport)) {
        expect(STANDARD_LEVEL_LABELS[level]).toBeTruthy();
      }
    }
  });

  test('answers whether a level belongs to a sport', () => {
    expect(isLevelOfSport('beachVolleyball', 'bb')).toBe(true);
    expect(isLevelOfSport('beachVolleyball', 'competitive')).toBe(false);
    expect(isLevelOfSport('soccer', 'open')).toBe(false);
    expect(isLevelOfSport('softball', 'intermediate')).toBe(true);
  });

  test('the validator accepts exactly the union of every sport’s keys', () => {
    const literals = standardLevelValidator.members.map((member) => member.value).sort();
    const keys = [...new Set(sports.flatMap((sport) => levelsOfSport(sport)))].sort();
    expect(literals).toEqual(keys);
  });
});

describe('age groups', () => {
  test('are Adult, 30+ to 60+, then U6 to U19, in order', () => {
    expect(AGE_GROUPS.map((group) => group.key)).toEqual([
      'adult',
      'over30',
      'over35',
      'over40',
      'over50',
      'over55',
      'over60',
      ...Array.from({ length: 14 }, (_, index) => `u${index + 6}`),
    ]);
    expect(AGE_GROUPS.map((group) => group.label)).toEqual([
      'Adult',
      '30+',
      '35+',
      '40+',
      '50+',
      '55+',
      '60+',
      ...Array.from({ length: 14 }, (_, index) => `U${index + 6}`),
    ]);
    expect(AGE_GROUPS[0].key).toBe('adult');
  });

  test('labels each key', () => {
    expect(ageGroupLabel('adult')).toBe('Adult');
    expect(ageGroupLabel('over30')).toBe('30+');
    expect(ageGroupLabel('u19')).toBe('U19');
  });

  test('treats only U6 to U19 as youth', () => {
    const youth = AGE_GROUPS.filter((group) => isYouth(group.key)).map((group) => group.key);
    expect(youth).toEqual(Array.from({ length: 14 }, (_, index) => `u${index + 6}`));
    expect(isYouth('adult')).toBe(false);
    expect(isYouth('over60')).toBe(false);
  });

  test('the validator accepts exactly the age group keys', () => {
    expect(ageGroupValidator.members.map((member) => member.value)).toEqual(
      AGE_GROUPS.map((group) => group.key),
    );
  });
});

describe('players per side', () => {
  test('is a range per sport', () => {
    expect(playersPerSideOfSport('beachVolleyball')).toEqual([2, 3, 4, 5, 6]);
    expect(playersPerSideOfSport('soccer')).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(playersPerSideOfSport('softball')).toEqual([9, 10]);
  });

  test('accepts whole numbers in the range and nothing else', () => {
    expect(isPlayersPerSideOfSport('beachVolleyball', 2)).toBe(true);
    expect(isPlayersPerSideOfSport('beachVolleyball', 6)).toBe(true);
    expect(isPlayersPerSideOfSport('beachVolleyball', 1)).toBe(false);
    expect(isPlayersPerSideOfSport('beachVolleyball', 7)).toBe(false);
    expect(isPlayersPerSideOfSport('soccer', 4)).toBe(true);
    expect(isPlayersPerSideOfSport('soccer', 11)).toBe(true);
    expect(isPlayersPerSideOfSport('soccer', 12)).toBe(false);
    expect(isPlayersPerSideOfSport('softball', 8)).toBe(false);
    expect(isPlayersPerSideOfSport('softball', 9)).toBe(true);
    expect(isPlayersPerSideOfSport('softball', 10)).toBe(true);
    expect(isPlayersPerSideOfSport('soccer', 4.5)).toBe(false);
    expect(isPlayersPerSideOfSport('soccer', Number.NaN)).toBe(false);
  });
});

describe('format display', () => {
  test('formatLabel writes players per side as 4v4', () => {
    expect(formatLabel(4)).toBe('4v4');
    expect(formatLabel(11)).toBe('11v11');
  });
});

describe('divisionLabel', () => {
  test('joins gender, format, and level with a middle dot', () => {
    expect(
      divisionLabel({ gender: 'coed', playersPerSide: 4, levelLabel: 'BB', ageGroup: 'adult' }),
    ).toBe('Coed · 4v4 · BB');
  });

  test('adds an adult bracket after the level', () => {
    expect(
      divisionLabel({ gender: 'mens', playersPerSide: 11, levelLabel: 'Rec', ageGroup: 'over30' }),
    ).toBe('Men · 11v11 · Rec · 30+');
  });

  test('reads gender as Boys or Girls for a youth group and adds the group', () => {
    expect(
      divisionLabel({ gender: 'womens', playersPerSide: 7, levelLabel: 'Rec', ageGroup: 'u10' }),
    ).toBe('Girls · 7v7 · Rec · U10');
    expect(
      divisionLabel({ gender: 'mens', playersPerSide: 7, levelLabel: 'Rec', ageGroup: 'u10' }),
    ).toBe('Boys · 7v7 · Rec · U10');
    expect(
      divisionLabel({ gender: 'coed', playersPerSide: 5, levelLabel: 'Rec', ageGroup: 'u8' }),
    ).toBe('Coed · 5v5 · Rec · U8');
  });

  test('treats a missing age group as Adult', () => {
    expect(divisionLabel({ gender: 'womens', playersPerSide: 2, levelLabel: 'A' })).toBe(
      'Women · 2v2 · A',
    );
  });

  test('reads Women for an adult womens division', () => {
    expect(
      divisionLabel({
        gender: 'womens',
        playersPerSide: 7,
        levelLabel: 'Intermediate',
        ageGroup: 'adult',
      }),
    ).toBe('Women · 7v7 · Intermediate');
  });

  test('never reads a possessive gender word', () => {
    expect(divisionLabel({ gender: 'mens', playersPerSide: 4, levelLabel: 'B' })).not.toMatch(
      /['’]s/,
    );
  });

  test('names every age group without a trailing dot for Adult', () => {
    for (const { key, label } of AGE_GROUPS) {
      const text = divisionLabel({
        gender: 'coed',
        playersPerSide: 4,
        levelLabel: 'Rec',
        ageGroup: key,
      });
      expect(text).toBe(key === 'adult' ? 'Coed · 4v4 · Rec' : `Coed · 4v4 · Rec · ${label}`);
    }
  });
});

describe('customLevelLabel', () => {
  test('shows an organization’s level with the standard level it maps to', () => {
    expect(customLevelLabel('Gold', 'a', 'beachVolleyball')).toBe('Gold (A)');
    expect(customLevelLabel('Div 1', 'competitive', 'soccer')).toBe('Div 1 (Competitive)');
  });

  test('throws for a standard level of another sport', () => {
    expect(() => customLevelLabel('Gold', 'a', 'soccer')).toThrow();
  });
});

describe('deriveDivisionFromName', () => {
  type Derived = ReturnType<typeof deriveDivisionFromName>;
  const rows: [string, Sport, Derived][] = [
    [
      "Wednesday Women's 2s BB",
      'beachVolleyball',
      { gender: 'womens', playersPerSide: 2, level: 'bb' },
    ],
    ['Sunday Reverse Coed 4s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4 }],
    ["Men's Over-30 11v11", 'soccer', { gender: 'mens', playersPerSide: 11 }],
    ["Competitive Men's 4s", 'beachVolleyball', { gender: 'mens', playersPerSide: 4 }],
    ['Coed 7v7 Rec', 'soccer', { gender: 'coed', playersPerSide: 7, level: 'rec' }],
    ['Coed 12v12', 'soccer', { gender: 'coed' }],
    ['Play a game', 'beachVolleyball', {}],
    ["Women's A League", 'beachVolleyball', { gender: 'womens', level: 'a' }],
    ['Open Doubles', 'soccer', {}],
    ['Women’s 2s', 'beachVolleyball', { gender: 'womens', playersPerSide: 2 }],
    ['CO-ED 4s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4 }],
    ['Men’s 4’s rec', 'beachVolleyball', { gender: 'mens', playersPerSide: 4, level: 'rec' }],
    ['Coed 4s and 6s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4 }],
    ['A Coed League', 'beachVolleyball', { gender: 'coed' }],
    ['Men Over-30 11v11', 'soccer', { gender: 'mens', playersPerSide: 11 }],
    ['Tuesday Women 2s', 'beachVolleyball', { gender: 'womens', playersPerSide: 2 }],
    ["Women's 4s", 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
    ["Men's 4s", 'beachVolleyball', { gender: 'mens', playersPerSide: 4 }],
    ['MEN 4S', 'beachVolleyball', { gender: 'mens', playersPerSide: 4 }],
    ["Ladies' Night 2s", 'beachVolleyball', { gender: 'womens', playersPerSide: 2 }],
    ["Ladies' Night 2s", 'soccer', { gender: 'womens' }],
    ['Ladies’ Night 2s', 'beachVolleyball', { gender: 'womens', playersPerSide: 2 }],
    ["LADIES' 4S", 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
    ["ladies'", 'soccer', { gender: 'womens' }],
    ['Ladies Night', 'soccer', { gender: 'womens' }],
    ['LADIES', 'soccer', { gender: 'womens' }],
    ["Ladies' Rec 7v7", 'soccer', { gender: 'womens', playersPerSide: 7, level: 'rec' }],
    ["Womens' 4s", 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
    ["Mens' 4s", 'beachVolleyball', { gender: 'mens', playersPerSide: 4 }],
    ["Policemens' 4s", 'beachVolleyball', { playersPerSide: 4 }],
    ["'Ladies' Night", 'soccer', {}],
  ];

  test.each(rows)('%j (%s)', (name, sport, expected) => {
    expect(deriveDivisionFromName(name, sport)).toStrictEqual(expected);
  });

  test.each<[string, Sport, Derived]>([
    ['WOMENS 4S', 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
    ['ladies 4 v 4', 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
    ['Mens 4V4 REC', 'beachVolleyball', { gender: 'mens', playersPerSide: 4, level: 'rec' }],
    [
      'Coed Intermediate 7v7',
      'soccer',
      { gender: 'coed', playersPerSide: 7, level: 'intermediate' },
    ],
    [
      'COMPETITIVE coed 10s',
      'softball',
      { gender: 'coed', playersPerSide: 10, level: 'competitive' },
    ],
    ['coed 4s open', 'beachVolleyball', { gender: 'coed', playersPerSide: 4, level: 'open' }],
    ['Coed 6s AA', 'beachVolleyball', { gender: 'coed', playersPerSide: 6, level: 'aa' }],
    ['Coed 6s B', 'beachVolleyball', { gender: 'coed', playersPerSide: 6, level: 'b' }],
  ])('matches %j ignoring case where the rules allow', (name, sport, expected) => {
    expect(deriveDivisionFromName(name, sport)).toStrictEqual(expected);
  });

  test.each<[string, Sport]>([
    ['Coed 4s bb', 'beachVolleyball'],
    ['Coed 4s aa', 'beachVolleyball'],
    ['Coed 4s a', 'beachVolleyball'],
    ['Coed 4s b', 'beachVolleyball'],
  ])('reads lowercase letter levels in %j as ordinary words', (name, sport) => {
    expect(deriveDivisionFromName(name, sport).level).toBeUndefined();
  });

  test('matches whole words only', () => {
    expect(deriveDivisionFromName('Menstrual Recreation Opening', 'beachVolleyball')).toStrictEqual(
      {},
    );
    expect(deriveDivisionFromName('Women4s', 'beachVolleyball')).toStrictEqual({});
    expect(deriveDivisionFromName('Gladiators 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName("Women's", 'soccer')).toStrictEqual({ gender: 'womens' });
  });

  test('does not read a gender word inside a longer word', () => {
    expect(deriveDivisionFromName("Policemen's 4s", 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Policemens 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Policemen 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Menstrual', 'soccer')).toStrictEqual({});
    expect(deriveDivisionFromName('Mentors 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Intercoed 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Superladies 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('Ladiesman 4s', 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName("Superladies' 4s", 'beachVolleyball')).toStrictEqual({
      playersPerSide: 4,
    });
  });

  test('takes the first level in the name', () => {
    expect(deriveDivisionFromName('Rec Open BB', 'beachVolleyball').level).toBe('rec');
    expect(deriveDivisionFromName('BB AA', 'beachVolleyball').level).toBe('bb');
    expect(deriveDivisionFromName('Intermediate Competitive', 'soccer').level).toBe('intermediate');
  });

  test('reads a level in straight quotes', () => {
    expect(deriveDivisionFromName("Coed 'BB' 4s", 'beachVolleyball')).toStrictEqual({
      gender: 'coed',
      playersPerSide: 4,
      level: 'bb',
    });
    expect(deriveDivisionFromName("Coed 'Rec'", 'soccer')).toStrictEqual({
      gender: 'coed',
      level: 'rec',
    });
  });

  test('does not read an age group number as a format', () => {
    expect(deriveDivisionFromName('U10 Girls 7s', 'soccer')).toStrictEqual({
      gender: 'womens',
      playersPerSide: 7,
      ageGroup: 'u10',
    });
    expect(deriveDivisionFromName('U10 Girls', 'soccer')).toStrictEqual({
      gender: 'womens',
      ageGroup: 'u10',
    });
  });

  test('never reads Women as Men', () => {
    expect(deriveDivisionFromName('Women 4s', 'beachVolleyball').gender).toBe('womens');
    expect(deriveDivisionFromName('Sunday Women', 'soccer').gender).toBe('womens');
    expect(deriveDivisionFromName('Women and Men 4s', 'beachVolleyball').gender).toBe('womens');
    expect(deriveDivisionFromName('Men and Women 4s', 'beachVolleyball').gender).toBe('mens');
  });

  test('takes the earliest gender and the first format in range', () => {
    expect(deriveDivisionFromName("Women's and Men's 4s", 'beachVolleyball').gender).toBe('womens');
    expect(deriveDivisionFromName("Men and Ladies' 4s", 'beachVolleyball').gender).toBe('mens');
    expect(deriveDivisionFromName("Ladies' and Men's 4s", 'beachVolleyball').gender).toBe('womens');
    expect(deriveDivisionFromName('Coed 12s 7s', 'soccer').playersPerSide).toBe(7);
  });

  test('reads a bare number without v or s as no format', () => {
    expect(deriveDivisionFromName('Coed 4', 'beachVolleyball')).toStrictEqual({ gender: 'coed' });
    expect(deriveDivisionFromName('Coed 4v5', 'beachVolleyball')).toStrictEqual({
      gender: 'coed',
    });
  });

  test('reads a youth age group but not an adult bracket', () => {
    expect(deriveDivisionFromName("Men's Over-30 U10 4s", 'beachVolleyball')).toStrictEqual({
      gender: 'mens',
      playersPerSide: 4,
      ageGroup: 'u10',
    });
    expect(deriveDivisionFromName("Men's Over-30 4s", 'beachVolleyball')).toStrictEqual({
      gender: 'mens',
      playersPerSide: 4,
    });
    expect(deriveDivisionFromName('40+ Coed 6s', 'beachVolleyball')).toStrictEqual({
      gender: 'coed',
      playersPerSide: 6,
    });
  });

  describe('boys, girls, co-rec, and youth age groups', () => {
    const youthRows: [string, Sport, Derived][] = [
      ['U10 Girls 7v7', 'soccer', { gender: 'womens', playersPerSide: 7, ageGroup: 'u10' }],
      ['U12 Boys Fall Rec', 'soccer', { gender: 'mens', level: 'rec', ageGroup: 'u12' }],
      ['u10 boys', 'soccer', { gender: 'mens', ageGroup: 'u10' }],
      ['U19 Girls 11v11', 'soccer', { gender: 'womens', playersPerSide: 11, ageGroup: 'u19' }],
      ['U6 Coed 4v4', 'soccer', { gender: 'coed', playersPerSide: 4, ageGroup: 'u6' }],
      ['U14 Girls 2s', 'beachVolleyball', { gender: 'womens', playersPerSide: 2, ageGroup: 'u14' }],
      ['U12 Boys 10s', 'softball', { gender: 'mens', playersPerSide: 10, ageGroup: 'u12' }],
      ['Under 10s', 'soccer', { ageGroup: 'u10' }],
      ['Under 10s 7v7', 'soccer', { playersPerSide: 7, ageGroup: 'u10' }],
      ['Under-10s Girls', 'soccer', { gender: 'womens', ageGroup: 'u10' }],
      ['Under 10', 'soccer', { ageGroup: 'u10' }],
      ["Under 10's", 'soccer', { ageGroup: 'u10' }],
      ['U-10s', 'soccer', { ageGroup: 'u10' }],
      ['U9/U10 Coed 6v6', 'soccer', { gender: 'coed', playersPerSide: 6, ageGroup: 'u9' }],
      ['Under 5s', 'soccer', {}],
      ['U5 Coed 5v5', 'soccer', { gender: 'coed', playersPerSide: 5 }],
      ["U21 Men's 11v11", 'soccer', { gender: 'mens', playersPerSide: 11 }],
      ['U 10 Girls', 'soccer', { gender: 'womens', ageGroup: 'u10' }],
      ['U 10s', 'soccer', { ageGroup: 'u10' }],
      ['Under  10s', 'soccer', { ageGroup: 'u10' }],
      ['U - 10s', 'soccer', { ageGroup: 'u10' }],
      ['U10G', 'soccer', {}],
      ['Under10s', 'soccer', {}],
      ['Undertow 4s', 'beachVolleyball', { playersPerSide: 4 }],
      ['Under the Lights 7v7', 'soccer', { playersPerSide: 7 }],
      ['Thunder 10s', 'softball', { playersPerSide: 10 }],
    ];

    const genderRows: [string, Sport, Derived][] = [
      ["Men's Over-30 11v11", 'soccer', { gender: 'mens', playersPerSide: 11 }],
      ['Boys 7s', 'soccer', { gender: 'mens', playersPerSide: 7 }],
      ['Girls Night 2s', 'beachVolleyball', { gender: 'womens', playersPerSide: 2 }],
      ["Girls' 4s", 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
      ['Boy’s 4s', 'beachVolleyball', { gender: 'mens', playersPerSide: 4 }],
      ["Girl's 4s", 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
      ['Girls and Men 4s', 'beachVolleyball', { gender: 'womens', playersPerSide: 4 }],
      ['Boysenberry 4s', 'beachVolleyball', { playersPerSide: 4 }],
      ['Playgirls 4s', 'beachVolleyball', { playersPerSide: 4 }],
      ['Girl 4s', 'beachVolleyball', { playersPerSide: 4 }],
      ['Boy 4s', 'beachVolleyball', { playersPerSide: 4 }],
    ];

    const coRecRows: [string, Sport, Derived][] = [
      ['Co-Rec', 'soccer', { gender: 'coed', level: 'rec' }],
      ['Co-Rec 6s', 'beachVolleyball', { gender: 'coed', playersPerSide: 6, level: 'rec' }],
      ['CoRec 7v7', 'soccer', { gender: 'coed', playersPerSide: 7, level: 'rec' }],
      ['CO-REC 10s', 'softball', { gender: 'coed', playersPerSide: 10, level: 'rec' }],
      [
        'Co-Rec Competitive 7v7',
        'soccer',
        { gender: 'coed', playersPerSide: 7, level: 'competitive' },
      ],
      [
        'Competitive Co-Rec 7v7',
        'soccer',
        { gender: 'coed', playersPerSide: 7, level: 'competitive' },
      ],
      ['Co-Rec BB 4s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4, level: 'bb' }],
      ['Co-Rec A 4s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4, level: 'a' }],
      ['Co Rec 6s', 'beachVolleyball', { playersPerSide: 6, level: 'rec' }],
      ['Co-Rec Men 4s', 'beachVolleyball', { gender: 'coed', playersPerSide: 4, level: 'rec' }],
      ['Under 10s Co-Rec', 'soccer', { gender: 'coed', level: 'rec', ageGroup: 'u10' }],
      ['Corecs 4s', 'beachVolleyball', { playersPerSide: 4 }],
      ['Co-Rec Intermediate Competitive', 'soccer', { gender: 'coed', level: 'intermediate' }],
    ];

    test.each([...youthRows, ...genderRows, ...coRecRows])('%j (%s)', (name, sport, expected) => {
      expect(deriveDivisionFromName(name, sport)).toStrictEqual(expected);
    });

    test('fills only an age group the list offers', () => {
      expect(deriveDivisionFromName('U5 Coed', 'soccer').ageGroup).toBeUndefined();
      expect(deriveDivisionFromName('U20 Coed', 'soccer').ageGroup).toBeUndefined();
      expect(deriveDivisionFromName('U07', 'soccer').ageGroup).toBeUndefined();
      expect(deriveDivisionFromName('U6', 'soccer').ageGroup).toBe('u6');
      expect(deriveDivisionFromName('U19', 'soccer').ageGroup).toBe('u19');
    });

    test('takes the first age group word that names an offered group', () => {
      expect(deriveDivisionFromName('Under 5s U12', 'soccer').ageGroup).toBe('u12');
      expect(deriveDivisionFromName('U12 U10', 'soccer').ageGroup).toBe('u12');
    });
  });

  test('gives nothing for an empty name', () => {
    expect(deriveDivisionFromName('', 'softball')).toStrictEqual({});
  });
});

describe('imports', () => {
  test('divisions.ts imports only convex/values and ./sports, so the app can import it', () => {
    const source = readFileSync(new URL('./divisions.ts', import.meta.url), 'utf8');
    const specifiers = [...source.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gms)].map(
      (match) => match[1],
    );
    expect(specifiers.sort()).toEqual(['./sports', 'convex/values']);
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });
});
