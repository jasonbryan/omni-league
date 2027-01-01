import betterAuth from '@convex-dev/better-auth/convex.config';
import resend from '@convex-dev/resend/convex.config';
import { defineApp } from 'convex/server';
import { v } from 'convex/values';

const app = defineApp({
  env: {
    IS_TEST: v.optional(v.string()),
    SITE_URL: v.optional(v.string()),
    BETTER_AUTH_SECRET: v.optional(v.string()),
    PREVIEW_ORIGIN_PATTERN: v.optional(v.string()),
    DEMO_ACCOUNT_PASSWORD: v.optional(v.string()),
    VAPID_PUBLIC_KEY: v.optional(v.string()),
    VAPID_PRIVATE_KEY: v.optional(v.string()),
    VAPID_SUBJECT: v.optional(v.string()),
    AUTH_EMAIL_DISABLED: v.optional(v.string()),
    RESEND_API_KEY: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()),
    EMAIL_REPLY_TO: v.optional(v.string()),
    RESEND_WEBHOOK_SECRET: v.optional(v.string()),
    OWNER_ALERT_EMAIL: v.optional(v.string()),
    GOOGLE_CLIENT_ID: v.optional(v.string()),
    GOOGLE_CLIENT_SECRET: v.optional(v.string()),
    EMAIL_DAILY_LIMIT: v.optional(v.string()),
    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    STRIPE_CONNECT_WEBHOOK_SECRET: v.optional(v.string()),
    APPLICATION_FEE_PERCENT_BPS: v.optional(v.string()),
    APPLICATION_FEE_FLOOR_CENTS: v.optional(v.string()),
    APPLICATION_FEE_SHOWN_TO_PAYER: v.optional(v.string()),
  },
});

app.use(betterAuth);
app.use(resend);

export default app;
