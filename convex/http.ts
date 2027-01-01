import { httpRouter } from 'convex/server';
import { authComponent, createAuth } from './auth';
import { resendWebhook } from './authEmail';
import { stripeWebhook } from './stripe/webhook';

const http = httpRouter();

authComponent.registerRoutes(http, createAuth, { cors: true });

http.route({ path: '/resend-webhook', method: 'POST', handler: resendWebhook });
http.route({ path: '/stripe/webhook', method: 'POST', handler: stripeWebhook('platform') });
http.route({ path: '/stripe/webhook/connect', method: 'POST', handler: stripeWebhook('connect') });

export default http;
