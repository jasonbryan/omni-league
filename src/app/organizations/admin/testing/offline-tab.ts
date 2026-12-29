import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import { barText, expectBar } from '../../../shell/testing/bar-title';
import { COASTAL, GET_ADMIN_CONTEXT, openAdmin, text } from './admin-harness';

export const NOT_SAVED_HEADING = "This page isn't saved on this device";
export const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";
export const NOT_SAVED_TITLE = 'Not saved on this device | Omni League';

export type OpenedAdmin = Awaited<ReturnType<typeof openAdmin>>;

export function setBrowserOnline(online: boolean): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  TestBed.tick();
}

export async function openReady(routes: Routes, url: string): Promise<OpenedAdmin> {
  const opened = await openAdmin(routes, url);
  opened.acceptToken();
  opened.subscription(GET_ADMIN_CONTEXT)!.emit(COASTAL);
  await opened.flush();
  return opened;
}

export function expectNotSavedTab(
  page: HTMLElement,
  expected: { readonly retryHref: string; readonly current: string },
): void {
  const main = page.querySelector('main')!;
  expect(main.querySelectorAll('h1')).toHaveLength(1);
  expect(text(main.querySelector('h1'))).toBe(NOT_SAVED_HEADING);
  expect(text(main.querySelector('p'))).toBe(SIGNED_IN_BODY);
  expect(main.querySelector('ng-icon[name="lucideWifiOff"]')).not.toBeNull();
  const retry = main.querySelector('a[data-slot="button"]');
  expect(text(retry)).toBe('Try again');
  expect(retry?.getAttribute('href')).toBe(expected.retryHref);
  expect(main.querySelector('[role="status"], [role="alert"], [data-slot*="skeleton"]')).toBeNull();
  const current = page.querySelectorAll('app-admin-sidebar [aria-current]');
  expect(current).toHaveLength(1);
  expect(text(current[0])).toContain(expected.current);
  expect(document.title).toBe(NOT_SAVED_TITLE);
  expectBar(page, 'Not saved on this device');
}

export function expectNoNotSavedView(page: HTMLElement): void {
  expect(page.querySelector('main')!.textContent).not.toContain(NOT_SAVED_HEADING);
}

export const loadingStatus = (status: string) => (main: Element) =>
  main.querySelector('[role="status"]') !== null && text(main)?.includes(status) === true;

export interface OfflineTab {
  readonly routes: Routes;
  readonly url: string;
  readonly current: string;
  readonly title: string;
  readonly bar: string;
  readonly retryHref: string;
  readonly loading: (main: Element) => boolean;
  readonly answers: Readonly<Record<string, unknown>>;
  /** Where focus ends when the tab replaces the view, when that is not main. */
  readonly focusedOnReturn?: () => Element | null;
}

function answer(opened: OpenedAdmin, name: string, value: unknown): void {
  for (const subscription of opened.convex.activeSubscriptions) {
    if (subscription.name === name) subscription.emit(value);
  }
}

async function answerQueries(
  opened: OpenedAdmin,
  tab: OfflineTab,
  names: readonly string[],
): Promise<void> {
  for (const name of names) answer(opened, name, tab.answers[name]);
  await opened.flush();
}

const queryNames = (tab: OfflineTab) => Object.keys(tab.answers);
const mainOf = (opened: OpenedAdmin) => opened.page.querySelector('main')!;

export function describeOfflineTab(name: string, tab: OfflineTab): void {
  describe(name, () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => {
      vi.restoreAllMocks();
      localStorage.clear();
    });

    const unansweredCases: [label: string, only: string | undefined][] = [
      ['every query', undefined],
      ...queryNames(tab).map((query): [string, string] => [`only ${query}`, query]),
    ];
    it.each(unansweredCases)(
      'shows the not-saved view in the tab while online is false and %s is unanswered',
      async (_label, only) => {
        const opened = await openReady(tab.routes, tab.url);
        await answerQueries(
          opened,
          tab,
          only === undefined ? [] : queryNames(tab).filter((query) => query !== only),
        );
        setBrowserOnline(false);
        await opened.flush();
        expectNotSavedTab(opened.page, tab);
      },
    );

    it('shows the skeleton while online is true, then the view once online turns false', async () => {
      const opened = await openReady(tab.routes, tab.url);
      expect(tab.loading(mainOf(opened))).toBe(true);
      expectNoNotSavedView(opened.page);

      setBrowserOnline(false);
      await opened.flush();
      expectNotSavedTab(opened.page, tab);
    });

    it('keeps the tab while online is false and every answer is in', async () => {
      const opened = await openReady(tab.routes, tab.url);
      await answerQueries(opened, tab, queryNames(tab));
      setBrowserOnline(false);
      await opened.flush();
      expectNoNotSavedView(opened.page);
      expect(tab.loading(mainOf(opened))).toBe(false);
      expect(document.title).toBe(tab.title);
    });

    it('keeps the tab that loaded online when the device goes offline', async () => {
      const opened = await openReady(tab.routes, tab.url);
      await answerQueries(opened, tab, queryNames(tab));
      const heading = text(mainOf(opened).querySelector('h1'));
      setBrowserOnline(false);
      await opened.flush();
      expect(text(mainOf(opened).querySelector('h1'))).toBe(heading);
      expectNoNotSavedView(opened.page);
    });

    it('keeps the view title and the slim bar over the route title when the tab opens offline', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      const opened = await openReady(tab.routes, tab.url);
      await opened.flush();
      TestBed.tick();
      await opened.flush();
      expectNotSavedTab(opened.page, tab);
    });

    it('replaces the view with the tab, its own title, and its own bar when the connection returns', async () => {
      const opened = await openReady(tab.routes, tab.url);
      setBrowserOnline(false);
      await opened.flush();
      expectNotSavedTab(opened.page, tab);

      setBrowserOnline(true);
      await answerQueries(opened, tab, queryNames(tab));
      TestBed.tick();
      await opened.flush();

      expectNoNotSavedView(opened.page);
      expect(document.title).toBe(tab.title);
      expect(barText(opened.page)).toBe(tab.bar);
    });

    it('moves focus to main when the view held focus and the tab replaces it', async () => {
      const opened = await openReady(tab.routes, tab.url);
      setBrowserOnline(false);
      await opened.flush();
      mainOf(opened).querySelector<HTMLElement>('h1')!.focus();

      setBrowserOnline(true);
      await answerQueries(opened, tab, queryNames(tab));
      TestBed.tick();
      await opened.flush();

      expect(document.activeElement).toBe(tab.focusedOnReturn?.() ?? mainOf(opened));
    });
  });
}
