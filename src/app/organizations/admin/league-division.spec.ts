import type { Id } from '../../../../convex/_generated/dataModel';
import { filledFromNameMessage, LeagueDivision } from './league-division';

const GOLD = { customLevelId: 'gold' as Id<'customLevels'>, standardLevel: 'a' as const };

const NAME = 'Wednesday Women 2s BB';

describe('LeagueDivision', () => {
  it('starts as Coed, Rec, and Adult with no format and no minimum', () => {
    const division = new LeagueDivision();
    expect([
      division.gender(),
      division.playersPerSide(),
      division.level(),
      division.ageGroup(),
      division.minimumText(),
      division.filledFromName(),
    ]).toEqual(['coed', null, 'rec', 'adult', '', []]);
  });

  describe('filling in from the name', () => {
    it('sets gender, format, and level where the name states them', () => {
      const division = new LeagueDivision();
      division.fillFromName(NAME, 'beachVolleyball');
      expect([division.gender(), division.playersPerSide(), division.level()]).toEqual([
        'womens',
        2,
        'bb',
      ]);
      expect(division.filledFromName()).toEqual(['gender', 'format', 'level']);
    });

    it('leaves a field the name does not state at its default', () => {
      const division = new LeagueDivision();
      division.fillFromName('Sunday Night Sand', 'beachVolleyball');
      expect([division.gender(), division.playersPerSide(), division.level()]).toEqual([
        'coed',
        null,
        'rec',
      ]);
      expect(division.filledFromName()).toEqual([]);
    });

    it('never overwrites a field the organizer chose by hand, and fills the rest', () => {
      const division = new LeagueDivision();
      division.chooseGender('coed');
      division.fillFromName(NAME, 'beachVolleyball');
      expect(division.gender()).toBe('coed');
      expect([division.playersPerSide(), division.level()]).toEqual([2, 'bb']);
      expect(division.filledFromName()).toEqual(['format', 'level']);
    });

    it('fills a field again when the name changes, until the organizer chooses it', () => {
      const division = new LeagueDivision();
      division.fillFromName('Coed 4s', 'beachVolleyball');
      expect(division.playersPerSide()).toBe(4);
      division.fillFromName('Coed 6s', 'beachVolleyball');
      expect(division.playersPerSide()).toBe(6);
      division.chooseFormat(3);
      division.fillFromName('Coed 2s', 'beachVolleyball');
      expect(division.playersPerSide()).toBe(3);
    });

    it('returns a filled field to its default when the edited name no longer states it', () => {
      const division = new LeagueDivision();
      division.fillFromName('Women 2s BB', 'beachVolleyball');
      division.fillFromName('Women league', 'beachVolleyball');
      expect([division.gender(), division.playersPerSide(), division.level()]).toEqual([
        'womens',
        null,
        'rec',
      ]);
      expect(division.filledFromName()).toEqual(['gender']);
    });

    it('keeps a field the organizer chose when the edited name no longer states it', () => {
      const division = new LeagueDivision();
      division.fillFromName('Women 2s BB', 'beachVolleyball');
      division.chooseLevel('a');
      division.fillFromName('Women 2s', 'beachVolleyball');
      expect(division.level()).toBe('a');
    });

    it('stops counting a field as filled once the organizer chooses it', () => {
      const division = new LeagueDivision();
      division.fillFromName(NAME, 'beachVolleyball');
      division.chooseLevel('a');
      expect(division.filledFromName()).toEqual(['gender', 'format']);
    });

    it('fills the age group with gender and format from a youth name', () => {
      const division = new LeagueDivision();
      division.fillFromName('U10 Girls 7v7', 'soccer');
      expect([
        division.gender(),
        division.playersPerSide(),
        division.level(),
        division.ageGroup(),
      ]).toEqual(['womens', 7, 'rec', 'u10']);
      expect(division.filledFromName()).toEqual(['gender', 'format', 'ageGroup']);
    });

    it('never replaces an age group the organizer chose by hand', () => {
      const division = new LeagueDivision();
      division.setAgeGroup('u15');
      division.fillFromName('U12 Girls', 'soccer');
      expect(division.ageGroup()).toBe('u15');
      expect(division.filledFromName()).toEqual(['gender']);
    });

    it('returns a filled age group to Adult when the edited name no longer states it', () => {
      const division = new LeagueDivision();
      division.fillFromName('U10 Girls', 'soccer');
      division.fillFromName('Girls', 'soccer');
      expect(division.ageGroup()).toBe('adult');
      expect(division.filledFromName()).toEqual(['gender']);
    });

    it('keeps an age group chosen by hand when the edited name no longer states it', () => {
      const division = new LeagueDivision();
      division.fillFromName('U10 Girls', 'soccer');
      division.setAgeGroup('u14');
      division.fillFromName('Girls', 'soccer');
      expect(division.ageGroup()).toBe('u14');
    });

    it('stops counting an age group as filled once the organizer chooses it', () => {
      const division = new LeagueDivision();
      division.fillFromName('U10 Girls', 'soccer');
      division.setAgeGroup('u10');
      expect(division.filledFromName()).toEqual(['gender']);
    });

    it('fills Level over the default only when the name states one', () => {
      const division = new LeagueDivision();
      division.fillFromName('Co-Rec Competitive 7v7', 'soccer');
      expect([division.gender(), division.level()]).toEqual(['coed', 'competitive']);
    });

    it('does nothing before a sport is chosen', () => {
      const division = new LeagueDivision();
      division.fillFromName(NAME, null);
      expect(division.gender()).toBe('coed');
      expect(division.playersPerSide()).toBeNull();
      expect(division.filledFromName()).toEqual([]);
    });
  });

  describe('changing the sport', () => {
    function chosenSixAndBb() {
      const division = new LeagueDivision();
      division.chooseGender('mens');
      division.chooseFormat(6);
      division.chooseLevel('bb');
      division.setAgeGroup('over40');
      return division;
    }

    it('keeps a format the new sport has and resets a level it does not to Rec', () => {
      const division = chosenSixAndBb();
      division.sportChanged('soccer');
      expect(division.playersPerSide()).toBe(6);
      expect(division.level()).toBe('rec');
    });

    it('clears a format the new sport does not have', () => {
      const division = chosenSixAndBb();
      division.sportChanged('softball');
      expect(division.playersPerSide()).toBeNull();
      expect(division.level()).toBe('rec');
    });

    it('keeps gender and age group, and a level both sports have', () => {
      const division = chosenSixAndBb();
      division.chooseLevel('competitive');
      division.sportChanged('softball');
      expect([division.gender(), division.ageGroup(), division.level()]).toEqual([
        'mens',
        'over40',
        'competitive',
      ]);
    });

    it('lets the name fill a format that was cleared by the change', () => {
      const division = new LeagueDivision();
      division.fillFromName('Coed 6s', 'soccer');
      expect(division.playersPerSide()).toBe(6);
      division.sportChanged('softball');
      expect(division.playersPerSide()).toBeNull();
      division.fillFromName('Coed 10s', 'softball');
      expect(division.playersPerSide()).toBe(10);
    });
  });

  it('clear() goes back to the defaults', () => {
    const division = new LeagueDivision();
    division.fillFromName(NAME, 'beachVolleyball');
    division.setAgeGroup('u12');
    division.setMinimumText('5');
    division.clear();
    expect([
      division.gender(),
      division.playersPerSide(),
      division.level(),
      division.ageGroup(),
      division.minimumText(),
      division.filledFromName(),
    ]).toEqual(['coed', null, 'rec', 'adult', '', []]);
    division.fillFromName(NAME, 'beachVolleyball');
    expect(division.gender()).toBe('womens');
  });

  describe('the minimum roster size', () => {
    it('is undefined when blank and the number when typed', () => {
      const division = new LeagueDivision();
      expect(division.minimumRosterSize()).toBeUndefined();
      division.setMinimumText('  ');
      expect(division.minimumRosterSize()).toBeUndefined();
      division.setMinimumText('6');
      expect(division.minimumRosterSize()).toBe(6);
      division.setMinimumText('abc');
      expect(division.minimumRosterSize()).toBeNaN();
    });
  });
});

