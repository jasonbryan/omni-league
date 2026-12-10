import {
  ApplicationRef,
  ErrorHandler,
  type EmbeddedViewRef,
  type Type,
  type ViewRef,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONVEX_CLIENT, ConvexConnection } from '../core/data/convex';
import { OFFLINE_SIGNAL_DELAY_MS } from '../core/data/convex/connection';
import { RELOAD_PAGE } from '../core/service-worker/app-updates';
import { PageTitle } from '../core/page-title';
import { FakeConvexClient } from '../core/data/convex/testing/fake-convex-client';
import { dispatchMouseDown } from '../core/testing/dispatch-event';
import { buttonVariants } from '../ui/button';
import { expectSkeletonBoxes } from '../ui/testing/skeleton-boxes';
import { hlm } from '../ui/utils';
import { LOAD_SHELL_SHEET, Shell } from './shell';
import { skipLinkHref } from './skip-link';
import { LOAD_PAGE } from './follow-link';
import { PendingTestPage, PlainTestPage, SidebarTestPage } from './testing/test-pages';

function emptyRouter(): Router {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  return TestBed.inject(Router);
}

function expectOnThisSite(href: string): void {
  expect(href).toMatch(/^\/(?![/\\])/);
  expect(href.endsWith('#main')).toBe(true);
}

