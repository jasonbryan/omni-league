import { httpRouter } from 'convex/server';
import { authComponent, createAuth } from './auth';
import { stripeWebhook } from './stripe/webhook';

const http = httpRouter();

// CORS allows the trusted origins only (`convex/lib/authOrigins.ts`).
authComponent.registerRoutes(http, createAuth, { cors: true });

http.route({ path: '/stripe/webhook', method: 'POST', handler: stripeWebhook('platform') });
http.route({ path: '/stripe/webhook/connect', method: 'POST', handler: stripeWebhook('connect') });

export default http;
