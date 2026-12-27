import { Injectable } from '@angular/core';
import { SessionTokenStore } from '../invites/invite-token-store';

export const RESET_TOKEN_KEY = 'omni.reset-password-token';

@Injectable({ providedIn: 'root' })
export class ResetTokenStore extends SessionTokenStore {
  protected readonly key = RESET_TOKEN_KEY;
}
