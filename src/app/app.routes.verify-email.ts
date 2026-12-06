import { Routes } from '@angular/router';
import { captureVerificationToken } from './verify-email/capture-verification-token';

export const verifyEmailRoutes: Routes = [
  {
    // The link is `/verify-email?returnTo=…#<token>`; the guard moves the token into sessionStorage and redirects to the path and
    // `returnTo` alone, so no URL holds it.
    path: '',
    title: 'Verify your email | Omni League',
    canActivate: [captureVerificationToken],
    // A link opened on the open page changes only the fragment, so the guard must run again.
    runGuardsAndResolvers: 'always',
    loadComponent: () => import('./verify-email/verify-email-page').then((m) => m.VerifyEmailPage),
  },
];
