import { Routes } from '@angular/router';
import { captureInviteToken, captureTeamInviteToken } from './invites/capture-invite-token';

export const acceptInviteRoutes: Routes = [
  {
    path: '',
    title: 'Staff invite | Omni League',
    canActivate: [captureInviteToken],
    runGuardsAndResolvers: 'always',
    loadComponent: () => import('./invites/accept-invite-page').then((m) => m.AcceptInvitePage),
  },
];

export const joinTeamRoutes: Routes = [
  {
    path: '',
    title: 'Team invite | Omni League',
    canActivate: [captureTeamInviteToken],
    runGuardsAndResolvers: 'always',
    loadComponent: () => import('./teams/join-team-page').then((m) => m.JoinTeamPage),
  },
];
