import { describe, expect, test } from 'vitest';
import {
  checkCoachName,
  checkNewCoach,
  COACH_MESSAGES,
  coachesText,
  MAX_PROGRAM_COACHES,
  minimumCoaches,
  takesCoaches,
} from './coachInput';

const TEN = Array.from({ length: MAX_PROGRAM_COACHES }, (_, index) => `Coach ${index + 1}`);

describe('checkCoachName', () => {
  test('refuses an empty, over-long, or hidden-character name, and accepts 100 characters', () => {
    expect(checkCoachName('  ', [])).toEqual({
      field: 'name',
      code: 'coachEmpty',
      message: 'Enter the coach’s name.',
    });
    expect(checkCoachName('x'.repeat(101), [])).toEqual({
      field: 'name',
      code: 'coachTooLong',
      message: 'Use 100 characters or fewer. This name has 101.',
    });
    expect(checkCoachName('Dana\u202e', [])?.code).toBe('coachInvisible');
    expect(checkCoachName('x'.repeat(100), [])).toBeNull();
  });

  test('refuses another coach’s name in any case and spacing, and accepts a new one', () => {
    expect(checkCoachName(' dana  RUIZ ', ['Marcus Webb', 'Dana Ruiz'])).toEqual({
      field: 'name',
      code: 'coachRepeated',
      message: 'dana  RUIZ is already on the list. Enter another name.',
    });
    expect(checkCoachName('Dana Ruiz-Webb', ['Marcus Webb', 'Dana Ruiz'])).toBeNull();
  });
});

describe('checkNewCoach', () => {
  test('accepts the tenth coach and refuses the 11th', () => {
    expect(checkNewCoach('Dana Ruiz', TEN.slice(1))).toBeNull();
    expect(checkNewCoach('Dana Ruiz', TEN)).toEqual({
      field: 'name',
      code: 'coachLimit',
      message: COACH_MESSAGES.coachLimit,
    });
  });
});

describe('coachesText', () => {
  test('names each coach, and is empty without one', () => {
    expect(coachesText([])).toBe('');
    expect(coachesText(['Dana Ruiz'])).toBe('Coach Dana Ruiz');
    expect(coachesText(['Dana Ruiz', 'Marcus Webb'])).toBe('Coaches Dana Ruiz and Marcus Webb');
    expect(coachesText(['Dana Ruiz', 'Marcus Webb', 'Lee Park'])).toBe(
      'Coaches Dana Ruiz, Marcus Webb, and Lee Park',
    );
  });
});

test('camps and training programs take coaches, and a training program keeps at least one', () => {
  expect(['league', 'tournament', 'camp', 'training'].filter(takesCoaches)).toEqual([
    'camp',
    'training',
  ]);
  expect([minimumCoaches('camp'), minimumCoaches('training')]).toEqual([0, 1]);
});
