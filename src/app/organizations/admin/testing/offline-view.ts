import { expect, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { text } from './admin-harness';

export const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";

export function setBrowserOnline(online: boolean): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  TestBed.tick();
}

export function expectNotSavedView(page: HTMLElement, retryPath: string): void {
  const main = page.querySelector('main')!;
  expect(text(main.querySelector('h1'))).toBe("This page isn't saved on this device");
  expect(text(main.querySelector('p'))).toBe(SIGNED_IN_BODY);
  const retry = main.querySelector('a[data-slot="button"]');
  expect(text(retry)).toBe('Try again');
  expect(retry?.getAttribute('href')).toBe(retryPath);
  expect(
    main.querySelector('[role="status"], [role="alert"], [aria-hidden="true"].animate-pulse'),
  ).toBeNull();
  expect(main.querySelectorAll('h1')).toHaveLength(1);
}

/** The Home sidebar in the shell's column, with no skeleton and no item marked current. */
export function expectHomeSidebarInColumn(page: HTMLElement): void {
  const navs = [...page.querySelectorAll('nav')];
  expect(navs.map((nav) => nav.getAttribute('aria-label'))).toEqual(['Your account']);
  const labels = [...navs[0].querySelectorAll('ul')[0].querySelectorAll('a')].map((a) => text(a));
  expect(labels).toEqual(['Home', 'Find a program']);
  expect(page.querySelector('[aria-current]')).toBeNull();
  const statuses = [...page.querySelectorAll('[role="status"]')].map((status) => text(status));
  expect(statuses).not.toContain('Loading navigation.');
  expect(page.querySelector('[data-slot="sidebar-head-skeleton"]')).toBeNull();
}
