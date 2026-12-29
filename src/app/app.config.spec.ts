import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationError, Router, TitleStrategy, UrlSerializer, type Route } from '@angular/router';
import { SwRegistrationOptions, SwUpdate } from '@angular/service-worker';
import { App } from './app';
import { appConfig } from './app.config';
import { appRoutes } from './app.routes.app';
import { AUTH_CLIENT } from './core/auth/auth-client';
import { AuthService } from './core/auth/auth.service';
import { CONVEX_AUTH, CONVEX_CLIENT, CONVEX_CLIENT_FACTORY } from './core/data/convex';
import { CONVEX_SERVER_QUERIES } from './core/data/convex/inject-query';
import { AppUpdates } from './core/service-worker/app-updates';
import { PageTitleStrategy } from './core/page-title';
import { QueryTolerantUrlSerializer } from './core/url-serializer';
import { HlmSheet, HlmSheetContent, HlmSheetPortal } from './ui/sheet';
import { overlayPanes, removePopoverApi, stubPopoverApi } from './ui/testing/overlay-panes';

// TestBed has no server response, so provideClientHydration() warns NG0505. That warning is a test
// artifact (the real browser receives server-rendered HTML); every other console call fails the test.
const isTestOnlyHydrationWarning = (args: unknown[]) =>
  typeof args[0] === 'string' && args[0].startsWith('NG0505:');

@Component({
  imports: [HlmSheet, HlmSheetContent, HlmSheetPortal],
  template: `
    <hlm-sheet>
      <hlm-sheet-content *hlmSheetPortal>Content</hlm-sheet-content>
    </hlm-sheet>
  `,
})
class SheetHost {
  readonly sheet = viewChild.required(HlmSheet);
}

describe('appConfig with no Convex URL', () => {
  it('registers the Convex provider, creates no client, and renders the front page silently', async () => {
    const factory = vi.fn();
    const consoleSpies = (['error', 'warn', 'info', 'log'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, { provide: CONVEX_CLIENT_FACTORY, useValue: factory }],
    });

    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();

    expect(TestBed.inject(CONVEX_CLIENT)).toBeNull();
    expect(factory).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent.trim()).toBe(
      'Find your next game',
    );
    for (const spy of consoleSpies) {
      expect(spy.mock.calls.filter((args) => !isTestOnlyHydrationWarning(args))).toEqual([]);
      spy.mockRestore();
    }
  });

  describe('in a browser with the popover API', () => {
    beforeEach(stubPopoverApi);
    afterEach(removePopoverApi);

    it('opens a sheet in the overlay container, not the popover top layer', async () => {
      TestBed.configureTestingModule({ providers: [...appConfig.providers] });
      const fixture = TestBed.createComponent(SheetHost);
      fixture.detectChanges();

      fixture.componentInstance.sheet().open();
      await fixture.whenStable();

      expect(overlayPanes()).toEqual([{ inContainer: true, inPopover: false }]);
    });
  });

  it('registers AuthService as the Convex auth source, with no Better Auth client', () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    expect(TestBed.inject(CONVEX_AUTH)).toBe(TestBed.inject(AuthService));
    expect(TestBed.inject(AUTH_CLIENT)).toBeNull();
    expect(TestBed.inject(AuthService).signedIn()).toBe(false);
  });

  it('provides the service worker, off in development builds, and adds no update prompt', async () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    expect(TestBed.inject(SwRegistrationOptions)).toEqual({
      enabled: false,
      registrationStrategy: 'registerWhenStable:30000',
    });
    expect(TestBed.inject(SwUpdate).isEnabled).toBe(false);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(TestBed.inject(AppUpdates).start()).toBe(false);
    expect(document.body.querySelector('app-update-prompt')).toBeNull();
  });

  it('hands route titles to PageTitle', () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    expect(TestBed.inject(TitleStrategy)).toBeInstanceOf(PageTitleStrategy);
  });

  it('gives every /app page, the admin sections and the catch-all included, a title', () => {
    const withoutTitle = (routes: readonly Route[], parent = ''): string[] =>
      routes.flatMap((route) => {
        const path = `${parent}/${route.path}`;
        if (route.children) return withoutTitle(route.children, path);
        return route.loadComponent && !route.title ? [path] : [];
      });

    expect(withoutTitle(appRoutes)).toEqual([]);
    expect(appRoutes.at(-1)?.path).toBe('**');
    expect(appRoutes.at(-1)?.title).toBe('Page not found | Omni League');
  });

  it('provides no server query loader, so the browser build leaves out the Convex HTTP client', () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    expect(TestBed.inject(CONVEX_SERVER_QUERIES, null)).toBeNull();
  });

  it('reads a URL with an undecodable query string as its path, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });

    expect(TestBed.inject(UrlSerializer)).toBeInstanceOf(QueryTolerantUrlSerializer);
    expect(TestBed.inject(Router).parseUrl('/organizations/acme?ref=%').toString()).toBe(
      '/organizations/acme',
    );
    expect(warn.mock.calls.filter((args) => !isTestOnlyHydrationWarning(args))).toEqual([]);
    warn.mockRestore();
  });

  it('settles a navigation to a page that fails to load as false, with the page and address kept', async () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers] });
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: '', children: [] },
      { path: 'broken', loadComponent: () => Promise.reject(new TypeError('Load failed')) },
    ]);
    await router.navigateByUrl('/');
    const failures: NavigationError[] = [];
    router.events.subscribe((event) => {
      if (event instanceof NavigationError) failures.push(event);
    });

    await expect(router.navigateByUrl('/broken')).resolves.toBe(false);
    expect(failures).toHaveLength(1);
    expect(router.url).toBe('/');
  });
});
