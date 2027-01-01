import { Routes } from '@angular/router';
import { captureVerificationToken } from './verify-email/capture-verification-token';

export const verifyEmailRoutes: Routes = [
  {
    path: '',
    title: 'Verify your email | Omni League',
    canActivate: [captureVerificationToken],
    runGuardsAndResolvers: 'always',
    loadComponent: () => import('./verify-email/verify-email-page').then((m) => m.VerifyEmailPage),
  },
];
