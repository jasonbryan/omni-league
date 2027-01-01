import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { VerificationTokenStore } from './verification-token-store';

export const VERIFY_EMAIL_PATH = '/verify-email';

export const captureVerificationToken: CanActivateFn = (route) => {
  const returnTo = route.queryParamMap.get('returnTo');
  const keys = Object.keys(route.queryParams);
  const onlyReturnTo = keys.length === 0 || (keys.length === 1 && returnTo !== null);
  if (route.fragment === null && onlyReturnTo) return true;
  if (route.fragment !== null) inject(VerificationTokenStore).save(route.fragment);
  return inject(Router).createUrlTree([VERIFY_EMAIL_PATH], {
    queryParams: returnTo === null ? {} : { returnTo },
  });
};
