import { RESPONSE_INIT, inject } from '@angular/core';
import { willRedirect } from './not-found-status';

export function setServerErrorStatus(): void {
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  if (!responseInit || willRedirect()) return;
  responseInit.status = 503;
  setNoStore(responseInit);
}

export function injectNoStore(): () => void {
  const responseInit = inject(RESPONSE_INIT, { optional: true });
  return () => {
    if (responseInit) setNoStore(responseInit);
  };
}

function setNoStore(responseInit: ResponseInit): void {
  const headers = new Headers(responseInit.headers);
  headers.set('Cache-Control', 'no-store');
  responseInit.headers = headers;
}
