import { v } from 'convex/values';
import { env } from '../_generated/server';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './previewOrigin';

// Refuses unless `IS_TEST` is exactly "true", which only the local e2e backend sets.
export function assertTestDeployment(): void {
  if (env.IS_TEST !== 'true') {
    throw new Error('Test-only function refused: IS_TEST is not "true" on this deployment');
  }
}

// The staging deploy clears the demo data too. `SITE_URL` keeps a developer's
// own deployment safe; the deploy environment check refuses the other two values on production.
export function assertResettableDeployment(): void {
  const staging =
    env.SITE_URL === STAGING_ORIGIN &&
    env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN &&
    env.AUTH_EMAIL_DISABLED === 'true';
  if (!staging) assertTestDeployment();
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
