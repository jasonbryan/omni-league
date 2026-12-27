import { env } from '../_generated/server';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './previewOrigin';

// `SITE_URL` keeps production and a developer's own deployment out at run time; the deploy
// environment check also refuses the other two values on production.
export function isStagingDeployment(): boolean {
  return (
    env.SITE_URL === STAGING_ORIGIN &&
    env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN &&
    env.AUTH_EMAIL_DISABLED === 'true'
  );
}
