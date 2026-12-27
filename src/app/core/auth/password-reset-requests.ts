import { Injectable, inject } from '@angular/core';
import { AUTH_BASE_URL } from './auth-client';
import { AUTH_FETCH } from './email-verification-requests';

export type ResetRequestResult =
  'sent' | 'rate-limited' | 'unavailable' | 'invalid-email' | 'failed';

export type ResetResult =
  'changed' | 'unusable' | 'breached' | 'check-unavailable' | 'too-short' | 'too-long' | 'failed';

const PATH = '/api/auth';

const RESET_FAILURE_BY_CODE: Readonly<Record<string, ResetResult>> = {
  INVALID_TOKEN: 'unusable',
  USER_NOT_FOUND: 'unusable',
  PASSWORD_COMPROMISED: 'breached',
  PASSWORD_TOO_SHORT: 'too-short',
  PASSWORD_TOO_LONG: 'too-long',
};

async function errorOf(response: Response): Promise<{ code?: string; message?: string }> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return {};
    const { code, message } = body as { code?: unknown; message?: unknown };
    return {
      ...(typeof code === 'string' ? { code } : {}),
      ...(typeof message === 'string' ? { message } : {}),
    };
  } catch {
    return {};
  }
}

/** Both requests go without this browser's session: neither needs one, and the auth client would add it. */
@Injectable({ providedIn: 'root' })
export class PasswordResetRequests {
  private readonly baseURL = inject(AUTH_BASE_URL);
  private readonly fetch = inject(AUTH_FETCH);

  async request(email: string, redirectTo: string | undefined): Promise<ResetRequestResult> {
    const response = await this.post('/request-password-reset', {
      email,
      ...(redirectTo === undefined ? {} : { redirectTo }),
    });
    if (response === null) return 'failed';
    if (response.ok) return 'sent';
    const { code, message } = await errorOf(response);
    // The per-IP limit answers before any route runs, so its 429 has no code.
    if (response.status === 429) return code === undefined ? 'rate-limited' : 'failed';
    if (code === 'RESET_PASSWORD_DISABLED') return 'unavailable';
    if (code === 'VALIDATION_ERROR' && message?.startsWith('[body.email] ')) return 'invalid-email';
    return 'failed';
  }

  /** The token goes in the body, never in a URL. */
  async reset(token: string, newPassword: string): Promise<ResetResult> {
    const response = await this.post('/reset-password', { token, newPassword });
    if (response === null) return 'failed';
    if (response.ok) return 'changed';
    const { code, message } = await errorOf(response);
    const failure = code === undefined ? undefined : RESET_FAILURE_BY_CODE[code];
    if (failure) return failure;
    // The breached-password check fails closed with a 500 whose message starts this way.
    if (response.status === 500 && message?.startsWith('Failed to check password')) {
      return 'check-unavailable';
    }
    return 'failed';
  }

  private async post(path: string, body: unknown): Promise<Response | null> {
    if (this.baseURL === null) return null;
    try {
      return await this.fetch(`${this.baseURL}${PATH}${path}`, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      return null;
    }
  }
}
