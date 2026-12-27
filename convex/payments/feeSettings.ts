import { PREVIEW_ORIGIN_PATTERN } from '../lib/previewOrigin';
import { MAX_FEE_BPS } from './fee';

export interface FeeSettingsEnv {
  IS_TEST?: string | undefined;
  PREVIEW_ORIGIN_PATTERN?: string | undefined;
  APPLICATION_FEE_PERCENT_BPS?: string | undefined;
  APPLICATION_FEE_FLOOR_CENTS?: string | undefined;
  APPLICATION_FEE_SHOWN_TO_PAYER?: string | undefined;
}

export interface FeeSettings {
  bps: number;
  floorCents: number;
  shownToPayer: boolean;
}

export type FeeSettingsVariable =
  'APPLICATION_FEE_PERCENT_BPS' | 'APPLICATION_FEE_FLOOR_CENTS' | 'APPLICATION_FEE_SHOWN_TO_PAYER';

export type FeeSettingsErrorCode = 'fee_settings_unset' | 'fee_settings_invalid';

// Names the variable and never the value, so no value reaches a log.
export class FeeSettingsError extends Error {
  constructor(
    readonly code: FeeSettingsErrorCode,
    readonly variable: FeeSettingsVariable,
  ) {
    super(`${code}: ${variable}`);
    this.name = 'FeeSettingsError';
  }
}

export const TEST_FEE_SETTINGS: FeeSettings = { bps: 500, floorCents: 200, shownToPayer: false };

const DIGITS_ONLY = /^[0-9]+$/;

export function feeSettings(env: FeeSettingsEnv): FeeSettings {
  const read = settingReader(env);
  return {
    bps: read('APPLICATION_FEE_PERCENT_BPS', parseBps, TEST_FEE_SETTINGS.bps),
    floorCents: read('APPLICATION_FEE_FLOOR_CENTS', parseFloorCents, TEST_FEE_SETTINGS.floorCents),
    shownToPayer: read(
      'APPLICATION_FEE_SHOWN_TO_PAYER',
      parseShownToPayer,
      TEST_FEE_SETTINGS.shownToPayer,
    ),
  };
}

function settingReader(env: FeeSettingsEnv) {
  // The same guard as `seed:demo`: production and cloud dev deployments must set all three.
  const testValuesAllowed =
    env.IS_TEST === 'true' || env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN;
  return <T>(
    variable: FeeSettingsVariable,
    parse: (raw: string) => T | undefined,
    testValue: T,
  ): T => {
    const raw = env[variable];
    if (raw === undefined) {
      if (testValuesAllowed) return testValue;
      throw new FeeSettingsError('fee_settings_unset', variable);
    }
    const value = parse(raw);
    if (value === undefined) throw new FeeSettingsError('fee_settings_invalid', variable);
    return value;
  };
}

function parseBps(raw: string): number | undefined {
  if (!DIGITS_ONLY.test(raw)) return undefined;
  const bps = Number(raw);
  return bps <= MAX_FEE_BPS ? bps : undefined;
}

function parseFloorCents(raw: string): number | undefined {
  if (!DIGITS_ONLY.test(raw)) return undefined;
  const floorCents = Number(raw);
  return Number.isSafeInteger(floorCents) ? floorCents : undefined;
}

function parseShownToPayer(raw: string): boolean | undefined {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return undefined;
}
