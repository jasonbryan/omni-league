import { v } from 'convex/values';
import { env } from '../_generated/server';
import { isStagingDeployment } from './stagingDeployment';

// Refuses unless `IS_TEST` is exactly "true", which only the local e2e backend sets.
export function assertTestDeployment(): void {
  if (env.IS_TEST !== 'true') {
    throw new Error('Test-only function refused: IS_TEST is not "true" on this deployment');
  }
}

// The staging deploy clears the demo data too.
export function assertResettableDeployment(): void {
  if (!isStagingDeployment()) assertTestDeployment();
}

// Not in `convex/schema.ts`, so `reset` clears them through the component's adapter.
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
