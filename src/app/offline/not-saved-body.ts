import { assertInInjectionContext, computed, inject, type Signal } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import type { NotSavedBody } from './not-saved-view';

/** A register page is open to a visitor with no account, who the signed-in body ("pages from your account") does not address. */
export function injectRegistrationNotSavedBody(): Signal<NotSavedBody> {
  assertInInjectionContext(injectRegistrationNotSavedBody);
  const auth = inject(AuthService);
  return computed(() => (auth.signedIn() ? 'signedIn' : 'signedOut'));
}
