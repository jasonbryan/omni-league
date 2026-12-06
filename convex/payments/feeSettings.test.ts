import { describe, expect, expectTypeOf, test } from 'vitest';
import { env } from '../_generated/server';
import { PREVIEW_ORIGIN_PATTERN } from '../lib/previewOrigin';
import { feeSettings, FeeSettingsError, type FeeSettingsEnv } from './feeSettings';

// scripts/check-deploy-env.test.mjs runs the same values, so its copy of the rules agrees.
const VALID = {
  APPLICATION_FEE_PERCENT_BPS: ['0', '750', '9999'],
  APPLICATION_FEE_FLOOR_CENTS: ['0', '200', '9007199254740991'],
  APPLICATION_FEE_SHOWN_TO_PAYER: ['true', 'false'],
};
const INVALID = {
  APPLICATION_FEE_PERCENT_BPS: ['abc', '10000', '', ' ', '-1', '5.5', '1e3', ' 500'],
  APPLICATION_FEE_FLOOR_CENTS: ['-1', '2.00', '', ' ', '1e3', '9007199254740992'],
  APPLICATION_FEE_SHOWN_TO_PAYER: ['yes', 'TRUE', '', ' ', '1', 'true '],
};

type FeeVariable = keyof typeof VALID;
const FEE_VARIABLES = Object.keys(VALID) as FeeVariable[];

const GUARDS: [string, FeeSettingsEnv][] = [
  ['IS_TEST=true', { IS_TEST: 'true' }],
  ['PREVIEW_ORIGIN_PATTERN equal to the constant', { PREVIEW_ORIGIN_PATTERN }],
];

const NO_GUARD: [string, FeeSettingsEnv][] = [
  ['no guard', {}],
  ['IS_TEST other than true', { IS_TEST: 'TRUE' }],
  ['PREVIEW_ORIGIN_PATTERN set to another value', { PREVIEW_ORIGIN_PATTERN: '^https://.*$' }],
];

const ALL_SET: FeeSettingsEnv = {
  APPLICATION_FEE_PERCENT_BPS: '750',
  APPLICATION_FEE_FLOOR_CENTS: '0',
  APPLICATION_FEE_SHOWN_TO_PAYER: 'true',
};

function caught(run: () => unknown): FeeSettingsError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(FeeSettingsError);
    return error as FeeSettingsError;
  }
  throw new Error('expected feeSettings to throw');
}

test('takes the typed env of a deployment', () => {
  expectTypeOf(env).toExtend<FeeSettingsEnv>();
});

describe('feeSettings with none of the three set', () => {
  test.each(GUARDS)('reads the test values 500, 200, false under %s', (_label, guard) => {
    expect(feeSettings(guard)).toEqual({ bps: 500, floorCents: 200, shownToPayer: false });
  });

  test.each(NO_GUARD)('throws fee_settings_unset naming the first variable with %s', (_l, env) => {
    const error = caught(() => feeSettings(env));
    expect(error.code).toBe('fee_settings_unset');
    expect(error.variable).toBe('APPLICATION_FEE_PERCENT_BPS');
    expect(error.message).toBe('fee_settings_unset: APPLICATION_FEE_PERCENT_BPS');
  });

  test('names the first unset variable when the ones before it are set', () => {
    const error = caught(() => feeSettings({ APPLICATION_FEE_PERCENT_BPS: '750' }));
    expect(error.variable).toBe('APPLICATION_FEE_FLOOR_CENTS');
    const last = caught(() =>
      feeSettings({ APPLICATION_FEE_PERCENT_BPS: '750', APPLICATION_FEE_FLOOR_CENTS: '0' }),
    );
    expect(last.code).toBe('fee_settings_unset');
    expect(last.variable).toBe('APPLICATION_FEE_SHOWN_TO_PAYER');
  });

  test('uses the test value only for the unset one under a guard', () => {
    expect(feeSettings({ IS_TEST: 'true', APPLICATION_FEE_FLOOR_CENTS: '0' })).toEqual({
      bps: 500,
      floorCents: 0,
      shownToPayer: false,
    });
  });
});

describe('feeSettings with all three set', () => {
  test.each([...NO_GUARD, ...GUARDS])('reads 750, 0, true with %s', (_label, guard) => {
    expect(feeSettings({ ...guard, ...ALL_SET })).toEqual({
      bps: 750,
      floorCents: 0,
      shownToPayer: true,
    });
  });

  test('reads 9999 and false', () => {
    expect(
      feeSettings({
        APPLICATION_FEE_PERCENT_BPS: '9999',
        APPLICATION_FEE_FLOOR_CENTS: '200',
        APPLICATION_FEE_SHOWN_TO_PAYER: 'false',
      }),
    ).toEqual({ bps: 9999, floorCents: 200, shownToPayer: false });
  });

  test.each(FEE_VARIABLES.flatMap((name) => VALID[name].map((value) => [name, value])))(
    'accepts %s of %j',
    (name, value) => {
      expect(() => feeSettings({ ...ALL_SET, [name]: value })).not.toThrow();
    },
  );
});

describe('feeSettings with a value set but invalid', () => {
  const cases = FEE_VARIABLES.flatMap((name) =>
    INVALID[name].flatMap((value) =>
      [...NO_GUARD.slice(0, 1), ...GUARDS].map(
        ([label, guard]) => [name, value, label, guard] as const,
      ),
    ),
  );

  test.each(cases)(
    'throws fee_settings_invalid for %s of %j with %s, and the message holds no value',
    (name, value, _label, guard) => {
      const error = caught(() => feeSettings({ ...guard, ...ALL_SET, [name]: value }));
      expect(error.code).toBe('fee_settings_invalid');
      expect(error.variable).toBe(name);
      expect(error.message).toBe(`fee_settings_invalid: ${name}`);
    },
  );

  test('never falls back to the test value for an empty value under a guard', () => {
    const error = caught(() => feeSettings({ IS_TEST: 'true', APPLICATION_FEE_PERCENT_BPS: '' }));
    expect(error.code).toBe('fee_settings_invalid');
  });
});
