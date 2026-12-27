import { httpRouter } from 'convex/server';
import { authComponent, createAuth } from './auth';
import { resendWebhook } from './authEmail';

const http = httpRouter();

// CORS allows the trusted origins only (`convex/lib/authOrigins.ts`).
authComponent.registerRoutes(http, createAuth, { cors: true });

http.route({ path: '/resend-webhook', method: 'POST', handler: resendWebhook });

export default http;