describe('LeagueDivision: a custom level', () => {
  it('chooses the custom level and the standard level it filters as', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel(GOLD);
    expect([division.customLevelId(), division.level()]).toEqual([GOLD.customLevelId, 'a']);
  });

  it('is left when a standard level is chosen', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel(GOLD);
    division.chooseLevel('bb');
    expect([division.customLevelId(), division.level()]).toEqual([null, 'bb']);
  });

  it('is not overwritten by a level the name states', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel(GOLD);
    division.fillFromName('Tuesday BB', 'beachVolleyball');
    expect([division.customLevelId(), division.level()]).toEqual([GOLD.customLevelId, 'a']);
  });

  it('is cleared with Level reset to Rec when the sport changes, even to a sport with its standard level', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel({ customLevelId: GOLD.customLevelId, standardLevel: 'rec' });
    division.sportChanged('soccer');
    expect([division.customLevelId(), division.level()]).toEqual([null, 'rec']);
    division.fillFromName('Tuesday Competitive', 'soccer');
    expect(division.level()).toBe('competitive');
  });

  it('undo restores the level chosen before, and forgets the custom level', () => {
    const division = new LeagueDivision();
    division.chooseLevel('bb');
    division.chooseCustomLevel(GOLD);
    division.undoCustomLevel(GOLD.customLevelId);
    expect([division.customLevelId(), division.level()]).toEqual([null, 'bb']);
  });

  it('undo restores a level the name filled, so the name can still change it', () => {
    const division = new LeagueDivision();
    division.fillFromName('Tuesday BB', 'beachVolleyball');
    division.chooseCustomLevel(GOLD);
    division.undoCustomLevel(GOLD.customLevelId);
    expect([division.level(), division.filledFromName()]).toEqual(['bb', ['level']]);
    division.fillFromName('Tuesday AA', 'beachVolleyball');
    expect(division.level()).toBe('aa');
  });

  it('undo restores an earlier custom level', () => {
    const division = new LeagueDivision();
    const silver = { customLevelId: 'silver' as Id<'customLevels'>, standardLevel: 'b' as const };
    division.chooseCustomLevel(silver);
    division.chooseCustomLevel(GOLD);
    division.undoCustomLevel(GOLD.customLevelId);
    expect([division.customLevelId(), division.level()]).toEqual([silver.customLevelId, 'b']);
  });

  it('undo leaves the choice alone when another level was chosen since', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel(GOLD);
    division.chooseLevel('aa');
    division.undoCustomLevel(GOLD.customLevelId);
    expect([division.customLevelId(), division.level()]).toEqual([null, 'aa']);
  });

  describe('loading a saved division', () => {
    const SAVED = {
      gender: 'mens' as const,
      playersPerSide: 4,
      level: 'a' as const,
      customLevelId: GOLD.customLevelId,
      ageGroup: 'over40' as const,
      minimumRosterSize: 6,
    };

    it('sets every choice, and shows a minimum of 6 as text', () => {
      const division = new LeagueDivision();
      division.load(SAVED);
      expect([
        division.gender(),
        division.playersPerSide(),
        division.level(),
        division.customLevelId(),
        division.ageGroup(),
        division.minimumText(),
        division.filledFromName(),
      ]).toEqual(['mens', 4, 'a', GOLD.customLevelId, 'over40', '6', []]);
    });

    it('leaves the minimum blank when the saved division has none', () => {
      const division = new LeagueDivision();
      division.load({ ...SAVED, minimumRosterSize: undefined, customLevelId: undefined });
      expect([division.minimumText(), division.customLevelId()]).toEqual(['', null]);
    });

    it('replaces what was loaded or typed before', () => {
      const division = new LeagueDivision();
      division.chooseGender('womens');
      division.setMinimumText('9');
      division.load(SAVED);
      expect([division.gender(), division.minimumText()]).toEqual(['mens', '6']);
    });

    it('fills a choice from the name when the name states a different value', () => {
      const division = new LeagueDivision();
      division.load({ ...SAVED, customLevelId: undefined });
      division.fillFromName('Women 6s BB', 'beachVolleyball');
      expect([division.gender(), division.playersPerSide(), division.level()]).toEqual([
        'womens',
        6,
        'bb',
      ]);
      expect(division.filledFromName()).toEqual(['gender', 'format', 'level']);
    });

    it('keeps a saved custom level, which the name does not override', () => {
      const division = new LeagueDivision();
      division.load(SAVED);
      division.fillFromName('Women 6s BB', 'beachVolleyball');
      expect([division.level(), division.customLevelId()]).toEqual(['a', GOLD.customLevelId]);
      expect(division.filledFromName()).toEqual(['gender', 'format']);
    });

    it('says nothing about an age group the renamed league still states', () => {
      const division = new LeagueDivision();
      division.load({
        gender: 'womens',
        playersPerSide: 7,
        level: 'rec',
        ageGroup: 'u10',
      });
      division.fillFromName('U10 Girls Select 2', 'soccer');
      expect(division.filledFromName()).toEqual([]);
      expect(division.ageGroup()).toBe('u10');
    });

    it('fills the age group when the renamed name states another one', () => {
      const division = new LeagueDivision();
      division.load({
        gender: 'womens',
        playersPerSide: 7,
        level: 'rec',
        ageGroup: 'u10',
      });
      division.fillFromName('U12 Girls Fall Rec', 'soccer');
      expect(division.ageGroup()).toBe('u12');
      expect(division.filledFromName()).toEqual(['ageGroup']);
    });

    it('says nothing about a choice the name states as it already is', () => {
      const division = new LeagueDivision();
      division.load({ ...SAVED, customLevelId: undefined, level: 'bb', gender: 'womens' });
      division.fillFromName('Women 4s BB', 'beachVolleyball');
      expect(division.filledFromName()).toEqual([]);
    });
  });

  it('clear() leaves no custom level', () => {
    const division = new LeagueDivision();
    division.chooseCustomLevel(GOLD);
    division.clear();
    expect([division.customLevelId(), division.level()]).toEqual([null, 'rec']);
  });
});

