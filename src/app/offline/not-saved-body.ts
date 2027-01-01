import { assertInInjectionContext, computed, inject, type Signal } from '@angular/core';
import { AuthService } from '../core/auth/auth.service';
import type { NotSavedBody } from './not-saved-view';

export function injectRegistrationNotSavedBody(): Signal<NotSavedBody> {
  assertInInjectionContext(injectRegistrationNotSavedBody);
  const auth = inject(AuthService);
  return computed(() => (auth.signedIn() ? 'signedIn' : 'signedOut'));
}
