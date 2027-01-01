import { InjectionToken, inject, signal, type Provider, type Signal } from '@angular/core';
import type { LeagueStatus } from '../../../../convex/lib/leagueStatus';

const PROGRAM_ARCHIVED = new InjectionToken<Signal<boolean>>('PROGRAM_ARCHIVED', {
  factory: () => signal(false),
});

export function provideProgramArchived(archived: () => Signal<boolean>): Provider {
  return { provide: PROGRAM_ARCHIVED, useFactory: archived };
}

export const injectProgramArchived = (): Signal<boolean> => inject(PROGRAM_ARCHIVED);

export const isArchived = (program: { status: LeagueStatus } | null | undefined): boolean =>
  program?.status === 'archived';
