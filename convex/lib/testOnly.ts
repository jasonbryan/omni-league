import { v } from 'convex/values';
import { env } from '../_generated/server';
import { isStagingDeployment } from './stagingDeployment';

export function assertTestDeployment(): void {
  if (env.IS_TEST !== 'true') {
    throw new Error('Test-only function refused: IS_TEST is not "true" on this deployment');
  }
}

export function assertResettableDeployment(): void {
  if (!isStagingDeployment()) assertTestDeployment();
}

export const AUTH_COMPONENT_TABLES = [
  'user',
  'session',
  'account',
  'verification',
  'twoFactor',
  'jwks',
  'rateLimit',
] as const;

export const authModelValidator = v.union(
  ...AUTH_COMPONENT_TABLES.map((model) => v.literal(model)),
);
