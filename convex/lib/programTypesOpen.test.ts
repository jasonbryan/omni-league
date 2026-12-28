import { ConvexError } from 'convex/values';
import { describe, expect, test } from 'vitest';
import { PREVIEW_ORIGIN_PATTERN } from './previewOrigin';
import {
  PROGRAM_TYPES_WITH_PAYMENTS,
  isProgramTypeNotOpen,
  programTypeClosedNote,
  programTypeNotOpen,
  publishableProgramTypes,
} from './programTypesOpen';

const ALL_TYPES = ['league', 'tournament', 'camp', 'training'];

describe('publishableProgramTypes', () => {
  test('opens leagues and tournaments while no other type carries payments', () => {
    expect(PROGRAM_TYPES_WITH_PAYMENTS).toEqual(['league', 'tournament']);
  });

  test('opens every type on the local e2e backend', () => {
    expect(publishableProgramTypes({ IS_TEST: 'true' })).toEqual(ALL_TYPES);
  });

  test('opens every type on a preview or staging deployment', () => {
    expect(publishableProgramTypes({ PREVIEW_ORIGIN_PATTERN })).toEqual(ALL_TYPES);
  });

  test.each([
    ['no variable', {}],
    ['IS_TEST other than "true"', { IS_TEST: 'TRUE' }],
    ['another PREVIEW_ORIGIN_PATTERN', { PREVIEW_ORIGIN_PATTERN: 'https://wrong.example' }],
    ['the pattern with a trailing space', { PREVIEW_ORIGIN_PATTERN: `${PREVIEW_ORIGIN_PATTERN} ` }],
    ['an empty PREVIEW_ORIGIN_PATTERN', { PREVIEW_ORIGIN_PATTERN: '' }],
  ])('opens only the types with payments given %s', (_, env) => {
    expect(publishableProgramTypes(env)).toEqual(PROGRAM_TYPES_WITH_PAYMENTS);
  });
});

describe('the closed type texts', () => {
  test('name each type in plain words', () => {
    expect(programTypeClosedNote('tournament')).toBe(
      "Tournaments can't be published yet. Registration for tournaments opens once online payments for them are ready. You can create and edit drafts now.",
    );
    expect(programTypeClosedNote('camp')).toBe(
      "Camps can't be published yet. Registration for camps opens once online payments for them are ready. You can create and edit drafts now.",
    );
    expect(programTypeClosedNote('training')).toBe(
      "Training programs can't be published yet. Registration for training programs opens once online payments for them are ready. You can create and edit drafts now.",
    );
  });

  test('the refusal carries its code and the first two sentences of the note', () => {
    const refusal = programTypeNotOpen('camp');
    expect(refusal.data).toEqual({
      code: 'program_type_not_open',
      message:
        "Camps can't be published yet. Registration for camps opens once online payments for them are ready.",
    });
    expect(isProgramTypeNotOpen(refusal)).toBe(true);
  });

  test('another failure is not the refusal', () => {
    expect(isProgramTypeNotOpen(new ConvexError({ code: 'noSessions' }))).toBe(false);
    expect(isProgramTypeNotOpen(new ConvexError('program_type_not_open'))).toBe(false);
    expect(isProgramTypeNotOpen(new Error('program_type_not_open'))).toBe(false);
  });
});
