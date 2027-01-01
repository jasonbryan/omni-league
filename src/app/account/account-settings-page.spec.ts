import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  provideRouter,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { BAR_TITLE_PROVIDER, expectBar } from '../shell/testing/bar-title';
import { appRouteTitle } from '../shell/testing/app-route-title';
import { buttonVariants } from '../ui/button/hlm-button';
import { expectBareCard } from '../ui/testing/card';
import { allRadiusClasses } from '../ui/testing/radius-classes';
import { expectSkeletonBoxes } from '../ui/testing/skeleton-boxes';
import { AccountSettingsPage } from './account-settings-page';

@Component({ template: 'home' })
class Home {}

describe('AccountSettingsPage', () => {
  let auth: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;
  let navigationOver: Promise<unknown>;

  async function open() {
    auth = new FakeAuthClient();
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(auth),
        { provide: CONVEX_CLIENT, useValue: convex },
        BAR_TITLE_PROVIDER,
        provideRouter([
          {
            path: 'app/account',
            title: appRouteTitle('account'),
            component: AccountSettingsPage,
          },
          { path: '', component: Home },
        ]),
      ],
    });
    auth.emitSession({ id: 's1' });
    harness = await RouterTestingHarness.create('/app/account');
    navigationOver = firstValueFrom(
      TestBed.inject(Router).events.pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError,
        ),
      ),
    );
    return harness.routeNativeElement!;
  }

  const meSubscriptions = () => convex.activeSubscriptions.filter((s) => s.name === 'users:me');
  const emitMe = (me: { name: string; email?: string }) => {
    for (const sub of meSubscriptions()) sub.emit(me);
  };
  const details = (page: HTMLElement) =>
    page.querySelector<HTMLElement>('section[aria-labelledby="account-details-heading"]')!;
  const signOutButton = (page: HTMLElement) =>
    [...page.querySelectorAll('button')].find((b) => b.textContent?.includes('Sign'));
  const accepted = () => {
    TestBed.inject(AuthService).onChange(true);
    TestBed.tick();
  };
  const settle = async () => {
    await navigationOver;
    await harness.fixture.whenStable();
  };

  it('asks users.me only once Convex has accepted the token', async () => {
    const page = await open();
    TestBed.tick();
    expect(convex.subscriptions).toEqual([]);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Account settings');

    accepted();
    // The page's own queries, the account row and the slim bar's initials, and the home sidebar's organizations and teams.
    expect(convex.activeSubscriptions.map((s) => [s.name, s.args])).toEqual([
      ['users:me', {}],
      ['minors:listMine', {}],
      ['users:me', {}],
      ['users:me', {}],
      ['organizations:listMine', {}],
      ['teams:listMine', {}],
    ]);
  });

  it('shows the name and email under one h1, with Sign out', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor', email: 'maya@example.test' });
    await harness.fixture.whenStable();

    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Account settings');
    const text = page.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('Maya Okafor');
    expect(text).toContain('maya@example.test');
    expect(page.querySelector('span[aria-hidden="true"]')?.textContent?.trim()).toBe('MO');
    expect(details(page).querySelector('[role="status"]')).toBeNull();
    expect(signOutButton(page)?.textContent?.trim()).toBe('Sign out');
  });

  it('shows the name alone when the token has no email', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor' });
    await harness.fixture.whenStable();

    expect(page.textContent).toContain('Maya Okafor');
    expect(page.textContent).not.toContain('@');
  });

  it('shows a skeleton with a status until users.me answers, and Sign out meanwhile', async () => {
    const page = await open();
    accepted();
    await harness.fixture.whenStable();

    const status = details(page).querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe('Loading your account details.');
    expect(status?.classList.contains('sr-only')).toBe(true);
    expect(signOutButton(page)?.textContent?.trim()).toBe('Sign out');
  });

  it('draws every skeleton box through the skeleton', async () => {
    const page = await open();
    accepted();
    await harness.fixture.whenStable();

    expectSkeletonBoxes(details(page), { 'rounded-full': 1, 'rounded-md': 2 });
  });

  it('draws the skeleton avatar rounded-full and its text bars rounded-md', async () => {
    const page = await open();
    accepted();
    await harness.fixture.whenStable();

    const pieces = details(page).querySelectorAll('[aria-hidden="true"] [class*="animate-pulse"]');
    expect(allRadiusClasses(pieces)).toEqual([['rounded-full'], ['rounded-md'], ['rounded-md']]);
  });

  it('shows the skeleton, not an answer, while the token is not yet accepted', async () => {
    const page = await open();
    TestBed.tick();
    await harness.fixture.whenStable();

    expect(details(page).querySelector('[role="status"]')).not.toBeNull();
    expect(convex.subscriptions).toEqual([]);
  });

  it('shows an alert with Try again as a plain link to this page when users.me fails, and keeps Sign out', async () => {
    const page = await open();
    accepted();
    meSubscriptions()[0]?.fail(new Error('down'));
    await harness.fixture.whenStable();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Your account details could not be loaded.',
    );
    expect(signOutButton(page)?.textContent?.trim()).toBe('Sign out');

    const tryAgain = [...page.querySelectorAll('main a')].find(
      (a) => a.textContent?.trim() === 'Try again',
    );
    expect(tryAgain?.getAttribute('href')).toBe('/app/account');
    expect(tryAgain?.hasAttribute('routerLink')).toBe(false);
  });

  it('shows the same alert when the signed-in user has no record', async () => {
    const page = await open();
    accepted();
    for (const sub of meSubscriptions()) sub.emit(null);
    await harness.fixture.whenStable();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Your account details could not be loaded.',
    );
    expect(details(page).querySelector('[role="status"]')).toBeNull();
    expect(signOutButton(page)?.textContent?.trim()).toBe('Sign out');
  });

  it('Sign out is an outline button that signs out and goes to /', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor', email: 'maya@example.test' });
    await harness.fixture.whenStable();

    const button = signOutButton(page)!;
    expect(button.getAttribute('type')).toBe('button');
    expect([...button.classList].sort()).toEqual(
      buttonVariants({ variant: 'outline', size: 'md' }).split(' ').sort(),
    );
    button.click();
    await settle();

    expect(auth.signOuts).toBe(1);
    expect(TestBed.inject(AuthService).signedIn()).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('reads "Signing out…" while the request is pending, and a second press does nothing', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor' });
    await harness.fixture.whenStable();

    auth.holdSignOut = true;
    const button = signOutButton(page)!;
    button.click();
    button.click();
    await auth.signOutHeld();
    await harness.fixture.whenStable();
    expect(button.textContent?.trim()).toBe('Signing out…');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(auth.signOuts).toBe(1);

    auth.releaseSignOut();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('goes to / when the sign-out answers after one macrotask', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor' });
    await harness.fixture.whenStable();

    auth.holdSignOut = true;
    signOutButton(page)!.click();
    await auth.signOutHeld();
    setTimeout(() => auth.releaseSignOut(), 10);
    await settle();

    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('draws the details panel in a bare helm card', async () => {
    const page = await open();
    expectBareCard(
      page.querySelector('section[aria-labelledby="account-details-heading"]'),
      'mt-6 max-w-xl overflow-hidden',
    );
  });

  it('still signs this browser out and goes to / when the sign-out request is rejected', async () => {
    const page = await open();
    accepted();
    emitMe({ name: 'Maya Okafor' });
    await harness.fixture.whenStable();

    auth.signOutRejects = true;
    signOutButton(page)!.click();
    await settle();

    expect(auth.signOuts).toBe(1);
    expect(TestBed.inject(AuthService).signedIn()).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('names the page in the slim bar from its route title, as the tab title does', async () => {
    const page = await open();
    accepted();
    await harness.fixture.whenStable();
    expectBar(page, 'Account settings');
  });

  describe('offline with no answer from users.me', () => {
    const LINE = "Your details show when you're connected.";

    function setBrowserOnline(online: boolean) {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
      window.dispatchEvent(new Event(online ? 'online' : 'offline'));
      TestBed.tick();
    }
    const squash = (element: Element) => element.textContent?.replace(/\s+/g, ' ').trim();

    afterEach(() => vi.restoreAllMocks());

    it.each([
      ['a kept session, whose query waits on Convex accepting the token', false],
      ['a session Convex accepted, whose query has not answered', true],
    ])(
      'keeps the heading and section and shows the line in place of the skeleton with %s',
      async (_n, accept) => {
        const page = await open();
        if (accept) accepted();
        setBrowserOnline(false);
        await harness.fixture.whenStable();

        expect(page.querySelector('h1')?.textContent?.trim()).toBe('Account settings');
        expect(details(page).querySelector('h2')?.textContent?.trim()).toBe('Your details');
        const line = details(page).querySelector('p');
        expect(line && squash(line)).toBe(LINE);
        expect(line?.matches('app-offline-line > p[data-slot="offline-line"]')).toBe(true);
        expect(line?.className).toContain('text-muted-foreground');
        expect(line?.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
        expect(details(page).querySelector('[data-slot="skeleton"], [role="status"]')).toBeNull();
        expect(page.textContent).not.toContain('Loading your account details.');
        expect(page.querySelector('main [role="alert"]')).toBeNull();
      },
    );

    it('keeps Sign out, and pressing it signs out and goes to /', async () => {
      const page = await open();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      const button = signOutButton(page)!;
      expect(button.textContent?.trim()).toBe('Sign out');

      button.click();
      await settle();
      expect(auth.signOuts).toBe(1);
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('shows the skeleton while online, before online turns false', async () => {
      const page = await open();
      accepted();
      expect(details(page).querySelector('[role="status"]')?.textContent).toContain(
        'Loading your account details.',
      );
      expect(page.textContent).not.toContain(LINE);
    });

    it('shows the name and email without a reload once the connection returns', async () => {
      const page = await open();
      accepted();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(page.textContent).toContain(LINE);

      setBrowserOnline(true);
      emitMe({ name: 'Maya Okafor', email: 'maya@example.test' });
      await harness.fixture.whenStable();
      expect(page.textContent).not.toContain(LINE);
      expect(page.textContent).toContain('Maya Okafor');
      expect(page.textContent).toContain('maya@example.test');
    });

    it('keeps the details a page that loaded online had', async () => {
      const page = await open();
      accepted();
      emitMe({ name: 'Maya Okafor', email: 'maya@example.test' });
      await harness.fixture.whenStable();
      setBrowserOnline(false);
      await harness.fixture.whenStable();
      expect(page.textContent).toContain('Maya Okafor');
      expect(page.textContent).not.toContain(LINE);
    });
  });
});
