import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { ResetTokenStore } from './reset-token-store';

export const RESET_PASSWORD_PATH = '/reset-password';

export const captureResetToken: CanActivateFn = (route) => {
  const returnTo = route.queryParamMap.get('returnTo');
  const keys = Object.keys(route.queryParams);
  const onlyReturnTo = keys.length === 0 || (keys.length === 1 && returnTo !== null);
  if (route.fragment === null && onlyReturnTo) return true;
  if (route.fragment !== null) inject(ResetTokenStore).save(route.fragment);
  return inject(Router).createUrlTree([RESET_PASSWORD_PATH], {
    queryParams: returnTo === null ? {} : { returnTo },
  });
};
