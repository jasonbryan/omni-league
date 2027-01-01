import { Routes } from '@angular/router';
import { captureResetToken } from './reset-password/capture-reset-token';

export const resetPasswordRoutes: Routes = [
  {
    path: '',
    title: 'Choose a new password | Omni League',
    canActivate: [captureResetToken],
    runGuardsAndResolvers: 'always',
    loadComponent: () =>
      import('./reset-password/reset-password-page').then((m) => m.ResetPasswordPage),
  },
];
