import { Injectable } from '@angular/core';
import { SessionTokenStore } from '../invites/invite-token-store';

export const VERIFICATION_TOKEN_KEY = 'omni.verify-email-token';

export const MAX_VERIFICATION_TOKEN_LENGTH = 2048;

/** Better Auth's verification token is a JWT: three base64url parts. */
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function isVerificationTokenShape(raw: string): boolean {
  return raw.length <= MAX_VERIFICATION_TOKEN_LENGTH && JWT_SHAPE.test(raw);
}

@Injectable({ providedIn: 'root' })
export class VerificationTokenStore extends SessionTokenStore {
  protected readonly key = VERIFICATION_TOKEN_KEY;

  protected override accepts(raw: string): boolean {
    return isVerificationTokenShape(raw);
  }
}
