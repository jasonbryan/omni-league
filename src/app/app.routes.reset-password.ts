import { Routes } from '@angular/router';
import { captureResetToken } from './reset-password/capture-reset-token';

export const resetPasswordRoutes: Routes = [
  {
    path: '',
    title: 'Choose a new password | Omni League',
    canActivate: [captureResetToken],
    // A link opened on the open page changes only the fragment, so the guard must run again.
    runGuardsAndResolvers: 'always',
    loadComponent: () =>
      import('./reset-password/reset-password-page').then((m) => m.ResetPasswordPage),
  },
];
