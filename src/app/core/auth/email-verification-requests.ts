import { InjectionToken, Injectable, inject } from '@angular/core';
import { AUTH_BASE_URL } from './auth-client';

export type ResendResult = 'sent' | 'rate-limited' | 'failed';

export type VerifyResult = 'verified' | 'expired' | 'invalid' | 'failed';

export const AUTH_FETCH = new InjectionToken<typeof fetch>('AUTH_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => fetch(input, init),
});

const PATH = '/api/auth';

async function codeOf(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    const code =
      typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : null;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Both requests go without this browser's session (`credentials: 'omit'` and no auth client, which adds `Better-Auth-Cookie` to
 * every call): Better Auth answers a signed-in resend for another address `400 EMAIL_MISMATCH`, and a verify request must never
 * touch the session this browser holds.
 */
@Injectable({ providedIn: 'root' })
export class EmailVerificationRequests {
  private readonly baseURL = inject(AUTH_BASE_URL);
  private readonly fetch = inject(AUTH_FETCH);

  async resend(email: string, callbackURL: string | undefined): Promise<ResendResult> {
    if (this.baseURL === null) return 'failed';
    let response: Response;
    try {
      response = await this.fetch(`${this.baseURL}${PATH}/send-verification-email`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, ...(callbackURL === undefined ? {} : { callbackURL }) }),
      });
    } catch {
      return 'failed';
    }
    if (response.ok) return 'sent';
    // The per-IP limit answers before any route runs, so its 429 has no code.
    if (response.status === 429 && (await codeOf(response)) === undefined) return 'rate-limited';
    return 'failed';
  }

  /** No `callbackURL`, so Better Auth answers with JSON rather than a redirect. */
  async verify(token: string): Promise<VerifyResult> {
    if (this.baseURL === null) return 'failed';
    let response: Response;
    try {
      response = await this.fetch(
        `${this.baseURL}${PATH}/verify-email?token=${encodeURIComponent(token)}`,
        { credentials: 'omit', referrerPolicy: 'no-referrer' },
      );
    } catch {
      return 'failed';
    }
    if (response.ok) return 'verified';
    const code = await codeOf(response);
    if (code === 'TOKEN_EXPIRED') return 'expired';
    if (code === 'INVALID_TOKEN' || code === 'USER_NOT_FOUND') return 'invalid';
    return 'failed';
  }
}
