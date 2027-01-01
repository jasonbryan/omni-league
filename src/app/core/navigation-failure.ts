import { isPlatformBrowser, Location } from '@angular/common';
import {
  ErrorHandler,
  PLATFORM_ID,
  inject,
  provideEnvironmentInitializer,
  type EnvironmentProviders,
} from '@angular/core';
import {
  NavigationError,
  Router,
  withNavigationErrorHandler,
  withRouterConfig,
  type RouterFeatures,
} from '@angular/router';

const CHUNK_LOAD_FAILURE =
  /^(?:Importing a module script failed\.|Failed to fetch dynamically imported module|error loading dynamically imported module)/;

export const isChunkLoadFailure = (error: unknown): boolean =>
  error instanceof TypeError && CHUNK_LOAD_FAILURE.test(error.message);

export function withQuietNavigationFailure(): RouterFeatures[] {
  return [
    withRouterConfig({ resolveNavigationPromiseOnError: true }),
    withNavigationErrorHandler((failure) => {
      if (isPlatformBrowser(inject(PLATFORM_ID)) && isChunkLoadFailure(failure.error)) return;
      inject(ErrorHandler).handleError(failure.error);
    }),
  ];
}

export function provideLoadedAddressOnFailedFirstNavigation(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const router = inject(Router);
    const location = inject(Location);
    const loaded = { path: location.path(true), state: location.getState() };
    router.events.subscribe((event) => {
      if (
        event instanceof NavigationError &&
        isChunkLoadFailure(event.error) &&
        !router.navigated &&
        location.path(true) !== loaded.path
      ) {
        location.replaceState(loaded.path, '', loaded.state);
      }
    });
  });
}
