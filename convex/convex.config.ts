import betterAuth from '@convex-dev/better-auth/convex.config';
import resend from '@convex-dev/resend/convex.config';
import { defineApp } from 'convex/server';
import { v } from 'convex/values';

const app = defineApp({
  env: {
    // "true" only on the local e2e backend; never on cloud dev, preview, or production.
    IS_TEST: v.optional(v.string()),
    SITE_URL: v.optional(v.string()),
    BETTER_AUTH_SECRET: v.optional(v.string()),
    // Set on preview and staging deployments, never on production.
    PREVIEW_ORIGIN_PATTERN: v.optional(v.string()),
    // The shared password of the demo accounts, set by the owner as a Convex default preview
    // variable. Secret; read only by `seed:demo`, never logged, and never on production
    // (scripts/check-deploy-env.mjs production fails when it is set).
    DEMO_ACCOUNT_PASSWORD: v.optional(v.string()),
    // Public by design: push.getConfig hands it to every browser that subscribes.
    VAPID_PUBLIC_KEY: v.optional(v.string()),
    // Secret: never returned or logged.
    VAPID_PRIVATE_KEY: v.optional(v.string()),
    // A `mailto:` or `https:` contact the push services can reach; Apple rejects anything else.
    VAPID_SUBJECT: v.optional(v.string()),
    // Unset sends auth email; exactly "true" turns it off (dev and preview). Any other value refuses
    // every auth request, so a typo cannot pick a mode.
    AUTH_EMAIL_DISABLED: v.optional(v.string()),
    // Secret: never returned or logged.
    RESEND_API_KEY: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()),
    EMAIL_REPLY_TO: v.optional(v.string()),
    // Secret: never returned or logged. Unset makes /resend-webhook answer 404.
    RESEND_WEBHOOK_SECRET: v.optional(v.string()),
    // Where the two daily emails go, on failed and skipped sends and on Stripe events to review; unset
    // sends neither.
    OWNER_ALERT_EMAIL: v.optional(v.string()),
    // Google sign-in runs only where both are set. Secret: never returned or logged.
    GOOGLE_CLIENT_ID: v.optional(v.string()),
    GOOGLE_CLIENT_SECRET: v.optional(v.string()),
    // Sends per UTC day; unset or not a whole number of 1 or more means 95, under Resend Free's 100.
    EMAIL_DAILY_LIMIT: v.optional(v.string()),
    // Secret: never returned or logged. Set only on owner-named dev deployments and production.
    STRIPE_SECRET_KEY: v.optional(v.string()),
    // Secret: never returned or logged.
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    // Secret: never returned or logged.
    STRIPE_CONNECT_WEBHOOK_SECRET: v.optional(v.string()),
    // Not secrets. Read only through convex/payments/feeSettings.ts, which checks them.
    APPLICATION_FEE_PERCENT_BPS: v.optional(v.string()),
    APPLICATION_FEE_FLOOR_CENTS: v.optional(v.string()),
    APPLICATION_FEE_SHOWN_TO_PAYER: v.optional(v.string()),
  },
});

app.use(betterAuth);
app.use(resend);

export default app;
