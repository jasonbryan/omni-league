import { Component } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { expectBareCards, MESSAGE_CARD_LAYOUT } from '../../ui/testing/card';
import { expectBar } from '../../shell/testing/bar-title';
import { allRadiusClasses } from '../../ui/testing/radius-classes';
import { expectSkeletonBoxes } from '../../ui/testing/skeleton-boxes';
import { AdminArea } from './admin-area';
import {
  adminRoutes,
  COASTAL,
  forbiddenError,
  GET_ADMIN_CONTEXT,
  LIST_FOR_ADMIN,
  ME,
  openAdmin,
  text,
} from './testing/admin-harness';
import {
  expectHomeSidebarInColumn,
  expectNotSavedView,
  setBrowserOnline,
} from './testing/offline-view';

@Component({ template: '<p id="child">child</p>' })
class Child {}

const ROUTES = adminRoutes(AdminArea, [
  { path: '', component: Child },
  { path: 'locations', component: Child },
]);
const OVERVIEW = `/app/organizations/${COASTAL.slug}`;
const LIST_MINE = 'organizations:listMine';
const LIST_MY_TEAMS = 'teams:listMine';
// The account row and the slim bar's initials each ask for it.
const ACCOUNT = [ME, ME];

describe('AdminArea', () => {
  describe('loading (state 4)', () => {
    it('asks nothing until Convex has accepted the token, and shows the polite status', async () => {
      const { convex, page } = await openAdmin(ROUTES, OVERVIEW);
      TestBed.tick();
      expect(convex.subscriptions).toEqual([]);
      expect(text(page.querySelector('main [role="status"]'))).toBe('Loading the admin area.');
      expect(page.querySelector('#child')).toBeNull();
    });

    it('names the section in the slim bar from its route title, as the tab title does', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      expectBar(page, 'Overview');
    });

    it('names another section in the slim bar from its route title', async () => {
      const { page } = await openAdmin(ROUTES, `${OVERVIEW}/locations`);
      expectBar(page, 'Locations');
    });

    it('asks organizations.getAdminContext with the slug, and nothing else but the account row’s users.me, once the token is accepted', async () => {
      const { convex, acceptToken } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      expect(convex.activeSubscriptions.map((s) => [s.name, s.args])).toEqual([
        [GET_ADMIN_CONTEXT, { slug: COASTAL.slug }],
        [ME, {}],
        [ME, {}],
      ]);
    });

    it('draws one sidebar skeleton, in the shell’s column, and none inside the loading view', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      expect(page.querySelector('app-admin-loading')).not.toBeNull();
      expect(page.querySelector('app-admin-loading [class*="bg-sidebar"]')).toBeNull();
      expect(page.querySelectorAll('main [class*="bg-sidebar"]')).toHaveLength(0);
      const statuses = [...page.querySelectorAll('[role="status"].sr-only')].map((status) =>
        text(status),
      );
      expect(statuses.filter((status) => status === 'Loading the admin area.')).toHaveLength(1);
      expect(statuses.filter((status) => status === 'Loading navigation.')).toHaveLength(1);
    });

    it('draws the sidebar and panel placeholders, with the menu button and no navigation until the sidebar is known', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      expect(page.querySelector('button[aria-label="Open navigation"]')).not.toBeNull();
      expect(page.querySelector('nav')).toBeNull();
      expect(text(page.querySelector('aside [role="status"], [role="status"]'))).toBeTruthy();
      expect(
        page.querySelectorAll('[aria-hidden="true"].motion-safe\\:animate-pulse').length,
      ).toBeGreaterThan(5);
    });

    it('draws every placeholder in the panel through the skeleton, each with its own radius', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      expectSkeletonBoxes(page.querySelector('main')!, { 'rounded-lg': 3, 'rounded-md': 13 });
    });

    it('draws the two panel placeholders as bare helm cards, as the panels they stand for', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      expectBareCards(page.querySelector('app-admin-loading')!, [
        'overflow-hidden lg:col-span-2',
        'overflow-hidden',
      ]);
    });

    it('draws each row mark in the panel placeholder rounded-lg', async () => {
      const { page } = await openAdmin(ROUTES, OVERVIEW);
      const marks = page.querySelectorAll('main .divide-y [aria-hidden="true"].size-9');
      expect(allRadiusClasses(marks)).toEqual([['rounded-lg'], ['rounded-lg'], ['rounded-lg']]);
    });
  });

  describe('offline', () => {
    afterEach(() => vi.restoreAllMocks());

    it('shows the signed-in not-saved view with Try again to the admin area, in place of the loading view, once online turns false before the context answers', async () => {
      const { page, flush, acceptToken } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      setBrowserOnline(false);
      await flush();
      expectNotSavedView(page, OVERVIEW);
      expect(page.querySelector('app-admin-loading')).toBeNull();
      expect(page.querySelector('#child')).toBeNull();
    });

    it('shows the view for a kept session that Convex has not accepted', async () => {
      const { page, flush } = await openAdmin(ROUTES, `${OVERVIEW}/locations`);
      setBrowserOnline(false);
      await flush();
      expectNotSavedView(page, OVERVIEW);
    });

    it('keeps the loading view and the sidebar skeleton while online is still true', async () => {
      const { page, acceptToken } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      expect(page.querySelector('app-admin-loading')).not.toBeNull();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('[data-slot="sidebar-head-skeleton"]')).not.toBeNull();
    });

    it('sets the tab title and the slim bar to "Not saved on this device"', async () => {
      const { page, flush } = await openAdmin(ROUTES, OVERVIEW);
      setBrowserOnline(false);
      await flush();
      expectBar(page, 'Not saved on this device');
    });

    it('shows the Home sidebar in the column, with no skeleton and nothing current', async () => {
      const { page, flush } = await openAdmin(ROUTES, OVERVIEW);
      setBrowserOnline(false);
      await flush();
      expectHomeSidebarInColumn(page);
    });

    it('is replaced by the area when the connection returns, with its own sidebar and title', async () => {
      const { page, flush, acceptToken, subscription } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      setBrowserOnline(false);
      await flush();
      setBrowserOnline(true);
      subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await flush();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('main #child')).not.toBeNull();
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
    });

    it('moves focus to main when the view held focus and the area replaces it', async () => {
      const { page, flush, acceptToken, subscription } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      setBrowserOnline(false);
      await flush();
      page.querySelector<HTMLElement>('main h1')!.focus();
      setBrowserOnline(true);
      subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await flush();
      expect(document.activeElement).toBe(page.querySelector('main'));
    });

    it('keeps the area and its sidebar when it loaded online and the device then goes offline', async () => {
      const { page, flush, acceptToken, subscription } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await flush();
      setBrowserOnline(false);
      await flush();
      expect(page.querySelector('main #child')).not.toBeNull();
      expect(page.querySelector('app-not-saved-view')).toBeNull();
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Coastal Bend Rec Club admin',
      );
    });

    it('keeps the no-access view when the context was refused and the device then goes offline', async () => {
      const { page, flush, acceptToken, subscription } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      subscription(GET_ADMIN_CONTEXT)!.fail(forbiddenError());
      await flush();
      setBrowserOnline(false);
      await flush();
      expect(text(page.querySelector('h1'))).toBe('You can’t manage this organization');
    });
  });

  describe('an org admin (states 1 and 3)', () => {
    async function ready(url = OVERVIEW) {
      const opened = await openAdmin(ROUTES, url);
      opened.acceptToken();
      opened.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
      await opened.flush();
      return opened;
    }

    it('shows the child route in the shell, with the menu button and the admin sidebar', async () => {
      const { page } = await ready();
      expect(page.querySelector('main #child')).not.toBeNull();
      expect(page.querySelector('main [role="status"]')).toBeNull();
      expect(page.querySelector('button[aria-label="Open navigation"]')).not.toBeNull();
      const nav = page.querySelector('nav')!;
      expect(nav.getAttribute('aria-label')).toBe('Coastal Bend Rec Club admin');
    });

    it('requests nothing besides getAdminContext, the account row’s users.me, and the sidebar’s four counts (the child asks for its own data)', async () => {
      const { convex } = await ready();
      expect(convex.activeSubscriptions.map((s) => s.name)).toEqual([
        GET_ADMIN_CONTEXT,
        ...ACCOUNT,
        'leagues:publishedCount',
        'leagues:draftCount',
        LIST_FOR_ADMIN,
        'memberships:staffCount',
      ]);
    });

    it('keeps the section route title in the slim bar when the child sets none, and has no top bar from 1024px', async () => {
      const { page } = await ready();
      expectBar(page, 'Overview');
      expect(page.querySelector('header')?.classList).toContain('lg:hidden');
    });

    it('serves the locations path through the same shell', async () => {
      const { page } = await ready(`${OVERVIEW}/locations`);
      expect(page.querySelector('main #child')).not.toBeNull();
      expect(page.querySelector('nav [aria-current="page"]')?.getAttribute('href')).toBe(
        `${OVERVIEW}/locations`,
      );
    });
  });

  describe('no access (state 5)', () => {
    async function forbidden(url = OVERVIEW) {
      const opened = await openAdmin(ROUTES, url);
      opened.acceptToken();
      opened.subscription(GET_ADMIN_CONTEXT)!.fail(forbiddenError());
      await opened.flush();
      return opened;
    }

    it('shows the heading, the sentence, and the link to /app, with the home sidebar and no child', async () => {
      const { page, convex } = await forbidden();
      expect(text(page.querySelector('h1'))).toBe('You can’t manage this organization');
      expect(text(page.querySelector('main p'))).toBe(
        'Only its org admins can open the admin area. If you should have access, ask one of them to invite you as an org admin.',
      );
      const link = page.querySelector<HTMLAnchorElement>('main a');
      expect(link?.getAttribute('href')).toBe('/app');
      expect(text(link)).toBe('Go to your organizations');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe('Your account');
      expect(page.querySelector('#child')).toBeNull();
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(convex.activeSubscriptions.map((s) => s.name)).toEqual([
        GET_ADMIN_CONTEXT,
        ...ACCOUNT,
        LIST_MINE,
        LIST_MY_TEAMS,
      ]);
    });

    it('draws the message in a bare helm card', async () => {
      const { page } = await forbidden();
      expectBareCards(page.querySelector('app-admin-no-access')!, [MESSAGE_CARD_LAYOUT]);
    });

    it('serves the same view for the locations path', async () => {
      const { page } = await forbidden(`${OVERVIEW}/locations`);
      expect(text(page.querySelector('h1'))).toBe('You can’t manage this organization');
    });

    it('sets the page title, and the slim bar reads its first part', async () => {
      const { page } = await forbidden();
      expect(TestBed.inject(Title).getTitle()).toBe(
        'You can’t manage this organization | Omni League',
      );
      expectBar(page, 'You can’t manage this organization');
    });
  });

  describe('unknown slug (state 6)', () => {
    it('shows the not-found view, with the home sidebar and no other query besides the account row’s and the sidebar’s', async () => {
      const { page, convex, acceptToken, subscription, flush } = await openAdmin(
        ROUTES,
        '/app/organizations/does-not-exist/locations',
      );
      acceptToken();
      expect(subscription(GET_ADMIN_CONTEXT)!.args).toEqual({ slug: 'does-not-exist' });
      subscription(GET_ADMIN_CONTEXT)!.emit(null);
      await flush();
      expect(text(page.querySelector('h1'))).toBe('Page not found');
      expectBar(page, 'Page not found');
      expect(text(page.querySelector('main a'))).toBe('Go to the home page');
      expect(page.querySelector('nav')?.getAttribute('aria-label')).toBe('Your account');
      expect(page.querySelector('#child')).toBeNull();
      expect(convex.activeSubscriptions.map((s) => s.name)).toEqual([
        GET_ADMIN_CONTEXT,
        ...ACCOUNT,
        LIST_MINE,
        LIST_MY_TEAMS,
      ]);
    });
  });

  describe('any other failure of the context query', () => {
    it('shows the temporarily-unavailable view, never the error message', async () => {
      const { page, acceptToken, subscription, flush } = await openAdmin(ROUTES, OVERVIEW);
      acceptToken();
      subscription(GET_ADMIN_CONTEXT)!.fail(new Error('Server Error: secret detail'));
      await flush();
      expect(text(page.querySelector('h1'))).toBe('This page is temporarily unavailable');
      expectBar(page, 'Temporarily unavailable');
      expect(page.textContent).not.toContain('secret detail');
      expect(page.querySelector('#child')).toBeNull();
    });
  });

  describe('a view that stays on screen through a navigation to another section', () => {
    async function viewShown(answer: (opened: Awaited<ReturnType<typeof openAdmin>>) => void) {
      const opened = await openAdmin(ROUTES, `${OVERVIEW}/locations`);
      opened.acceptToken();
      answer(opened);
      await opened.flush();
      await TestBed.inject(Router).navigateByUrl(OVERVIEW);
      await opened.flush();
      return opened;
    }

    it('keeps the no-access text in the bar and the tab', async () => {
      const { page } = await viewShown((o) =>
        o.subscription(GET_ADMIN_CONTEXT)!.fail(forbiddenError()),
      );
      expect(text(page.querySelector('h1'))).toBe('You can’t manage this organization');
      expectBar(page, 'You can’t manage this organization');
    });

    it('keeps the not-found text in the bar and the tab', async () => {
      const { page } = await viewShown((o) => o.subscription(GET_ADMIN_CONTEXT)!.emit(null));
      expect(text(page.querySelector('h1'))).toBe('Page not found');
      expectBar(page, 'Page not found');
    });

    it('keeps the server-error text in the bar and the tab', async () => {
      const { page } = await viewShown((o) =>
        o.subscription(GET_ADMIN_CONTEXT)!.fail(new Error('Server Error: secret detail')),
      );
      expect(text(page.querySelector('h1'))).toBe('This page is temporarily unavailable');
      expectBar(page, 'Temporarily unavailable');
    });
  });
});
