import type { SwRegistrationOptions } from '@angular/service-worker';

declare global {
  const __SERVICE_WORKER__: boolean;
}

export const SERVICE_WORKER_BUILD: boolean =
  typeof __SERVICE_WORKER__ !== 'undefined' && __SERVICE_WORKER__;

export function serviceWorkerRegistration(
  workerBuilt: boolean,
  devMode: boolean,
): SwRegistrationOptions {
  return { enabled: workerBuilt && !devMode, registrationStrategy: 'registerWhenStable:30000' };
}