async function render(
  page: Type<unknown>,
  url = '/',
  routes: Routes = [{ path: '**', component: page }],
): Promise<RouterTestingHarness> {
  TestBed.configureTestingModule({
    providers: [
      { provide: CONVEX_CLIENT, useValue: new FakeConvexClient() },
      provideRouter(routes),
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return harness;
}

function host(harness: RouterTestingHarness): HTMLElement {
  return harness.fixture.nativeElement as HTMLElement;
}

function skipLink(harness: RouterTestingHarness): HTMLAnchorElement {
  const link = host(harness).querySelector('a');
  if (!link) throw new Error('no link rendered');
  return link;
}

function main(harness: RouterTestingHarness): HTMLElement {
  const element = host(harness).querySelector<HTMLElement>('main');
  if (!element) throw new Error('no main rendered');
  return element;
}

function menuButton(harness: RouterTestingHarness): HTMLButtonElement {
  const button = host(harness).querySelector<HTMLButtonElement>(
    'button[aria-label="Open navigation"]',
  );
  if (!button) throw new Error('no menu button rendered');
  return button;
}

const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="dialog"]');

/** The shell attaches the sheet's host view there: it has no view container in its template, so the sheet's host element is in no document. */
function trackAppViews(onAttach?: (view: ViewRef) => void): {
  attached: ViewRef[];
  detached: ViewRef[];
} {
  const appRef = TestBed.inject(ApplicationRef);
  const attached: ViewRef[] = [];
  const detached: ViewRef[] = [];
  const attachView = appRef.attachView.bind(appRef);
  const detachView = appRef.detachView.bind(appRef);
  vi.spyOn(appRef, 'attachView').mockImplementation((view) => {
    attached.push(view);
    onAttach?.(view);
    attachView(view);
  });
  vi.spyOn(appRef, 'detachView').mockImplementation((view) => {
    detached.push(view);
    detachView(view);
  });
  return { attached, detached };
}

function sheetHostElement(view: ViewRef): Element {
  const [element] = (view as EmbeddedViewRef<unknown>).rootNodes as Node[];
  if (!(element instanceof Element)) throw new Error('the sheet view has no host element');
  return element;
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 3; i++) await harness.fixture.whenStable();
}

describe('Shell', () => {
  describe('skip link', () => {
    it('is the first focusable element, reads "Skip to main content", and targets main#main', async () => {
      const harness = await render(PlainTestPage);
      const first = host(harness).querySelector('a[href], button, [tabindex]:not([tabindex="-1"])');
      expect(first).toBe(skipLink(harness));
      expect(skipLink(harness).textContent.trim()).toBe('Skip to main content');
      expect(main(harness).id).toBe('main');
      expect(main(harness).getAttribute('tabindex')).toBe('-1');
    });

    it('keeps the path and query string and adds #main', async () => {
      const harness = await render(PlainTestPage, '/organizations/x?y=1');
      expect(skipLink(harness).getAttribute('href')).toBe('/organizations/x?y=1#main');
    });

    it('replaces the current fragment with #main', async () => {
      const harness = await render(PlainTestPage, '/organizations/x?y=1#league-2');
      expect(skipLink(harness).getAttribute('href')).toBe('/organizations/x?y=1#main');
    });

    // An href starting with `//` (or `/\`, which browsers read the same way) would leave the site.
    for (const url of [
      '//evil.com/x',
      '///evil.com/x',
      '/(//evil.com)',
      '/(//(evil.com:////',
      '/%5Cevil.com/x',
      '/%2F%2Fevil.com',
    ]) {
      it(`starts with a single slash at ${url}`, async () => {
        const harness = await render(PlainTestPage, url);
        const href = skipLink(harness).getAttribute('href') ?? '';
        expect(href).toMatch(/^\/(?![/\\])/);
        expect(href.endsWith('#main')).toBe(true);
      });
    }

    // A leading `//` or `/\` would leave the site, and skipLinkHref does not trust the serializer to
    // avoid one, so these assert where the href points rather than one router's exact output.
    for (const url of ['/(//evil.com)', '//(//evil.com:)']) {
      it(`skipLinkHref keeps ${url} on this site`, () => {
        expectOnThisSite(skipLinkHref(emptyRouter(), url));
      });
    }

    it('skipLinkHref without the query keeps /(//evil.com)?ott=SECRET on this site and drops the query', () => {
      const href = skipLinkHref(emptyRouter(), '/(//evil.com)?ott=SECRET', false);
      expectOnThisSite(href);
      expect(href).not.toContain('?');
      expect(href).not.toContain('ott=SECRET');
    });

    for (const serialized of ['//evil.com#main', '/\\evil.com#main']) {
      it(`skipLinkHref collapses ${serialized} from the serializer to a single leading slash`, () => {
        const router = emptyRouter();
        vi.spyOn(router, 'serializeUrl').mockReturnValue(serialized);
        expect(skipLinkHref(router, '/x')).toBe('/evil.com#main');
      });
    }

    it('skipLinkHref without the query keeps the path and drops the query and fragment', () => {
      expect(skipLinkHref(emptyRouter(), '/organizations/x?ott=SECRET&y=1#top', false)).toBe(
        '/organizations/x#main',
      );
    });

    it('follows the URL after a navigation', async () => {
      const harness = await render(PlainTestPage, '/a');
      expect(skipLink(harness).getAttribute('href')).toBe('/a#main');
      await harness.navigateByUrl('/b?z=2#top');
      expect(skipLink(harness).getAttribute('href')).toBe('/b?z=2#main');
    });

    it('focuses main when activated, without leaving the page', async () => {
      const harness = await render(PlainTestPage, '/organizations/x');
      skipLink(harness).click();
      expect(document.activeElement).toBe(main(harness));
      expect(TestBed.inject(Router).url).toBe('/organizations/x');
    });

    it('calls preventDefault once on a plain primary mousedown', async () => {
      const harness = await render(PlainTestPage);

      const { preventDefaultCalls } = dispatchMouseDown(skipLink(harness));

      expect(preventDefaultCalls()).toBe(1);
    });

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Meta', { metaKey: true }],
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
      ['the middle button', { button: 1 }],
      ['the right button', { button: 2 }],
    ])('leaves the mousedown to the browser with %s', async (_modifier, init) => {
      const harness = await render(PlainTestPage);

      const { preventDefaultCalls } = dispatchMouseDown(skipLink(harness), { init });

      expect(preventDefaultCalls()).toBe(0);
    });
  });

  describe('slim bar', () => {
    it('is a header shown below 1024px only, with the menu button, the title, and the account initials', async () => {
      const harness = await render(PlainTestPage);
      const header = host(harness).querySelector('header')!;
      expect(header.classList).toContain('lg:hidden');
      expect(header.querySelector('button[aria-label="Open navigation"]')).not.toBeNull();
      expect(header.querySelector('p')?.textContent).toBe('Omni League');
      expect(header.querySelector('app-account-row')).not.toBeNull();
      expect(header.querySelectorAll('a')).toHaveLength(0);
    });

    it('shows the text PageTitle holds', async () => {
      const harness = await render(SidebarTestPage);
      TestBed.inject(PageTitle).set(['Sunday Reverse Coed 4s', 'Test organization']);
      harness.detectChanges();
      expect(host(harness).querySelector('header p')?.textContent).toBe('Sunday Reverse Coed 4s');
    });

    it('shows the bar option of PageTitle in place of the first part', async () => {
      const harness = await render(PlainTestPage);
      TestBed.inject(PageTitle).set(['Overview', 'Test organization'], {
        bar: 'Test organization',
      });
      harness.detectChanges();
      expect(host(harness).querySelector('header p')?.textContent).toBe('Test organization');
    });

    it('follows a later title of the same page', async () => {
      const harness = await render(PlainTestPage);
      const pageTitle = TestBed.inject(PageTitle);
      pageTitle.set(['League']);
      harness.detectChanges();
      expect(host(harness).querySelector('header p')?.textContent).toBe('League');
      pageTitle.set(['Sunday Reverse Coed 4s', 'Test organization']);
      harness.detectChanges();
      expect(host(harness).querySelector('header p')?.textContent).toBe('Sunday Reverse Coed 4s');
    });

    it('keeps one truncated line at the bar height whatever the text', async () => {
      const harness = await render(PlainTestPage);
      TestBed.inject(PageTitle).set(['x'.repeat(100)]);
      harness.detectChanges();
      const header = host(harness).querySelector('header')!;
      expect(header.classList).toContain('h-14');
      expect(header.querySelector('p')?.classList).toContain('truncate');
    });

    it('has no Sign in link and no link to the public home', async () => {
      const harness = await render(PlainTestPage);
      expect(host(harness).querySelector('a[href^="/sign-in"]')).toBeNull();
      expect(host(harness).querySelector('header a[href="/"]')).toBeNull();
    });
  });

  describe('sidebar slot', () => {
    const column = (harness: RouterTestingHarness) =>
      main(harness).parentElement!.previousElementSibling!;

    it('without a sidebar template: renders the home sidebar and the account row in the column before main', async () => {
      const harness = await render(PlainTestPage);
      const navs = host(harness).querySelectorAll('nav');
      expect(navs).toHaveLength(1);
      expect(navs[0]?.getAttribute('aria-label')).toBe('Your account');
      expect(column(harness).contains(navs[0] ?? null)).toBe(true);
      expect(column(harness).querySelector('app-account-row')).not.toBeNull();
      expect(menuButton(harness)).not.toBeNull();
    });

    it('with a sidebar template: renders it once in the column, with the account row after it, and not the home sidebar', async () => {
      const harness = await render(SidebarTestPage);
      const navs = host(harness).querySelectorAll('nav[aria-label="Test organization"]');
      expect(navs).toHaveLength(1);
      expect(host(harness).querySelector('nav[aria-label="Your account"]')).toBeNull();
      const col = column(harness);
      expect(col.contains(navs[0] ?? null)).toBe(true);
      const row = col.querySelector('app-account-row')!;
      expect(navs[0].compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const button = menuButton(harness);
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(button.getAttribute('type')).toBe('button');
      expect(button.hasAttribute('aria-controls')).toBe(false);
      expect(dialog()).toBeNull();
    });

    it('hides the column below 1024px and the top bar from 1024px', async () => {
      const harness = await render(SidebarTestPage);
      expect([...column(harness).classList]).toEqual(
        expect.arrayContaining(['hidden', 'lg:block']),
      );
      expect(host(harness).querySelector('header')?.classList).toContain('lg:hidden');
    });

    it('shows a loading skeleton, not the home sidebar, while the page waits for its sidebar', async () => {
      const harness = await render(PendingTestPage);
      expect(host(harness).querySelector('nav')).toBeNull();
      expect(column(harness).querySelector('[role="status"]')?.textContent).toContain('Loading');
      expect(column(harness).querySelector('app-account-row')).not.toBeNull();
    });

    describe('while offline', () => {
      function setBrowserOnline(online: boolean): void {
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
        window.dispatchEvent(new Event(online ? 'online' : 'offline'));
        TestBed.tick();
      }

      afterEach(() => vi.restoreAllMocks());

      it('shows the home sidebar in the column in place of the skeleton, with no item current', async () => {
        const harness = await render(PendingTestPage);
        setBrowserOnline(false);
        await harness.fixture.whenStable();
        const col = column(harness);
        expect(col.querySelector('app-home-sidebar')).not.toBeNull();
        expect(col.querySelector('[data-slot="sidebar-head-skeleton"]')).toBeNull();
        expect(
          [...col.querySelectorAll('[role="status"]')].map((status) => status.textContent),
        ).not.toContain('Loading navigation.');
        expect(col.querySelector('[aria-current]')).toBeNull();
        expect(col.querySelector('app-account-row')).not.toBeNull();
      });

      it('shows the skeleton again for as long as online is true, and the home sidebar once it is false', async () => {
        const harness = await render(PendingTestPage);
        expect(column(harness).querySelector('app-home-sidebar')).toBeNull();
        setBrowserOnline(false);
        await harness.fixture.whenStable();
        expect(column(harness).querySelector('app-home-sidebar')).not.toBeNull();
        setBrowserOnline(true);
        await harness.fixture.whenStable();
        expect(column(harness).querySelector('app-home-sidebar')).toBeNull();
        expect(column(harness).querySelector('[data-slot="sidebar-head-skeleton"]')).not.toBeNull();
      });
    });

    it('draws the loading skeleton through the skeleton, with the mark rounded-lg, the bars rounded-md, and the account avatar rounded-full', async () => {
      const harness = await render(PendingTestPage);
      expectSkeletonBoxes(column(harness), {
        'rounded-lg': 1,
        'rounded-md': 8,
        'rounded-full': 1,
      });
    });

    it('shapes the loading skeleton as the loaded sidebar: a head with a mark and two bars, 4 rows, and the account row', async () => {
      const harness = await render(PendingTestPage);
      const skeleton = column(harness);
      const head = skeleton.querySelector('[data-slot="sidebar-head-skeleton"]');
      expect(head).not.toBeNull();
      const mark = head!.querySelector('[data-slot="sidebar-mark-skeleton"]');
      expect([...mark!.classList]).toEqual(
        expect.arrayContaining(['size-9', 'rounded-lg', 'bg-muted']),
      );
      expect(mark!.classList).not.toContain('bg-sidebar-primary');
      expect(mark!.classList).not.toContain('rounded-md');
      expect(head!.querySelectorAll('[data-slot="sidebar-text-skeleton"]')).toHaveLength(2);
      expect(skeleton.querySelectorAll('[data-slot="sidebar-row-skeleton"]')).toHaveLength(4);
      expect(skeleton.querySelector('app-account-row')).not.toBeNull();
      const navigation = [...skeleton.querySelectorAll('[role="status"]')].filter(
        (status) => status.textContent === 'Loading navigation.',
      );
      expect(navigation).toHaveLength(1);
      expect(navigation[0].classList).toContain('sr-only');
    });

    it('styles the menu button as hlmBtn variant="ghost" size="icon-lg"', async () => {
      const harness = await render(SidebarTestPage);
      const expected = hlm(buttonVariants({ variant: 'ghost', size: 'icon-lg' }), '-ms-1.5');
      expect(menuButton(harness).className.split(/\s+/).sort()).toEqual(
        expected.split(/\s+/).sort(),
      );
    });

    it('creates no sheet until the menu button is pressed', async () => {
      const harness = await render(SidebarTestPage);
      expect(host(harness).querySelector('app-shell-sheet, hlm-sheet')).toBeNull();
    });
  });

  describe('phone sheet', () => {
    // jsdom lays nothing out, so the document is made taller than the viewport for the CDK block
    // scroll strategy to apply (it checks scrollHeight), and window.scroll, which jsdom does not
    // implement, is stubbed for the strategy's restore on close.
    beforeEach(() => {
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        configurable: true,
        get: () => window.innerHeight * 5,
      });
      vi.spyOn(window, 'scroll').mockImplementation(() => undefined);
      // jsdom has no scrollIntoView either; the link-close path calls it on the link's target.
      Element.prototype.scrollIntoView = () => undefined;
    });
    afterEach(() => {
      // Destroys a sheet left open while the stubs are still in place: its scroll strategy calls
      // window.scroll as it detaches.
      TestBed.resetTestingModule();
      Reflect.deleteProperty(document.documentElement, 'scrollHeight');
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      vi.restoreAllMocks();
    });

    let views: { attached: ViewRef[]; detached: ViewRef[] };

    async function press(harness: RouterTestingHarness): Promise<void> {
      const button = menuButton(harness);
      button.focus();
      button.click();
      await vi.waitFor(() => {
        expect(dialog()).not.toBeNull();
      });
      await settle(harness);
    }

    async function open(routes?: Routes, url = '/'): Promise<RouterTestingHarness> {
      const harness = await render(SidebarTestPage, url, routes);
      views = trackAppViews();
      await press(harness);
      return harness;
    }

    it('opens on the first press, once, however often the button is pressed while it loads', async () => {
      const harness = await render(SidebarTestPage);
      views = trackAppViews();
      const button = menuButton(harness);
      button.click();
      button.click();
      await vi.waitFor(() => {
        expect(dialog()).not.toBeNull();
      });
      await settle(harness);
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(views.attached).toHaveLength(1);
    });

    it('points aria-controls at the open dialog, and sets no ARIA attribute on the sheet hosts', async () => {
      const harness = await open();
      const id = dialog()?.id;
      expect(id).toBeTruthy();
      expect(menuButton(harness).getAttribute('aria-controls')).toBe(id);
      const sheetHost = sheetHostElement(views.attached[0]);
      const sheetHosts = [sheetHost, ...sheetHost.querySelectorAll('hlm-sheet')];
      expect(sheetHosts.map((element) => element.localName)).toEqual([
        'app-shell-sheet',
        'hlm-sheet',
      ]);
      for (const sheetHost of sheetHosts) {
        expect(sheetHost.getAttributeNames().filter((name) => name.startsWith('aria-'))).toEqual(
          [],
        );
      }
    });

    it('opens again after a close, with the same sheet', async () => {
      const harness = await open();
      dialog()?.querySelector<HTMLElement>('[aria-label="Close navigation"]')?.click();
      await settle(harness);
      expect(dialog()).toBeNull();
      expect(menuButton(harness).hasAttribute('aria-controls')).toBe(false);

      menuButton(harness).click();
      await vi.waitFor(() => {
        expect(dialog()).not.toBeNull();
      });
      await settle(harness);
      expect(menuButton(harness).getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Close navigation');
      expect(views.attached).toHaveLength(1);
    });

    it('opens a modal dialog named "Navigation" with the sidebar inside and focus on Close', async () => {
      const harness = await open();
      const sheet = dialog();
      expect(sheet).not.toBeNull();
      expect(sheet?.getAttribute('aria-modal')).toBe('true');
      expect(sheet?.getAttribute('aria-label')).toBe('Navigation');
      expect(sheet?.querySelector('nav[aria-label="Test organization"]')).not.toBeNull();
      expect(sheet?.querySelector('app-account-row')).not.toBeNull();
      expect(menuButton(harness).getAttribute('aria-expanded')).toBe('true');
      // The helm content's own "Close" button is hidden, so "Close navigation" is the only one.
      const buttons = sheet?.querySelectorAll('button') ?? [];
      expect([...buttons].map((button) => button.getAttribute('aria-label'))).toEqual([
        'Close navigation',
      ]);
      expect(document.activeElement).toBe(buttons[0]);
    });

    it('blocks page scrolling while open', async () => {
      await open();
      expect(document.documentElement.classList).toContain('cdk-global-scrollblock');
    });

    // The sheet has no view container in the server-rendered template: its host view is attached to ApplicationRef, and its host element stays out of the document.
    // Only the CDK overlay container, which holds the dialog, is added to the body.
    it('keeps the sheet host out of the document: only the overlay container joins the body', async () => {
      const harness = await render(SidebarTestPage);
      views = trackAppViews();
      const bodyBefore = [...document.body.children];
      await press(harness);
      expect(views.attached).toHaveLength(1);
      expect(sheetHostElement(views.attached[0]).isConnected).toBe(false);
      expect(document.querySelector('app-shell-sheet, hlm-sheet')).toBeNull();
      const added = [...document.body.children].filter((child) => !bodyBefore.includes(child));
      expect(added.map((child) => child.className)).toEqual(['cdk-overlay-container']);
      expect(added[0].contains(dialog())).toBe(true);
    });

    it('destroys the sheet with the shell while open: detached, no scrim, no scroll block', async () => {
      const harness = await open();
      const [sheetView] = views.attached;
      expect(sheetView.destroyed).toBe(false);
      expect(document.documentElement.classList).toContain('cdk-global-scrollblock');

      harness.fixture.destroy();
      await flush();

      expect(sheetView.destroyed).toBe(true);
      expect(views.detached).toContain(sheetView);
      expectNoSheetLeft();
    });

    it('destroys a sheet whose first render throws, so the next press creates only one sheet', async () => {
      const harness = await render(SidebarTestPage);
      let failures = 1;
      views = trackAppViews((view) => {
        if (failures-- > 0) {
          vi.spyOn(view, 'detectChanges').mockImplementationOnce(() => {
            throw new Error('first render failed');
          });
        }
      });
      const shell = harness.fixture.debugElement.query(By.directive(Shell)).componentInstance as {
        openSheet(): Promise<void>;
      };

      await expect(shell.openSheet()).rejects.toThrow('first render failed');
      const [failed] = views.attached;
      expect(failed.destroyed).toBe(true);

      await press(harness);
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(views.attached).toHaveLength(2);
      expect(views.attached.filter((view) => !view.destroyed)).toHaveLength(1);
    });

    const closePaths: [string, () => void][] = [
      [
        'Escape',
        () =>
          document.activeElement?.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          ),
      ],
      [
        'Close',
        () => dialog()?.querySelector<HTMLElement>('[aria-label="Close navigation"]')?.click(),
      ],
      ['the scrim', () => document.querySelector<HTMLElement>('.cdk-overlay-backdrop')?.click()],
      ['a link inside', () => dialog()?.querySelector<HTMLElement>('a.sidebar-link')?.click()],
    ];
    for (const [name, close] of closePaths) {
      it(`closed by ${name}: dialog gone, aria-expanded false, focus on the menu button, scroll unblocked`, async () => {
        const harness = await open();
        expect(dialog()).not.toBeNull();
        expect(document.documentElement.classList).toContain('cdk-global-scrollblock');
        close();
        await settle(harness);
        expect(dialog()).toBeNull();
        expect(menuButton(harness).getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(menuButton(harness));
        expect(document.documentElement.classList).not.toContain('cdk-global-scrollblock');
      });
    }

    it('follows a link only after the sheet has closed, then scrolls to its target', async () => {
      const harness = await open();
      const router = TestBed.inject(Router);
      const target = host(harness).querySelector<HTMLElement>('#row-2');
      if (!target) throw new Error('no target row');
      const scrolled: boolean[] = [];
      // Records whether the dialog was still open when the jump ran (jsdom has no scrollIntoView).
      target.scrollIntoView = () => scrolled.push(dialog() !== null);

      dialog()?.querySelector<HTMLElement>('a.sidebar-link')?.click();
      expect(router.url).toBe('/');
      await settle(harness);

      expect(router.url).toBe('/organizations/test#row-2');
      expect(scrolled).toEqual([false]);
    });

    it('keeps the current query string on a link to the current path, and replaces the fragment', async () => {
      const harness = await open(undefined, '/organizations/test?utm_source=x&ott=abc#top');
      const router = TestBed.inject(Router);
      const target = host(harness).querySelector<HTMLElement>('#row-2');
      if (!target) throw new Error('no target row');
      const scrolled: boolean[] = [];
      target.scrollIntoView = () => scrolled.push(dialog() !== null);

      dialog()?.querySelector<HTMLElement>('a.sidebar-link')?.click();
      expect(router.url).toBe('/organizations/test?utm_source=x&ott=abc#top');
      await settle(harness);

      expect(router.url).toBe('/organizations/test?utm_source=x&ott=abc#row-2');
      expect(scrolled).toEqual([false]);
    });

    it('navigates through the router to the link URL, with its own query string, for another path on the site', async () => {
      const loadPage = vi.fn<(url: string) => void>();
      TestBed.configureTestingModule({ providers: [{ provide: LOAD_PAGE, useValue: loadPage }] });
      const harness = await open(undefined, '/organizations/test?utm_source=x');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      dialog()?.querySelector<HTMLElement>('a.other-path')?.click();
      await settle(harness);

      expect(dialog()).toBeNull();
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/elsewhere?x=1#top');
      expect(TestBed.inject(Router).url).toBe('/elsewhere?x=1#top');
      expect(loadPage).not.toHaveBeenCalled();
    });

    it('loads a link to another origin as a full page, with no router navigation', async () => {
      const loadPage = vi.fn<(url: string) => void>();
      TestBed.configureTestingModule({ providers: [{ provide: LOAD_PAGE, useValue: loadPage }] });
      const harness = await open(undefined, '/organizations/test?utm_source=x');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      dialog()?.querySelector<HTMLElement>('a.other-site')?.click();
      await settle(harness);

      expect(dialog()).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
      expect(loadPage).toHaveBeenCalledExactlyOnceWith('https://example.com/a?b=1#c');
      expect(TestBed.inject(Router).url).toBe('/organizations/test?utm_source=x');
    });

    /** Macrotasks only: whenStable would also wait for a navigation held by a guard. */
    async function flush(): Promise<void> {
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    function expectNoSheetLeft(): void {
      expect(dialog()).toBeNull();
      expect(document.querySelector('.cdk-overlay-pane')).toBeNull();
      expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();
      expect(document.documentElement.classList).not.toContain('cdk-global-scrollblock');
    }

    describe('a press waiting on the sheet chunk', () => {
      function holdSheetImport(): { release: () => void; loads: () => number } {
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        let loads = 0;
        const load = async (): Promise<typeof import('./shell-sheet')> => {
          loads++;
          await held;
          return import('./shell-sheet');
        };
        TestBed.configureTestingModule({
          providers: [{ provide: LOAD_SHELL_SHEET, useValue: load }],
        });
        return { release, loads: () => loads };
      }

      it('is dropped when the shell is destroyed before the chunk loads', async () => {
        const hold = holdSheetImport();
        const harness = await render(SidebarTestPage);
        views = trackAppViews();
        menuButton(harness).click();
        expect(hold.loads()).toBe(1);
        harness.fixture.destroy();
        hold.release();
        await flush();
        expectNoSheetLeft();
        expect(document.querySelector('app-shell-sheet')).toBeNull();
        expect(views.attached).toEqual([]);
      });

      it('is dropped by Escape, and the next press opens the sheet', async () => {
        const hold = holdSheetImport();
        const harness = await render(SidebarTestPage);
        const button = menuButton(harness);
        button.focus();
        button.click();
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        hold.release();
        await flush();
        await settle(harness);
        expectNoSheetLeft();
        expect(button.getAttribute('aria-expanded')).toBe('false');

        button.click();
        await vi.waitFor(() => {
          expect(dialog()).not.toBeNull();
        });
        expect(hold.loads()).toBe(1);
      });

      it('is dropped by the start of a navigation that keeps the shell', async () => {
        const hold = holdSheetImport();
        const harness = await render(SidebarTestPage, '/a');
        const button = menuButton(harness);
        button.click();
        await harness.navigateByUrl('/b');
        expect(menuButton(harness)).toBe(button);
        hold.release();
        await flush();
        await settle(harness);
        expectNoSheetLeft();
      });
    });

    describe('a sheet chunk that fails to load', () => {
      it('ends the press quietly, with no sheet, and the next press loads the chunk again and opens it', async () => {
        let loads = 0;
        const load = async (): Promise<typeof import('./shell-sheet')> => {
          loads++;
          if (loads === 1) throw new TypeError('Importing a module script failed.');
          return import('./shell-sheet');
        };
        TestBed.configureTestingModule({
          providers: [{ provide: LOAD_SHELL_SHEET, useValue: load }],
        });
        const harness = await render(SidebarTestPage);
        const handleError = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError');
        views = trackAppViews();
        const shell = harness.fixture.debugElement.query(By.directive(Shell)).componentInstance as {
          openSheet(): Promise<void>;
        };
        const openSheet = vi.spyOn(shell, 'openSheet');
        const button = menuButton(harness);

        button.click();
        const [firstPress] = openSheet.mock.results;
        await expect(firstPress.value).resolves.toBeUndefined();
        await flush();
        await settle(harness);
        expect(handleError).not.toHaveBeenCalled();
        expect(views.attached).toEqual([]);
        expectNoSheetLeft();
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(loads).toBe(1);

        await press(harness);
        expect(loads).toBe(2);
        expect(views.attached).toHaveLength(1);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(handleError).not.toHaveBeenCalled();
      });

      it('still rejects for a TypeError that is not a chunk failure, and the next press loads again', async () => {
        let loads = 0;
        const load = async (): Promise<typeof import('./shell-sheet')> => {
          loads++;
          if (loads === 1) throw new TypeError('x is not a function');
          return import('./shell-sheet');
        };
        TestBed.configureTestingModule({
          providers: [{ provide: LOAD_SHELL_SHEET, useValue: load }],
        });
        const harness = await render(SidebarTestPage);
        views = trackAppViews();
        const shell = harness.fixture.debugElement.query(By.directive(Shell)).componentInstance as {
          openSheet(): Promise<void>;
        };

        await expect(shell.openSheet()).rejects.toThrow('x is not a function');
        expect(views.attached).toEqual([]);

        await press(harness);
        expect(loads).toBe(2);
        expect(views.attached).toHaveLength(1);
      });

      describe('the alert under the slim bar', () => {
        const chunkFailure = () => new TypeError('Importing a module script failed.');

        /** A loader that holds each load until the test settles it. */
        function controlledLoader(): {
          loads: () => number;
          succeed: () => void;
          fail: (error?: Error) => void;
        } {
          let loads = 0;
          let settle: { succeed(): void; fail(error: Error): void } | null = null;
          const load = (): Promise<typeof import('./shell-sheet')> => {
            loads++;
            return new Promise((resolve, reject) => {
              settle = { succeed: () => resolve(import('./shell-sheet')), fail: reject };
            });
          };
          TestBed.configureTestingModule({
            providers: [{ provide: LOAD_SHELL_SHEET, useValue: load }],
          });
          const current = () => {
            if (!settle) throw new Error('no load is waiting');
            return settle;
          };
          return {
            loads: () => loads,
            succeed: () => current().succeed(),
            fail: (error = chunkFailure()) => current().fail(error),
          };
        }

        const alertOf = (harness: RouterTestingHarness): HTMLElement | null =>
          host(harness).querySelector<HTMLElement>('app-nav-load-alert [role="alert"]');

        function alertButton(harness: RouterTestingHarness, name: string): HTMLButtonElement {
          const button = [...(alertOf(harness)?.querySelectorAll('button') ?? [])].find(
            (candidate) => candidate.textContent.includes(name),
          );
          if (!button) throw new Error(`no ${name} button in the alert`);
          return button;
        }

        const buttonNames = (harness: RouterTestingHarness): string[] =>
          [...(alertOf(harness)?.querySelectorAll('button') ?? [])].map((button) =>
            button.textContent.trim(),
          );

        const descriptionOf = (harness: RouterTestingHarness): string =>
          alertOf(harness)?.querySelector('[data-slot="alert-description"] p')?.textContent ?? '';

        async function failFirstPress(
          error?: Error,
        ): Promise<{ harness: RouterTestingHarness; loader: ReturnType<typeof controlledLoader> }> {
          const loader = controlledLoader();
          const harness = await render(SidebarTestPage);
          views = trackAppViews();
          menuButton(harness).focus();
          menuButton(harness).click();
          loader.fail(error);
          await flush();
          await settle(harness);
          return { harness, loader };
        }

        function setBrowserOnline(online: boolean): void {
          vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
          window.dispatchEvent(new Event(online ? 'online' : 'offline'));
          TestBed.tick();
        }

        it('shows the title, the online text, Try again, and Reload, takes focus, and leaves the sheet shut', async () => {
          const { harness } = await failFirstPress();
          const handleError = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError');
          const alert = alertOf(harness);
          expect(alert).not.toBeNull();
          expect(alert?.querySelector('[data-slot="alert-title"]')?.textContent).toBe(
            "Navigation couldn't load.",
          );
          expect(descriptionOf(harness)).toBe(
            "Try again. If it still doesn't open, reload the page.",
          );
          expect(buttonNames(harness)).toEqual(['Try again', 'Reload']);
          expect(document.activeElement).toBe(alert);
          expect(menuButton(harness).getAttribute('aria-expanded')).toBe('false');
          expect(views.attached).toEqual([]);
          expectNoSheetLeft();
          expect(handleError).not.toHaveBeenCalled();
        });

        it('shows the alert only below lg, after the offline note and before main', async () => {
          const { harness } = await failFirstPress();
          const alertHost = host(harness).querySelector('app-nav-load-alert');
          expect(alertHost?.classList).toContain('lg:hidden');
          expect(alertHost?.previousElementSibling?.localName).toBe('app-offline-note');
          expect(alertHost?.nextElementSibling?.localName).toBe('main');
        });

        it('shows the alert for any failure, and the press still rejects', async () => {
          const loader = controlledLoader();
          const harness = await render(SidebarTestPage);
          const shell = harness.fixture.debugElement.query(By.directive(Shell))
            .componentInstance as { openSheet(): Promise<void> };

          const press = shell.openSheet();
          loader.fail(new TypeError('x is not a function'));
          await expect(press).rejects.toThrow('x is not a function');
          await settle(harness);

          expect(alertOf(harness)).not.toBeNull();
          expect(document.activeElement).toBe(alertOf(harness));
        });

        it('says the user is offline, with no Reload, and follows the connection while it shows', async () => {
          const { harness } = await failFirstPress();
          expect(buttonNames(harness)).toEqual(['Try again', 'Reload']);

          setBrowserOnline(false);
          await settle(harness);
          expect(descriptionOf(harness)).toBe(
            "You're offline. Navigation needs a connection the first time it opens. Try again when you're connected.",
          );
          expect(buttonNames(harness)).toEqual(['Try again']);
          expect(alertButton(harness, 'Try again').getAttribute('aria-disabled')).toBeNull();

          setBrowserOnline(true);
          await settle(harness);
          expect(descriptionOf(harness)).toBe(
            "Try again. If it still doesn't open, reload the page.",
          );
          expect(buttonNames(harness)).toEqual(['Try again', 'Reload']);
        });

        it('says Omni League cannot be reached when the site answered and the socket is down', async () => {
          const loader = controlledLoader();
          const harness = await render(SidebarTestPage);
          const client = TestBed.inject(CONVEX_CLIENT) as FakeConvexClient;
          menuButton(harness).click();
          loader.fail();
          await flush();

          vi.useFakeTimers();
          try {
            client.setConnected(false);
            TestBed.inject(ConvexConnection).markSiteReached();
            await vi.advanceTimersByTimeAsync(OFFLINE_SIGNAL_DELAY_MS + 1_000);
          } finally {
            vi.useRealTimers();
          }
          await settle(harness);

          expect(descriptionOf(harness)).toBe(
            "Can't reach Omni League right now. Navigation needs a connection the first time it opens. Try again when you're connected.",
          );
          expect(buttonNames(harness)).toEqual(['Try again']);
        });

        it('opens the sheet when Try again loads it, once however often the buttons are pressed meanwhile, and returns focus to the menu button on close', async () => {
          const { harness, loader } = await failFirstPress();
          const tryAgain = alertButton(harness, 'Try again');

          tryAgain.click();
          await settle(harness);
          expect(loader.loads()).toBe(2);
          expect(tryAgain.textContent.trim()).toBe('Loading…');
          expect(tryAgain.getAttribute('aria-disabled')).toBe('true');
          expect(tryAgain.querySelector('hlm-spinner')?.getAttribute('data-icon')).toBe(
            'inline-start',
          );
          tryAgain.click();
          menuButton(harness).click();
          await settle(harness);
          expect(loader.loads()).toBe(2);

          loader.succeed();
          await vi.waitFor(() => {
            expect(dialog()).not.toBeNull();
          });
          await settle(harness);
          expect(loader.loads()).toBe(2);
          expect(alertOf(harness)).toBeNull();
          expect(views.attached).toHaveLength(1);
          expect(document.activeElement?.getAttribute('aria-label')).toBe('Close navigation');

          dialog()?.querySelector<HTMLElement>('[aria-label="Close navigation"]')?.click();
          await settle(harness);
          expect(document.activeElement).toBe(menuButton(harness));
        });

        it('keeps the alert with Try again ready and focus on the alert when the load fails again', async () => {
          const { harness, loader } = await failFirstPress();
          const tryAgain = alertButton(harness, 'Try again');
          tryAgain.focus();
          tryAgain.click();
          await settle(harness);
          expect(tryAgain.getAttribute('aria-disabled')).toBe('true');

          loader.fail();
          await flush();
          await settle(harness);

          expect(loader.loads()).toBe(2);
          expect(alertOf(harness)).not.toBeNull();
          expect(alertButton(harness, 'Try again').textContent.trim()).toBe('Try again');
          expect(alertButton(harness, 'Try again').getAttribute('aria-disabled')).toBeNull();
          expect(document.activeElement).toBe(alertOf(harness));
        });

        it('shows Loading… on Try again when the menu button is pressed, then opens the sheet and removes the alert', async () => {
          const { harness, loader } = await failFirstPress();

          menuButton(harness).click();
          await settle(harness);
          const [tryAgain] = alertOf(harness)?.querySelectorAll('button') ?? [];
          expect(tryAgain.textContent.trim()).toBe('Loading…');
          expect(tryAgain.getAttribute('aria-disabled')).toBe('true');

          loader.succeed();
          await vi.waitFor(() => {
            expect(dialog()).not.toBeNull();
          });
          await settle(harness);
          expect(alertOf(harness)).toBeNull();
        });

        it('removes the alert when a navigation starts', async () => {
          const { harness } = await failFirstPress();
          await harness.navigateByUrl('/elsewhere');
          await settle(harness);
          expect(alertOf(harness)).toBeNull();
        });

        it('removes the alert, with no sheet, and focus on the menu button when Escape dropped Try again and the load then succeeds', async () => {
          const { harness, loader } = await failFirstPress();
          const tryAgain = alertButton(harness, 'Try again');
          tryAgain.focus();
          tryAgain.click();
          tryAgain.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          loader.succeed();
          await flush();
          await settle(harness);

          expect(alertOf(harness)).toBeNull();
          expectNoSheetLeft();
          expect(views.attached).toHaveLength(1);
          expect(document.activeElement).toBe(menuButton(harness));
        });

        it('keeps the alert with Try again ready and leaves focus alone when Escape dropped Try again and the load then fails', async () => {
          const { harness, loader } = await failFirstPress();
          const tryAgain = alertButton(harness, 'Try again');
          tryAgain.focus();
          tryAgain.click();
          tryAgain.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await settle(harness);
          expect(alertButton(harness, 'Try again').textContent.trim()).toBe('Try again');

          loader.fail();
          await flush();
          await settle(harness);

          expect(alertOf(harness)).not.toBeNull();
          expect(alertButton(harness, 'Try again').getAttribute('aria-disabled')).toBeNull();
          expect(document.activeElement).toBe(tryAgain);
        });

        it('reloads the page once when Reload is pressed', async () => {
          const reload = vi.fn<() => void>();
          TestBed.configureTestingModule({
            providers: [{ provide: RELOAD_PAGE, useValue: reload }],
          });
          const { harness } = await failFirstPress();
          alertButton(harness, 'Reload').click();
          expect(reload).toHaveBeenCalledTimes(1);
        });

        for (const [name, drop] of [
          [
            'Escape',
            (harness: RouterTestingHarness) =>
              menuButton(harness).dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
              ),
          ],
          ['a navigation starting', (harness: RouterTestingHarness) => harness.navigateByUrl('/b')],
          [
            'the shell being destroyed',
            (harness: RouterTestingHarness) => harness.fixture.destroy(),
          ],
        ] as const) {
          it(`shows nothing when ${name} dropped the press and the load then fails`, async () => {
            const loader = controlledLoader();
            const harness = await render(SidebarTestPage, '/a');
            menuButton(harness).click();
            await drop(harness);
            loader.fail();
            await flush();
            await settle(harness);
            expect(host(harness).querySelector('app-nav-load-alert')).toBeNull();
          });
        }
      });
    });

    describe('with the sheet chunk loaded', () => {
      const pageRoutes: Routes = [
        { path: 'plain', component: PlainTestPage },
        { path: '**', component: SidebarTestPage },
      ];

      async function loadedSheet(routes: Routes): Promise<RouterTestingHarness> {
        const harness = await open(routes);
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        await settle(harness);
        expect(dialog()).toBeNull();
        return harness;
      }

      it('does not open while a navigation is under way', async () => {
        let pass!: (value: boolean) => void;
        const guard = new Promise<boolean>((resolve) => {
          pass = resolve;
        });
        const harness = await loadedSheet([
          { path: 'held', canActivate: [() => guard], component: PlainTestPage },
          ...pageRoutes,
        ]);
        const router = TestBed.inject(Router);
        const navigation = router.navigateByUrl('/held');
        expect(router.currentNavigation()).not.toBeNull();
        menuButton(harness).click();
        await flush();
        expect(dialog()).toBeNull();

        pass(true);
        await navigation;
        await settle(harness);
        expect(router.url).toBe('/held');
        expectNoSheetLeft();
      });

      // The chunk is already in the module cache here, so the sheet is created and opened within
      // the same navigation that replaces the page.
      it('leaves nothing on the next page when a navigation follows the first press in the same turn', async () => {
        const harness = await render(SidebarTestPage, '/', pageRoutes);
        views = trackAppViews();
        const router = TestBed.inject(Router);
        menuButton(harness).click();
        const navigation = router.navigateByUrl('/plain');
        await navigation;
        await settle(harness);
        expect(router.url).toBe('/plain');
        expectNoSheetLeft();
        expect(views.attached.every((view) => view.destroyed)).toBe(true);
      });
    });

    it('loads the link as a full page when the router cannot navigate to it', async () => {
      const loadPage = vi.fn<(url: string) => void>();
      TestBed.configureTestingModule({ providers: [{ provide: LOAD_PAGE, useValue: loadPage }] });
      const harness = await open([{ path: '', component: SidebarTestPage }]);

      dialog()?.querySelector<HTMLElement>('a.sidebar-link')?.click();
      await settle(harness);

      expect(dialog()).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/');
      expect(loadPage).toHaveBeenCalledExactlyOnceWith(
        new URL('/organizations/test#row-2', document.baseURI).href,
      );
    });
  });
});
