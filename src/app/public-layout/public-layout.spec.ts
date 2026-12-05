import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../core/auth/auth.service';
import { FakeAuthClient, provideFakeAuthClient } from '../core/auth/testing/fake-auth-client';
import { CONVEX_CLIENT } from '../core/data/convex';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { dispatchClick, dispatchMouseDown } from '../core/testing/dispatch-event';
import { PublicLayout } from './public-layout';

@Component({
  selector: 'app-public-layout-test-page',
  imports: [PublicLayout],
  template: `
    <app-public-layout>
      <h1>Page heading</h1>
    </app-public-layout>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestPage {}

describe('PublicLayout', () => {
  let auth: FakeAuthClient;
  let convex: FakeConvexClient;
  let harness: RouterTestingHarness;

  async function open(url = '/organizations/gulf-coast', session: { id: string } | null = null) {
    auth = new FakeAuthClient();
    convex = new FakeConvexClient();
    TestBed.configureTestingModule({
      providers: [
        provideFakeAuthClient(auth),
        { provide: CONVEX_CLIENT, useValue: convex },
        provideRouter([{ path: '**', component: TestPage }]),
      ],
    });
    auth.emitSession(session);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
    return harness.fixture.nativeElement as HTMLElement;
  }

  const labels = (links: Iterable<Element>) => [...links].map((a) => a.textContent.trim());

  describe('landmarks', () => {
    it('has one header holding the top bar, one main#main with tabindex -1, and one footer', async () => {
      const page = await open();

      expect(page.querySelectorAll('header')).toHaveLength(1);
      expect(page.querySelectorAll('footer')).toHaveLength(1);
      const mains = page.querySelectorAll('main');
      expect(mains).toHaveLength(1);
      expect(mains[0].id).toBe('main');
      expect(mains[0].getAttribute('tabindex')).toBe('-1');
      expect(page.querySelector('header')?.contains(page.querySelector('a[href="/"]'))).toBe(true);
      expect(page.querySelector('header')?.contains(mains[0])).toBe(false);
      expect(page.querySelector('footer')?.contains(mains[0])).toBe(false);
    });

    it('puts the footer links in one navigation landmark named "Footer", inside the footer', async () => {
      const page = await open();

      const navs = page.querySelectorAll('nav');
      expect(navs).toHaveLength(1);
      expect(navs[0].getAttribute('aria-label')).toBe('Footer');
      expect(page.querySelector('footer')?.contains(navs[0])).toBe(true);
      expect(page.querySelector('header nav')).toBeNull();
    });

    it('hides the footer, and only the footer, while a page skeleton is inside it', async () => {
      const page = await open();

      const layout = page.querySelector('footer')!.parentElement!;
      expect(layout.className).toContain('[&:has([data-page-loading])>footer]:hidden');
    });

    it('projects the page into main, after the header and before the footer', async () => {
      const page = await open();

      const main = page.querySelector('main')!;
      expect(main.querySelector('h1')?.textContent).toBe('Page heading');
      expect(
        page.querySelector('header')!.compareDocumentPosition(main) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        main.compareDocumentPosition(page.querySelector('footer')!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });

  describe('skip link', () => {
    const skipLink = (page: HTMLElement) =>
      page.querySelector<HTMLAnchorElement>('a[href$="#main"]')!;

    it('does not call preventDefault on a click Angular replays after hydration', async () => {
      const page = await open();

      const { preventDefaultCalls } = dispatchClick(skipLink(page), { replayed: true });

      expect(preventDefaultCalls()).toBe(0);
      expect(document.activeElement).not.toBe(page.querySelector('main'));
    });

    it('calls preventDefault once and focuses main#main on a plain left click', async () => {
      const page = await open();

      const { preventDefaultCalls } = dispatchClick(skipLink(page));

      expect(preventDefaultCalls()).toBe(1);
      expect(document.activeElement).toBe(page.querySelector('main#main'));
    });

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Meta', { metaKey: true }],
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
      ['the middle button', { button: 1 }],
      ['the right button', { button: 2 }],
    ])('leaves the click to the browser with %s', async (_modifier, init) => {
      const page = await open();

      const { preventDefaultCalls } = dispatchClick(skipLink(page), { init });

      expect(preventDefaultCalls()).toBe(0);
      expect(document.activeElement).not.toBe(page.querySelector('main'));
    });

    it('calls preventDefault once on a plain primary mousedown', async () => {
      const page = await open();

      const { preventDefaultCalls } = dispatchMouseDown(skipLink(page));

      expect(preventDefaultCalls()).toBe(1);
    });

    it('does not call preventDefault on a mousedown Angular replays after hydration', async () => {
      const page = await open();

      const { preventDefaultCalls } = dispatchMouseDown(skipLink(page), { replayed: true });

      expect(preventDefaultCalls()).toBe(0);
    });

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Meta', { metaKey: true }],
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
      ['the middle button', { button: 1 }],
      ['the right button', { button: 2 }],
    ])('leaves the mousedown to the browser with %s', async (_modifier, init) => {
      const page = await open();

      const { preventDefaultCalls } = dispatchMouseDown(skipLink(page), { init });

      expect(preventDefaultCalls()).toBe(0);
    });
  });

  describe('top bar', () => {
    it('starts with the skip link to #main, then "Omni League" to the home page, then "Sign in"', async () => {
      const page = await open('/organizations/gulf-coast?ott=SECRET');

      const links = [...page.querySelectorAll('a')];
      expect(links[0].textContent.trim()).toBe('Skip to main content');
      expect(links[0].getAttribute('href')).toBe('/organizations/gulf-coast?ott=SECRET#main');
      const header = page.querySelector('header')!;
      expect(labels(header.querySelectorAll('a'))).toEqual([
        'Omni League',
        'Find a program',
        'Sign in',
      ]);
      expect(header.querySelector('a')?.getAttribute('href')).toBe('/');
      expect(header.querySelector('a[href^="/sign-in"]')?.getAttribute('href')).toBe(
        '/sign-in?returnTo=%2Forganizations%2Fgulf-coast%3Fott%3DSECRET',
      );
    });

    describe('Find a program', () => {
      const search = (page: HTMLElement) =>
        page.querySelector<HTMLFormElement>('header form[role="search"]');
      const phoneLink = (page: HTMLElement) =>
        page.querySelector<HTMLAnchorElement>('header a[href="/programs"]');

      it('puts a search form named "Find a program" after the brand link, submitting q to /programs by GET', async () => {
        const page = await open();

        const form = search(page);
        expect(form?.getAttribute('aria-label')).toBe('Find a program');
        expect(form?.getAttribute('method')).toBe('get');
        expect(form?.getAttribute('action')).toBe('/programs');
        const label = form?.querySelector('label');
        const field = form?.querySelector('input');
        expect(label?.textContent.trim()).toBe('Find a program');
        expect(label?.htmlFor).toBe(field?.id);
        expect(field?.getAttribute('name')).toBe('q');
        expect(field?.getAttribute('type')).toBe('search');
        expect(field?.getAttribute('placeholder')).toBe('Find a program');
        expect(form?.querySelector('button')).toBeNull();
        expect(
          page.querySelector('header a')!.compareDocumentPosition(form!) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      });

      it('shows the field from 768px and the link below it, each hidden at the other size', async () => {
        const page = await open();

        expect(search(page)?.classList.contains('hidden')).toBe(true);
        expect(search(page)?.classList.contains('md:block')).toBe(true);
        expect(phoneLink(page)?.classList.contains('md:hidden')).toBe(true);
      });

      it('links to /programs with the name "Find a program" in a target 44px square', async () => {
        const page = await open();

        const link = phoneLink(page);
        expect(link?.textContent.trim()).toBe('Find a program');
        expect(link?.classList.contains('size-11')).toBe(true);
        expect(link?.querySelector('ng-icon')?.getAttribute('aria-hidden')).toBe('true');
      });

      it.each(['/programs', '/programs?q=coed', '/programs?type=tournament&q=open'])(
        'shows neither on %s, and the account side moves to the right edge',
        async (url) => {
          const page = await open(url);

          expect(search(page)).toBeNull();
          expect(phoneLink(page)).toBeNull();
          expect(labels(page.querySelectorAll('header a'))).toEqual(['Omni League', 'Sign in']);
          expect(
            page.querySelector('app-top-bar-account')?.parentElement?.classList.contains('ms-auto'),
          ).toBe(true);
        },
      );

      it('anchors the controls so the account link replacing "Sign in" moves none of them', async () => {
        const page = await open();

        const bar = page.querySelector('header > div')!;
        expect(bar.classList.contains('md:grid')).toBe(true);
        expect(search(page)?.classList.contains('md:col-start-2')).toBe(true);
        expect(phoneLink(page)?.classList.contains('ms-auto')).toBe(false);
        const side = page.querySelector('app-top-bar-account')?.parentElement;
        expect(side?.classList.contains('ms-auto')).toBe(true);
        expect(side?.classList.contains('md:col-start-3')).toBe(true);
      });

      it.each(['/leagues/x', '/programs/x'])(
        'keeps the field on a path that only starts with a search page path',
        async (url) => {
          const page = await open(url);

          expect(search(page)).not.toBeNull();
        },
      );

      it('goes to /programs?q= with the typed words through the router, not a page load', async () => {
        const page = await open();
        const field = search(page)!.querySelector('input')!;
        field.value = '  coed ';
        field.dispatchEvent(new Event('input'));
        const submit = new Event('submit', { cancelable: true });
        search(page)!.dispatchEvent(submit);
        await harness.fixture.whenStable();

        expect(submit.defaultPrevented).toBe(true);
        expect(TestBed.inject(Router).url).toBe('/programs?q=coed');
      });

      it('goes to /programs without a query when the field is empty', async () => {
        const page = await open();
        search(page)!.dispatchEvent(new Event('submit', { cancelable: true }));
        await harness.fixture.whenStable();

        expect(TestBed.inject(Router).url).toBe('/programs');
      });
    });

    it('lets the account side shrink, so a long name is cut short before the bar scrolls sideways', async () => {
      const page = await open();

      const side = page.querySelector('app-top-bar-account')?.parentElement;
      expect(side?.classList.contains('min-w-0')).toBe(true);
      expect(side?.classList.contains('shrink-0')).toBe(false);
      expect(side?.className).toContain("[&_a[href='/app']]:shrink");
    });

    it('has no menu button, no sidebar, and no dialog', async () => {
      const page = await open();

      expect(page.querySelector('button')).toBeNull();
      expect(page.querySelector('aside')).toBeNull();
      expect(page.querySelector('[aria-label="Open navigation"]')).toBeNull();
      expect(page.querySelector('[role="dialog"]')).toBeNull();
    });

    it('shows the account link in place of "Sign in" for a signed-in visitor, after hydration', async () => {
      const page = await open('/organizations/gulf-coast', { id: 'u1' });
      TestBed.inject(AuthService).onChange(true);
      TestBed.tick();
      convex.activeSubscriptions.find((s) => s.name === 'users:me')?.emit({ name: 'Tasha Greene' });
      await harness.fixture.whenStable();

      const header = page.querySelector('header')!;
      expect(header.querySelector('a[href^="/sign-in"]')).toBeNull();
      expect(header.querySelector('a[href="/app"]')?.textContent).toContain('Tasha Greene');
    });
  });

  describe('offline note', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('sits directly below the top bar, as a status region, before main', async () => {
      const page = await open();

      const region = page.querySelector('header')?.nextElementSibling;
      expect(region?.tagName).toBe('APP-OFFLINE-NOTE');
      expect(region?.getAttribute('role')).toBe('status');
      expect(region?.nextElementSibling?.tagName).toBe('MAIN');
    });

    it('shows the note while offline', async () => {
      const page = await open();
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();

      expect(page.querySelector('header + [role="status"] [data-offline-note]')).not.toBeNull();
    });
  });

  describe('footer', () => {
    it('shows the brand, the tagline, the two link groups, and the copyright', async () => {
      const page = await open();

      const footer = page.querySelector('footer')!;
      expect(footer.textContent).toContain('Omni League');
      expect(footer.textContent).toContain(
        'Recreational leagues for beach volleyball, soccer, and softball.',
      );
      expect(footer.textContent).toContain('© 2026 Omni League');
      expect(labels(footer.querySelectorAll('nav h2'))).toEqual(['Players', 'Organizers']);
    });

    it('links Find a program, Your account, Create an organization, and Sign in to manage', async () => {
      const page = await open();

      const links = [...page.querySelectorAll('footer nav a')];
      expect(links.map((a) => [a.textContent.trim(), a.getAttribute('href')])).toEqual([
        ['Find a program', '/programs'],
        ['Your account', '/app'],
        ['Create an organization', '/app/organizations/new'],
        ['Sign in to manage', '/sign-in?returnTo=%2Forganizations%2Fgulf-coast'],
      ]);
    });

    it.each([
      [
        '/organizations/gulf-coast/leagues/x?tab=a#top',
        '%2Forganizations%2Fgulf-coast%2Fleagues%2Fx%3Ftab%3Da%23top',
      ],
      ['/', '%2F'],
      ['/sign-up?returnTo=%2Fleagues%2Fx%2Fregister', '%2Fleagues%2Fx%2Fregister'],
      ['/sign-up', '%2Fapp'],
      ['/sign-in?returnTo=%2Fleagues%2Fx%2Fregister', '%2Fleagues%2Fx%2Fregister'],
      ['/sign-in', '%2Fapp'],
    ])('on %s "Sign in to manage" returns to %s after sign-in', async (url, returnTo) => {
      const page = await open(url);

      const link = [...page.querySelectorAll('footer nav a')].find(
        (a) => a.textContent.trim() === 'Sign in to manage',
      );
      expect(link?.getAttribute('href')).toBe(`/sign-in?returnTo=${returnTo}`);
    });

    it.each([
      ['/sign-up', true],
      ['/sign-up?returnTo=%2Fleagues%2Fx%2Fregister', true],
      ['/sign-in', true],
      ['/', false],
      ['/organizations/gulf-coast', false],
    ])('on %s "Sign in to manage" replaces the history entry: %s', async (url, replaceUrl) => {
      const page = await open(url);
      const link = [...page.querySelectorAll('footer nav a')].find(
        (a) => a.textContent.trim() === 'Sign in to manage',
      )!;
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      dispatchClick(link);
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.mock.calls[0][1]?.replaceUrl ?? false).toBe(replaceUrl);
    });
  });
});