describe('LeagueDivision: values saved by someone else', () => {
  const SAVED = {
    gender: 'coed' as const,
    playersPerSide: 4,
    level: 'bb' as const,
    ageGroup: 'adult' as const,
  };

  function loaded() {
    const division = new LeagueDivision();
    division.load(SAVED);
    return division;
  }

  it('lists the choices that differ from the loaded values as edited', () => {
    const division = loaded();
    expect(division.edited()).toEqual(new Set());
    division.chooseFormat(6);
    division.setAgeGroup('over40');
    division.setMinimumText('8');
    expect(division.edited()).toEqual(new Set(['format', 'ageGroup', 'minimumRosterSize']));
    division.chooseFormat(4);
    expect(division.edited()).toEqual(new Set(['ageGroup', 'minimumRosterSize']));
  });

  it('counts a custom level and a level the name filled as edited', () => {
    const division = loaded();
    division.chooseCustomLevel(GOLD);
    expect(division.edited()).toEqual(new Set(['level']));
    division.load(SAVED);
    division.fillFromName('Women 6s A', 'beachVolleyball');
    expect(division.edited()).toEqual(new Set(['gender', 'format', 'level']));
  });

  it('measures a new league against the defaults', () => {
    const division = new LeagueDivision();
    division.clear();
    expect(division.edited()).toEqual(new Set());
    division.chooseGender('mens');
    expect(division.edited()).toEqual(new Set(['gender']));
    expect(division.baseline).toBeUndefined();
  });

  it('takes the newer value into a choice that is not edited, and makes it the baseline', () => {
    const division = loaded();
    const newer = { ...SAVED, playersPerSide: 6, minimumRosterSize: 8 };
    division.takeSavedByOthers(newer);
    expect([division.playersPerSide(), division.minimumText()]).toEqual([6, '8']);
    expect(division.baseline).toEqual(newer);
    expect(division.edited()).toEqual(new Set());
  });

  it('keeps an edited choice as typed, and the newer value becomes its baseline', () => {
    const division = loaded();
    division.chooseFormat(2);
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    expect(division.playersPerSide()).toBe(2);
    expect(division.baseline?.playersPerSide).toBe(6);
    expect(division.edited()).toEqual(new Set(['format']));
  });

  it('takes a newer custom level, and drops a level the name filled before', () => {
    const division = loaded();
    division.takeSavedByOthers({ ...SAVED, level: 'a', customLevelId: GOLD.customLevelId });
    expect([division.level(), division.customLevelId()]).toEqual(['a', GOLD.customLevelId]);
    expect(division.edited()).toEqual(new Set());
  });

  it('stops the name from changing a choice whose baseline came from someone else', () => {
    const division = loaded();
    division.fillFromName('Coed 4s', 'beachVolleyball');
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
    expect(division.playersPerSide()).toBe(6);
    expect(division.filledFromName()).toEqual([]);
  });

  it('stops the name from changing an edited choice whose baseline came from someone else', () => {
    const division = loaded();
    division.fillFromName('Women 2s', 'beachVolleyball');
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.fillFromName('Women 3s', 'beachVolleyball');
    expect(division.playersPerSide()).toBe(2);
  });

  it('still fills a choice the other save did not change', () => {
    const division = loaded();
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.fillFromName('Women 4s', 'beachVolleyball');
    expect([division.gender(), division.playersPerSide()]).toEqual(['womens', 6]);
  });

  it('fills from the name again after the form loads its own save', () => {
    const division = loaded();
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.load({ ...SAVED, playersPerSide: 6 });
    division.fillFromName('Coed 4s', 'beachVolleyball');
    expect(division.playersPerSide()).toBe(4);
  });
});

