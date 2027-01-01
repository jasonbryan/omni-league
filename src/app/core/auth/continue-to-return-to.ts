import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { returnToOrApp } from './return-to';

export interface ContinueToReturnTo {
  go(): Promise<void>;
  underway(): boolean;
}

export function injectContinueToReturnTo(): ContinueToReturnTo {
  const router = inject(Router);
  const returnTo = inject(ActivatedRoute).snapshot.queryParamMap.get('returnTo');
  const auth = inject(AuthService);
  let underway = false;
  const go = async (): Promise<void> => {
    if (underway) return;
    underway = true;
    const navigated = await router
      .navigateByUrl(returnToOrApp(returnTo), { replaceUrl: true })
      .catch(() => false);
    if (!navigated) underway = false;
  };
  auth.signedInByCheck.pipe(takeUntilDestroyed()).subscribe(() => void go());
  if (auth.signedIn()) void go();
  return { go, underway: () => underway };
}
