import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, TitleStrategy, UrlSerializer } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { provideClientHydration } from '@angular/platform-browser';
import { AuthService } from './core/auth/auth.service';
import { provideConvex, provideConvexAuth } from './core/data/convex/convex-client';
import {
  SERVICE_WORKER_BUILD,
  serviceWorkerRegistration,
} from './core/service-worker/service-worker-build';
import { provideFocusMainAfterNavigation } from './core/focus-main';
import {
  provideLoadedAddressOnFailedFirstNavigation,
  withQuietNavigationFailure,
} from './core/navigation-failure';
import { PageTitleStrategy } from './core/page-title';
import { QueryTolerantUrlSerializer } from './core/url-serializer';
import { provideUpdatePrompt } from './shell/update-prompt-provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, ...withQuietNavigationFailure()),
    { provide: TitleStrategy, useClass: PageTitleStrategy },
    provideLoadedAddressOnFailedFirstNavigation(),
    provideFocusMainAfterNavigation(),
    { provide: UrlSerializer, useClass: QueryTolerantUrlSerializer },
    provideClientHydration(),
    provideConvex(),
    provideConvexAuth(AuthService),
    provideServiceWorker(
      'ngsw-worker.js',
      serviceWorkerRegistration(SERVICE_WORKER_BUILD, isDevMode()),
    ),
    provideUpdatePrompt(),
  ],
};
