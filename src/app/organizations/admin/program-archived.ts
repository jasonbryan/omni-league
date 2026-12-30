import { InjectionToken, inject, signal, type Provider, type Signal } from '@angular/core';
import type { LeagueStatus } from '../../../../convex/lib/leagueStatus';

const PROGRAM_ARCHIVED = new InjectionToken<Signal<boolean>>('PROGRAM_ARCHIVED', {
  factory: () => signal(false),
});

/** For a management page, so the panels inside it offer no change to an archived program. */
export function provideProgramArchived(archived: () => Signal<boolean>): Provider {
  return { provide: PROGRAM_ARCHIVED, useFactory: archived };
}

export const injectProgramArchived = (): Signal<boolean> => inject(PROGRAM_ARCHIVED);

export const isArchived = (program: { status: LeagueStatus } | null | undefined): boolean =>
  program?.status === 'archived';
