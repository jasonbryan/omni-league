import { env } from '../_generated/server';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './previewOrigin';

export function isStagingDeployment(): boolean {
  return (
    env.SITE_URL === STAGING_ORIGIN &&
    env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN &&
    env.AUTH_EMAIL_DISABLED === 'true'
  );
}