describe('LeagueDivision: notes on a field another organizer changed', () => {
  const SAVED = {
    gender: 'coed' as const,
    playersPerSide: 4,
    level: 'bb' as const,
    ageGroup: 'adult' as const,
  };

  function loaded() {
    const division = new LeagueDivision();
    division.load(SAVED);
    return division;
  }

  const shown = (division: LeagueDivision) =>
    Object.fromEntries(
      Object.entries(division.notes)
        .map(([detail, note]) => [detail, note()] as const)
        .filter(([, note]) => note !== null),
    );

  it('gives a choice that is not edited the newer value and no note', () => {
    const division = loaded();
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6, minimumRosterSize: 8 });
    expect(shown(division)).toEqual({});
  });

  it('notes an edited choice with the newer value as the field labels it', () => {
    const division = loaded();
    division.chooseGender('mens');
    division.chooseFormat(2);
    division.chooseLevel('a');
    division.setAgeGroup('over40');
    division.setMinimumText('5');
    division.takeSavedByOthers({
      gender: 'womens',
      playersPerSide: 6,
      level: 'aa',
      ageGroup: 'u10',
      minimumRosterSize: 8,
    });
    expect(shown(division)).toEqual({
      gender: { kind: 'changed', value: 'Women' },
      format: { kind: 'changed', value: '6v6' },
      level: { kind: 'changed', value: 'AA' },
      ageGroup: { kind: 'changed', value: 'U10' },
      minimumRosterSize: { kind: 'changed', value: '8' },
    });
  });

  it('labels a newer custom level by its name', () => {
    const division = loaded();
    division.chooseLevel('a');
    division.takeSavedByOthers({
      ...SAVED,
      level: 'a',
      customLevelId: GOLD.customLevelId,
      customLevelName: 'Gold',
    });
    expect(division.notes.level()).toEqual({ kind: 'changed', value: 'Gold' });
  });

  it('says a minimum was cleared when the newer save has none', () => {
    const division = new LeagueDivision();
    division.load({ ...SAVED, minimumRosterSize: 6 });
    division.setMinimumText('7');
    division.takeSavedByOthers(SAVED);
    expect(division.notes.minimumRosterSize()).toEqual({ kind: 'changed', value: null });
  });

  it('shows no note when the edited value is the newer value', () => {
    const division = loaded();
    division.chooseFormat(6);
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    expect(shown(division)).toEqual({});
    expect(division.edited().size).toBe(0);
  });

  it('replaces a note with the next newer value, and drops it when the newer value is the edit', () => {
    const division = loaded();
    division.chooseFormat(2);
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 8 });
    expect(division.notes.format()).toEqual({ kind: 'changed', value: '8v8' });
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 2 });
    expect(division.notes.format()).toBeNull();
  });

  it('clears a note when its field is changed', () => {
    const division = loaded();
    division.chooseGender('mens');
    division.chooseFormat(2);
    division.chooseLevel('a');
    division.setAgeGroup('over40');
    division.setMinimumText('5');
    division.takeSavedByOthers({
      gender: 'womens',
      playersPerSide: 6,
      level: 'aa',
      ageGroup: 'u10',
      minimumRosterSize: 8,
    });
    division.chooseGender('coed');
    division.chooseFormat(3);
    division.chooseCustomLevel(GOLD);
    division.setAgeGroup('over50');
    division.setMinimumText('9');
    expect(shown(division)).toEqual({});
  });

  it('keeps the notes of fields that are not changed', () => {
    const division = loaded();
    division.chooseGender('mens');
    division.chooseFormat(2);
    division.takeSavedByOthers({ ...SAVED, gender: 'womens', playersPerSide: 6 });
    division.chooseFormat(3);
    expect(Object.keys(shown(division))).toEqual(['gender']);
  });

  it('clears every note when the form loads its own save', () => {
    const division = loaded();
    division.chooseFormat(2);
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.load({ ...SAVED, playersPerSide: 2 });
    expect(shown(division)).toEqual({});
  });

  it('clears every note for a new league', () => {
    const division = loaded();
    division.chooseFormat(2);
    division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
    division.clear();
    expect(shown(division)).toEqual({});
  });

  describe('a name that states a different value', () => {
    function afterOthersSaved6() {
      const division = loaded();
      division.takeSavedByOthers({ ...SAVED, playersPerSide: 6 });
      return division;
    }

    it('keeps the other value and notes that the name did not change it', () => {
      const division = afterOthersSaved6();
      division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
      expect(division.playersPerSide()).toBe(6);
      expect(division.notes.format()).toEqual({ kind: 'rename', value: '6v6' });
    });

    it('clears the note when the name stops stating a different value', () => {
      const division = afterOthersSaved6();
      division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
      division.fillFromName('Sunday Coed 6s', 'beachVolleyball');
      expect(division.notes.format()).toBeNull();
      division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
      division.fillFromName('Sunday Sand', 'beachVolleyball');
      expect(division.notes.format()).toBeNull();
    });

    it('clears the note when the format is chosen', () => {
      const division = afterOthersSaved6();
      division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
      division.chooseFormat(4);
      expect(division.notes.format()).toBeNull();
    });

    it('keeps the changed note on a format the name filled before the other save', () => {
      const division = loaded();
      division.fillFromName('Sunday Coed 6s', 'beachVolleyball');
      division.takeSavedByOthers({ ...SAVED, playersPerSide: 8 });
      division.fillFromName('Sunday Coed 3s', 'beachVolleyball');
      expect(division.playersPerSide()).toBe(6);
      expect(division.notes.format()).toEqual({ kind: 'changed', value: '8v8' });
    });

    it('notes only the choices the other save changed, and still fills the others', () => {
      const division = afterOthersSaved6();
      division.fillFromName('Sunday Women 4s', 'beachVolleyball');
      expect(division.gender()).toBe('womens');
      expect(shown(division)).toEqual({ format: { kind: 'rename', value: '6v6' } });
    });

    it('keeps an age group another organizer saved, and notes that the name did not change it', () => {
      const division = loaded();
      division.takeSavedByOthers({ ...SAVED, ageGroup: 'u10' });
      division.fillFromName('Sunday U12 Coed 4s', 'beachVolleyball');
      expect(division.ageGroup()).toBe('u10');
      expect(division.notes.ageGroup()).toEqual({ kind: 'rename', value: 'U10' });
    });

    it('notes nothing when the name states what the loaded league already is', () => {
      const division = loaded();
      division.fillFromName('Sunday Coed 4s', 'beachVolleyball');
      expect(shown(division)).toEqual({});
    });
  });
});

describe('filledFromNameMessage', () => {
  it('names what was filled, as the mockup words it for all three', () => {
    expect(filledFromNameMessage(['gender', 'format', 'level'])).toBe(
      'Gender, format, and level were filled in from the name. Change any that are wrong.',
    );
  });

  it('names the age group in words, last in field order', () => {
    expect(filledFromNameMessage(['gender', 'format', 'level', 'ageGroup'])).toBe(
      'Gender, format, level, and age group were filled in from the name. Change any that are wrong.',
    );
    expect(filledFromNameMessage(['gender', 'format', 'ageGroup'])).toBe(
      'Gender, format, and age group were filled in from the name. Change any that are wrong.',
    );
    expect(filledFromNameMessage(['ageGroup'])).toBe(
      'Age group was filled in from the name. Change any that are wrong.',
    );
  });

  it('names only the choices that were filled', () => {
    expect(filledFromNameMessage(['format', 'level'])).toBe(
      'Format and level were filled in from the name. Change any that are wrong.',
    );
    expect(filledFromNameMessage(['level'])).toBe(
      'Level was filled in from the name. Change any that are wrong.',
    );
  });

  it('is null when nothing was filled', () => {
    expect(filledFromNameMessage([])).toBeNull();
  });
});
